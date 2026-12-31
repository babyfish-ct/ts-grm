/*
 * ts-grm is a pure TypeScript database ORM built on type-level programming.
 * 
 * Design principles:
 * - Zero code generation, pure TypeScript type inference
 * - No entity object instantiation — maps database rows directly to DTOs
 * - No runtime reflection — performance on par with handwritten SQL
 * - Full type safety, full SQL features
 * - Like GraphQL, clients can query exact shape of data they need
 * - Like the inversed GraphQL, clients can save exact shape of data they need
 * 
 * @author 陈涛 (Chen Tao)
 */

import { err, ExpressionOrder, RootQuerySelection, ScalarProvider, spi, INSERTED_FLAG } from "@ts-grm/core";
import { TableAlias, Column, Composite, Statement, Scope, ShadowExpr, Source, Value, valueOf, RootColumnSuffix, RootOrderByClause, RootProjectionCaluse } from "./fragment";
import { Stack } from "./stack";
import { Precedence } from "./precedence";
import { NodeRender, NodeRenderContext } from "@/driver/node_render";
import { RealTable } from "./real_table";
import { SqlClientImplementor } from "@/sql_client";
import { BaseQueryMetadata } from "./base_query_metadata";
import { TableFragmentCreator } from "./table_fragment_creator";
import { addTypeMatch } from "./utils";
import { LambdaJoinFetchVisitor } from "@/impl/query_executor/join_fetch_visitor";
import { createRenderTools } from "./render_tools";
import { FAKE_UPDATE_COMMENT, fakeUpdatedProp, MERGED_SOURCE, SOURCE_ROW_INDEX } from "@/impl/mutation_executor/utils";
import { insertedSourceBaseQuery, usingInsertedSourceBaseQuery } from "@/impl/inserted_source";
import { withFilters } from "@/impl/filter";

export class FragmentGenGenVisitor extends spi.AbstractVisitor {

    private readonly _compositeStack: Stack<Composite>;

    private readonly _precedenceStack: Stack<number>;

    private readonly _strategy: spi.DatabaseStrategy;

    private readonly _nodeRender: NodeRender;

    private readonly _nodeRenderContext: NodeRenderContext;

    private readonly _tableFragmentCreator: TableFragmentCreator;

    constructor(
        readonly sqlClient: SqlClientImplementor,
        private readonly _baseQueryMetadata: BaseQueryMetadata | undefined,
        private readonly _tableMap: ReadonlyMap<spi.AbstractTable, RealTable>,
        private readonly isInsertSource: boolean
    ) {
        super();
        this._strategy = sqlClient.strategy;
        this._nodeRender = sqlClient.driver.nodeRender;
        const driverName = this.sqlClient.driver.name;
        [
            this._compositeStack, 
            this._precedenceStack, 
            this._nodeRenderContext
        ] = createRenderTools(driverName, this);
        this._tableFragmentCreator = new TableFragmentCreator(
            this.sqlClient,
            (realTable, columnName) => this._createColumn(realTable, columnName),
            () => this._cloneVisitor()
        );
        // No disposing to record the root result
        this._compositeStack.with(new Composite());
    }

    private _cloneVisitor() {
        return new FragmentGenGenVisitor(
            this.sqlClient,
            this._baseQueryMetadata,
            this._tableMap,
            false
        );
    }

    visitAtomQuery(query: spi.AtomQueryContract): void {
        if (query.level === "SUB" && this._compositeStack.currentOrUndefined?.kind !== "SUB_QUERY") {
            using _ = this._compositeStack.with(new Scope("SUB_QUERY"));
            this._visitAtomQuery(query);
        } else {
            this._visitAtomQuery(query);
        }
    }
    
    private _visitAtomQuery(query: spi.AtomQueryContract): void {

        using _ = this._precedenceStack.with(Precedence.ROOT);
        using __ = this._compositeStack.with(new Statement());
        
        {
            this._compositeStack.current.add("select ");
            if (query.isDistinct) {
                this._compositeStack.current.add("distinct ");
            }
            using _ = this._compositeStack.with(
                query.level === "ROOT"
                    ? new RootProjectionCaluse()
                    : new Scope("COMMA")
            );
            if (query.options.countMode) {
                this._compositeStack.current.add("count(1)");
            } else {
                this._visitProjection(query.projection);
            }
        }

        {
            this._compositeStack.current.add("\nfrom ");
            let recursive: { prev: RealTable, pred: Composite } | undefined = undefined;
            if (query.recursivePred != null) {
                const visitor = this._cloneVisitor();
                query.recursivePred.accept(visitor);
                const prevComposite = new Scope("INDENT");
                prevComposite.add(visitor.toResult());
                recursive = { prev: this._baseQueryMetadata!.realTable, pred: prevComposite };
            }
            const tables = query.tables.map(t => 
                this._toRealTable(
                    t as spi.AbstractEntityTable | spi.TypedBaseTable
                )
            );
            this._fillTableFragments(tables);
            using _ = this._compositeStack.with(new Source(tables, recursive));
        }

        let wherePred = query.options.isFilterIgnored 
            ? query.wherePred
            : withFilters(this.sqlClient, query.tables, query.wherePred);
        if (wherePred != null) {
            this._compositeStack.current.add("\nwhere ");
            using _ = this._compositeStack.with(new Scope("INDENT"));
            wherePred?.accept(this);
        } else if (query.projection.kind === "BASE") {
            const sourceQuery = insertedSourceBaseQuery();
            if (sourceQuery != null && (sourceQuery as any as spi.BaseQueryContract).contains(query)) {
                this._compositeStack.current.add("\nwhere 1 = 1");
            }
        }

        const groupByExprs = query.groupByExprs;
        if (groupByExprs != null) {
            this._compositeStack.current.add("\ngroup by ");
            using _ = this._compositeStack.with(new Scope("COMMA"));
            for (const expr of groupByExprs) {
                this._compositeStack.current.separator();
                expr.accept(this);
            }
        }

        const havingPred = query.havingPred;
        if (havingPred != null) {
            this._compositeStack.current.add("\nhaving ");
            using _ = this._compositeStack.with(new Scope("INDENT"));
            havingPred.accept(this);
        }

        const orders = query.orders;
        if (orders.length !== 0 && !query.options.countMode) {
            using _ = this._compositeStack.with(
                query.level === "ROOT"
                    ? new RootOrderByClause()
                    : undefined
            );
            this._compositeStack.current.add("\norder by ");
            using __ = this._compositeStack.with(new Scope("COMMA"));
            const current = this._compositeStack.current;
            for (const order of query.orders) {
                current.separator();
                (order.expression as spi.AbstractExpr<any>).accept(this);
                current.add(order.desc ? " desc" : " asc");
                if (order.nullsType !== "UNSPECIFIED") {
                    current.add(`nulls ${order.nullsType.toLowerCase()}`);
                }
            }
        }
    }

    visitMergedQuery(query: spi.MergedQueryContract): void {
        if (query.level === "SUB") {
            using _ = this._compositeStack.with(new Scope("SUB_QUERY"));
            this._visitMergedQuery(query);
        } else {
            this._visitMergedQuery(query);
        }
    }

    private _visitMergedQuery(query: spi.MergedQueryContract): void {
        using _ = this._compositeStack.with(new Scope(query.kind));
        for (const qry of query.queries) {
            this._compositeStack.current.separator();
            qry.accept(this);
        }
    }

    visitInsert(insert: spi.InsertContract): void {
        if (insert.kind === "BY_BASE_MODEL" && insert.conflict != null) {
            const insertConflict = this.sqlClient.driver.upsertStrategy.insertConflict;
            if (typeof insertConflict === "object" && insertConflict.insertSourceConditionRequired) {
                const baseModel = insert.source as spi.BaseModelImplementor<any>;
                usingInsertedSourceBaseQuery(baseModel.__toQuery() as any as spi.AtomQueryContract, () => {
                    this._visitInsert(insert);
                });
                return;
            }
        }
        this._visitInsert(insert);
    }

    private _visitInsert(insert: spi.InsertContract): void {
        
        const insertConflict = this.sqlClient.driver.upsertStrategy.insertConflict;
        const duplicatedKey = typeof insertConflict === "object" && insertConflict.duplicateKeyOnly;
        const extraUpdateIdRender = 
            insert.conflict?.bindings != null
            && insert.entity instanceof spi.Entity 
            && insert.entity.idGeneratorSettings?.kind === "IDENTITY"
            && typeof insertConflict === "object" 
                ? insertConflict.extraUpdateIdRender
                : undefined;

        using _1 = this._precedenceStack.with(Precedence.ROOT);
        using _2 = this._compositeStack.with(new Composite());
        if (insert.kind === "BY_BASE_MODEL") {
            const realTable = this._toRealTable(insert.sourceTable!);
            this._fillTableFragments([realTable]);
            const cteTables: Array<RealTable> = [];
            Source.collectCteTables([realTable], cteTables);
            if (cteTables.length !== 0) {
                this._compositeStack.current.add("with ");
                using _3 = this._compositeStack.with(new Scope("COMMA"));
                for (const cteTable of cteTables) {
                    if (this.sqlClient.driver.isRecursiveKeywordRequired && cteTable.symbol.__baseModel!.__isRecursive) {
                        this._compositeStack.current.add("\nrecursive ");
                    }
                    this._compositeStack.current.add(
                        cteTable === realTable
                            ? "inserted_source__"
                            : cteTable.alias
                    );
                    const metadata = cteTable.baseQueryMetadata!;
                    {
                        using _4 = this._compositeStack.with(new Scope("VALUES", false));
                        for (const selection of metadata.selections) {
                            this._compositeStack.current.separator().add(selection.alias);
                        }
                    }
                    this._compositeStack.current.add(" as ").add(cteTable.cteDefinitionFragment);
                }
            }
        }
        this._compositeStack.current.add("insert ");
        if (insert.conflict != null && insert.conflict.bindings == null
            && typeof insertConflict === "object" && insertConflict.duplicateKeyOnly
        ) {
            this._compositeStack.current.add("ignore ");
        }
        this._compositeStack.current
            .add("into ")
            .add(insert.entity.toTableName(this._strategy));
        {
            using _5 = this._compositeStack.with(new Scope("VALUES"));
            for (const binding of insert.bindings) {
                this._compositeStack.current.separator();
                let prop: spi.EntityProp | spi.AssociationProp;
                if (insert.kind === "BY_BASE_MODEL") {
                    prop = (binding as spi.Binding).prop;
                } else {
                    prop = binding as spi.EntityProp | spi.AssociationProp;
                }
                const columnName = (prop.toStorage(this._strategy) as spi.Column).name;
                this._compositeStack.current.add(columnName);
            }
        }
        if (insert.returnedProps != null && this.sqlClient.driver.returningStrategy.mode === "OUTPUT") {
            this._visitReturnedProps(
                DMLKind.OTHER,
                "output", 
                insert.returnedProps, 
                this.sqlClient.driver.returningStrategy.prefix,
                undefined
            )
        }
        if (insert.kind === "BY_BASE_MODEL") {
            this._compositeStack.current.add("\n");
            const baseModel = insert.source as spi.BaseModelImplementor<any>;
            const realTable = this._toRealTable(insert.sourceTable!);
            if (baseModel.__isCte) {
                this._compositeStack.current.add("select * from inserted_source__");
                const sourceQuery = insertedSourceBaseQuery();
                if (sourceQuery != null) {
                    this._compositeStack.current.add("\nwhere 1 = 1");
                }
            } else {
                this._compositeStack.current.add(this._tableFragmentCreator.createDefinition(realTable, true));
            }
        } else {
            const props = insert.bindings as ReadonlyArray<spi.EntityProp | spi.AssociationProp>;
            this._nodeRender.renderSourceRows(
                insert.source as Iterable<spi.SourceRow>, 
                props, 
                undefined,
                this.sqlClient, 
                this._nodeRenderContext
            );
        }
        if (insert.conflict != null && !(duplicatedKey && insert.conflict.bindings == null)) {            
            if (duplicatedKey) {
                this._compositeStack.current.add("\non duplicate key");
            } else {
                this._compositeStack.current.add("\non conflict");
                using _9 = this._compositeStack.with(new Scope("VALUES"));
                for (const prop of insert.conflict.props) {
                    this._compositeStack.current.separator();
                    const columnName = (prop.toStorage(this._strategy) as spi.Column).name;
                    this._compositeStack.current.add(columnName);
                }
            }
            const bindings = insert.conflict.bindings;
            if (bindings == null) {
                this._compositeStack.current.add(" do nothing");
            } else if (bindings.length === 0) {
                this._compositeStack.current
                    .add(duplicatedKey ? " update " : " do update set")
                    .add(FAKE_UPDATE_COMMENT);
                if (extraUpdateIdRender != null) {
                    extraUpdateIdRender(insert.entity as spi.Entity, this._strategy, this._nodeRenderContext);
                } else {
                    const prop = fakeUpdatedProp(insert.conflict.props);
                    this._compositeStack.current
                        .add((prop.toStorage(this._strategy) as spi.Column).name)
                        .add(" = ");
                    const expr = insert.conflict.sourceTable instanceof spi.AbstractEntityTable
                        ? (insert.conflict.sourceTable.__expression(prop as spi.EntityProp))
                        : (insert.conflict.sourceTable as spi.AbstractAssociationTable).__expression(prop as spi.AssociationProp);
                    (expr as any as spi.Node).accept(this);
                }
            } else {
                this._compositeStack.current.add(duplicatedKey ? " update " : " do update set");
                using _10 = this._compositeStack.with(new Scope("COMMA"));
                if (extraUpdateIdRender != null && insert.returnedProps != null) {
                    extraUpdateIdRender(insert.entity as spi.Entity, this._strategy, this._nodeRenderContext);
                }
                for (const binding of bindings) {
                    this._compositeStack.current
                        .separator()
                        .add((binding.prop.toStorage(this._strategy) as spi.Column).name)
                        .add(" = ");
                    binding.valueExpr.accept(this);
                }
            }
        }
        if (insert.returnedProps != null && this.sqlClient.driver.returningStrategy.mode === "EXPLICIT") {
            this._visitReturnedProps(
                DMLKind.OTHER,
                "returning", 
                insert.returnedProps,
                this.sqlClient.driver.returningStrategy.prefix,
                undefined
            )
        }
    }

    visitMerge(merge: spi.MergeContract): void {

        using _ = this._precedenceStack.with(Precedence.ROOT);
        using __ = this._compositeStack.with(new Statement());
        
        const table = this._toRealTable(merge.table);
        const sourceTable = this._toRealTable(merge.sourceTable);
        {
            this._compositeStack.current.add("merge into ");
            this._fillTableFragments([table, sourceTable]);
            using _ = this._compositeStack.with(new Source([table], undefined));
        }
        
        this._compositeStack.current.add("\nusing");
        if (merge.kind === "BY_VALUES") {
            {
                using _ = this._compositeStack.with(new Scope("VALUES"));
                this._nodeRender.renderSourceRows(
                    merge.source as Iterable<spi.SourceRow>, 
                    merge.valueProps!, 
                    merge.returningOptions?.alignedRowCount,
                    this.sqlClient, 
                    this._nodeRenderContext
                );
            }
            this._compositeStack.current.add(" merged_source__");
            if (!this.sqlClient.driver.sourceRowsAsQuery) {
                using _ = this._compositeStack.with(new Scope("VALUES"));
                for (const prop of merge.valueProps!) {
                    this._compositeStack.current.separator();
                    const column = prop.toStorage(this._strategy) as spi.Column;
                    this._compositeStack.current.add(column.name);
                }
                if (merge.returningOptions?.alignedRowCount != null) {
                    this._compositeStack.current.separator().add(SOURCE_ROW_INDEX);
                }
            }
        } else {
            if (sourceTable.symbol.__isCte) {
                this._compositeStack.current.add(" ");
            }
            using _ = this._compositeStack.with(new Source([sourceTable], undefined));
        }

        {
            this._compositeStack.current.add("\non ");
            using _ = this._compositeStack.with(new Scope("INDENT"));
            merge.condition.accept(this);
        }

        if (merge.matchedBindings != null) {
            this._compositeStack.current.add("\nwhen matched then");
            using _ = this._compositeStack.with(new Scope("INDENT"));
            this._compositeStack.current.add("update set");
            if (merge.isFakeUpdate) {
                this._compositeStack.current.add(FAKE_UPDATE_COMMENT);
            }
            using __ = this._compositeStack.with(new Scope("COMMA"));
            for (const binding of merge.matchedBindings) {
                this._compositeStack.current.separator();
                const column = binding.prop.toStorage(this._strategy) as spi.Column;
                this._compositeStack.current.add(column.name).add(" = ");
                binding.valueExpr.accept(this);
            }
        }

        if (merge.unmatchedBindings != null) {
            this._compositeStack.current.add("\nwhen not matched then");
            using _ = this._compositeStack.with(new Scope("INDENT"));
            this._compositeStack.current.add("insert");
            {
                using __ = this._compositeStack.with(new Scope("VALUES"));
                for (const binding of merge.unmatchedBindings) {
                    this._compositeStack.current.separator();
                    const column = binding.prop.toStorage(this._strategy) as spi.Column;
                    this._compositeStack.current.add(column.name);
                }
            }
            this._compositeStack.current.add(" values");
            using __ = this._compositeStack.with(new Scope("VALUES"));
            for (const binding of merge.unmatchedBindings) {
                this._compositeStack.current.separator();
                binding.valueExpr.accept(this);
            }
        }

        if (merge.returningOptions != null) {
            const returningStrategy = this.sqlClient.driver.returningStrategy;
            this._visitReturnedProps(
                merge.returningOptions.alignedRowCount != null ? DMLKind.MERGE_WITH_SOURCE_ROW_INDEX : DMLKind.MERGE,
                returningStrategy.mode === "OUTPUT" ? "output" : "returning", 
                merge.returningOptions.props, 
                returningStrategy.prefix,
                undefined
            );
        }

        const mergeInto = this.sqlClient.driver.upsertStrategy.mergeInto;
        if (typeof mergeInto === "object" && mergeInto.semiRequired) {
            this._compositeStack.current.add(";");
        }
    }

    visitUpdate(update: spi.UpdateContract): void {
        const updateStrategy = this.sqlClient.driver.updateStrategy;
        const returningStrategy = this.sqlClient.driver.returningStrategy;
        const realTables = update.tables.map((table: any) => this._toRealTable(table));
        this._fillTableFragments(realTables);
        using _ = this._compositeStack.with(new Statement());
        this._compositeStack.current.add("update ");
        if (updateStrategy.rootTableUnderFrom) {
            this._compositeStack.current.add(new TableAlias(realTables[0]!))
        } else {
            this._compositeStack.current.add(new Source(realTables.slice(0, 1), undefined))
        }
        {
            this._compositeStack.current.add("\nset ");
            using _ = this._compositeStack.with(new Scope("COMMA"));
            for (const binding of update.bindings) {
                this._compositeStack.current.separator();
                if (updateStrategy.multipleTableMode === "JOIN") {
                    const table = update.tables[0]!;
                    const propExpr = table instanceof spi.AbstractEntityTable
                        ? (table as spi.AbstractEntityTable).__expression(binding.prop as spi.EntityProp)
                        : (table as spi.AbstractAssociationTable).__expression(binding.prop as spi.AssociationProp);
                    (propExpr as spi.AbstractExpr<any>).accept(this);
                } else {
                    const column = binding.prop.toStorage(this.sqlClient.strategy) as spi.Column;
                    this._compositeStack.current.add(column.name);
                }
                this._compositeStack.current.add(" = ");
                binding.valueExpr.accept(this);
            }
        }
        if (update.returnedProps != null && returningStrategy.mode === "OUTPUT") {
            this._visitReturnedProps(
                DMLKind.OTHER,
                "output", 
                update.returnedProps, 
                returningStrategy.prefix,
                updateStrategy.unqualifiedPrimaryTable
                    ? undefined
                    : update.tables[0]
            )
        }
        if (updateStrategy.rootTableUnderFrom) {
            this._compositeStack.current.add("\nfrom ");
            using _ = this._compositeStack.with(new Scope("INDENT"));
            this._compositeStack.current.add(new Source(realTables, undefined));
        } else if (updateStrategy.multipleTableMode === "FROM" && realTables.length > 1) {
            this._compositeStack.current.add("\nfrom ");
            using _ = this._compositeStack.with(new Scope("INDENT"));
            this._compositeStack.current.add(new Source(realTables.slice(1), undefined));
        }
        const wherePred = update.isFilterIgnored 
            ? update.wherePred
            : withFilters(this.sqlClient, update.tables, update.wherePred);
        if (wherePred != null) {
            this._compositeStack.current.add("\nwhere ");
            using _ = this._compositeStack.with(new Scope("INDENT"))
            wherePred.accept(this);
        }
        if (update.returnedProps != null && returningStrategy.mode === "EXPLICIT") {
            this._visitReturnedProps(
                DMLKind.OTHER,
                "returning", 
                update.returnedProps, 
                returningStrategy.prefix,
                updateStrategy.unqualifiedPrimaryTable
                    ? undefined
                    : update.tables[0]
            )
        }
    }

    visitDelete(del: spi.DeleteContract) {
        const deleteStrategy = this.sqlClient.driver.deleteStrategy;
        const returningStrategy = this.sqlClient.driver.returningStrategy;
        const realTables = del.tables.map((table: any) => this._toRealTable(table));
        this._fillTableFragments(realTables);
        using _ = this._compositeStack.with(new Statement());
        this._compositeStack.current.add("delete ");
        if (deleteStrategy.aliasRequired) {
            this._compositeStack.current.add(new TableAlias(realTables[0]!))
        }
        if (del.returnedProps != null && returningStrategy.mode === "OUTPUT") {
            this._visitReturnedProps(
                DMLKind.OTHER,
                "output", 
                del.returnedProps, 
                returningStrategy.deletedPrefix, 
                undefined
            );
        }
        if (deleteStrategy.secondTableOperator === "COMMA") {
            this._compositeStack.current.add("\nfrom ");
            using _ = this._compositeStack.with(new Scope("COMMA"));
            this._compositeStack.current.add(new Source(realTables, undefined));
        } else {
            this._compositeStack.current.add("\nfrom ");
            using _ = this._compositeStack.with(new Scope("COMMA"));
            this._compositeStack.current.add(new Source([realTables[0]!], undefined));
        }
        if (del.tables.length > 1) {
            if (deleteStrategy.secondTableOperator === "USING") {
                this._compositeStack.current.add("\nusing ");
                using _ = this._compositeStack.with(new Scope("COMMA"));
                this._compositeStack.current.add(new Source(realTables.slice(1), undefined));
            } else if (deleteStrategy.secondTableOperator === "FROM") {
                this._compositeStack.current.add("\nfrom ");
                using _ = this._compositeStack.with(new Scope("COMMA"));
                this._compositeStack.current.add(new Source(realTables.slice(1), undefined));
            }
        }
        const wherePred = del.options.isFilterIgnored
            ? del.wherePred
            : withFilters(this.sqlClient, del.tables, del.wherePred);
        if (wherePred != null) {
            this._compositeStack.current.add("\nwhere ");
            using _ = this._compositeStack.with(new Scope("INDENT"));
            wherePred.accept(this);
        }
        if (del.returnedProps != null && returningStrategy.mode === "EXPLICIT") {
            this._visitReturnedProps(DMLKind.OTHER, "returning", del.returnedProps, returningStrategy.deletedPrefix, undefined);
        }
    }

    private _visitReturnedProps(
        kind: DMLKind,
        keyword: string,
        returnedProps: ReadonlyArray<spi.EntityProp | spi.AssociationProp | typeof INSERTED_FLAG>,
        prefix: string | undefined,
        explicitTable: spi.AbstractTable | undefined
    ) {
        if (returnedProps != null) {
            this._compositeStack.current.add("\n").add(keyword).add(" ");
            using _ = this._compositeStack.with(new Scope("COMMA"));
            for (const returnedProp of returnedProps) {
                this._compositeStack.current.separator();
                if (returnedProp === INSERTED_FLAG) {
                    (
                        (kind === DMLKind.MERGE || kind === DMLKind.MERGE_WITH_SOURCE_ROW_INDEX
                            ? this.sqlClient.driver.upsertStrategy.mergeInto
                            : this.sqlClient.driver.upsertStrategy.insertConflict
                        ) as any
                    ).insertFlagRender!(this._nodeRenderContext);
                } else if (prefix != null) {
                    this._compositeStack.current
                        .add(prefix)
                        .add(".")
                        .add((returnedProp.toStorage(this._strategy) as spi.Column).name);
                } else if (explicitTable != null) {
                    const propExpr = explicitTable instanceof spi.AbstractEntityTable
                        ? (explicitTable as spi.AbstractEntityTable).__expression(returnedProp as spi.EntityProp)
                        : (explicitTable as spi.AbstractAssociationTable).__expression(returnedProp as spi.AssociationProp);
                    (propExpr as any as spi.Node).accept(this);
                } else {
                    this._compositeStack.current.add((returnedProp.toStorage(this._strategy) as spi.Column).name);
                }
            }
            if (kind === DMLKind.MERGE_WITH_SOURCE_ROW_INDEX) {
                this._compositeStack.current
                    .separator()
                    .add(MERGED_SOURCE)
                    .add(".")
                    .add(SOURCE_ROW_INDEX);
            }
        }
    }

    visitTuple(tuple: spi.TupleContract): void {
        this._visitTuple(tuple, []);
    }

    private _visitTuple(
        tuple: spi.TupleContract, 
        providers: ReadonlyArray<ScalarProvider<any, any> | undefined>
    ): void {
        using _ = this._precedenceStack.with(Precedence.ROOT);
        using __ = this._compositeStack.with(new Scope("VALUES", false));
        const span = tuple.exprs.length;
        for (let i = 0; i < span; i++) {
            const expr = tuple.exprs[i]!;
            this._compositeStack.current.separator();
            if (providers[i] != null && expr.isValueExpr) {
                this._compositeStack.current.add(valueOf(expr, providers[i]!));
            } else {
                expr.accept(this);
            }
        }
    }

    visitTupleCmpPred(pred: spi.TupleCmpPred): void {
        this._nodeRender.renderTupleCmpPred(pred, this._nodeRenderContext);
    }

    visitTupleInCollectionPred(pred: spi.TupleInCollectionPred): void {
        this._nodeRender.renderTupleInCollectionPred(pred, this._nodeRenderContext);
    }

    visitTupleInSubQueryPred(pred: spi.TupleInSubQueryPred): void {
        
        using _ = this._precedenceStack.with(Precedence.COMPARISON);

        pred.tuple.accept(this);
        this._compositeStack.current.add(pred.neg ? " not in" : " in");

        using __ = this._precedenceStack.with(Precedence.ROOT);
        
        pred.subQuery.accept(this);
    }

    visitConstantPred(pred: spi.ConstantPred): void {
        this._compositeStack.current.add(pred.value ? "1 = 1" : "1 = 0");
    }

    visitCmpPred(pred: spi.CmpPred): void {
        using _ = this._precedenceStack.with(Precedence.COMPARISON);
        if (pred.leftExpr.scalarProvider != null && pred.rightExpr.isValueExpr) {
            const provider = pred.leftExpr.scalarProvider;
            if (provider != null) {
                pred.leftExpr.accept(this);
                this._compositeStack.current.add(" ").add(pred.op).add(" ");
                this._compositeStack.current.add(valueOf(pred.rightExpr, provider));
                return;
            }
        }
        if (pred.leftExpr.isValueExpr && pred.rightExpr.scalarProvider != null) {
            const provider = pred.rightExpr.scalarProvider;
            if (provider != null) {
                this._compositeStack.current.add(valueOf(pred.leftExpr, provider));
                this._compositeStack.current.add(" ").add(pred.op).add(" ");
                pred.rightExpr.accept(this);
                return;
            }
        }
        pred.leftExpr.accept(this);
        this._compositeStack.current.add(" ").add(pred.op).add(" ");
        pred.rightExpr.accept(this);
    }

    visitInCollectionPred(pred: spi.InCollectionPred<any>): void {
        this._nodeRender.renderInCollectinPred(pred, this._nodeRenderContext);
    }

    visitInSubQueryPred(pred: spi.InSubQueryPred): void {
        using _ = this._precedenceStack.with(Precedence.COMPARISON);
        pred.expr.accept(this);
        this._compositeStack.current.add(pred.neg ? " not in" : " in");
        using __ = this._precedenceStack.with(Precedence.ROOT);
        pred.subQuery.accept(this);
    }

    visitBetweenPred(pred: spi.BetweenPred): void {
        using _ = this._precedenceStack.with(Precedence.COMPARISON);
        pred.expr.accept(this);
        this._compositeStack.current.add(" between ");
        pred.minExpr.accept(this);
        this._compositeStack.current.add(" and ");
        pred.maxExpr.accept(this);
    }

    visitLikePred(pred: spi.LikePred): void {
        this._nodeRender.renderLikePred(pred, this._nodeRenderContext);
    }

    visitNullityPred(pred: spi.NullityPred): void {
        using _ = this._precedenceStack.with(Precedence.UNARY);
        pred.expr.accept(this);
        if (pred.neg) {
            this._compositeStack.current.add(" is not null");
        } else {
            this._compositeStack.current.add(" is null");
        }
    }

    visitCompoundPred(pred: spi.CompoundPred): void {
        using _ = this._precedenceStack.with(pred.op === "AND" ? Precedence.AND : Precedence.OR);
        using __ = this._compositeStack.with(new Scope(pred.op));
        const current = this._compositeStack.current;
        for (const p of pred.preds) {
            current.separator();
            p.accept(this);
        }
    }

    visitExistsPred(pred: spi.ExistsPred): void {
        using _ = this._precedenceStack.with(Precedence.UNARY);
        this._compositeStack.current.add(pred.neg ? "not exists" : "exists")
        pred.subQuery.accept(this);
    }

    visitEsOpPred(pred: spi.EsOpPred): void {
        this._nodeRender.renderEsOpPred(pred, this._nodeRenderContext);
    }

    visitFetchedView(fetchedView: spi.FetchedViewContract): void {
        let table = fetchedView.table;
        const complexPagination = typeof this.sqlClient.driver.paginationStrategy !== "string";
        const joinFetchVisitor = new LambdaJoinFetchVisitor(this.sqlClient, {
            enter: field => {
                const prop = field.prop.asEntityProp;
                if (prop == null) {
                    return undefined;
                }
                const oldTable = table;
                table = (table as any)[prop.name](prop.nullable ? "LEFT" : "INNER");
                return oldTable;
            },
            leave: (_field, _depth, oldTable) => {
                if (oldTable != null) {
                    table = oldTable;
                }
            },
            visitField: field => {
                if (field.columnIndex == null) {
                    return;
                }
                this._compositeStack.current.separator();
                const prop = field.prop;
                const realTable = this._toRealTable(table.__to(prop.declaringEntity));
                const sqlFormulaExpr = realTable.sqlFormulaExpr(prop);
                if (sqlFormulaExpr != null) {
                    sqlFormulaExpr.accept(this);
                    this._compositeStack.current.add(complexPagination ? new RootColumnSuffix() : undefined);
                    return;
                }
                if (prop instanceof spi.TypeNameProp) {
                    const columnName = table.__entity.tableSettings.discriminator!.name;
                    this._compositeStack.current.add(this._createColumn(realTable, columnName));
                    this._compositeStack.current.add(complexPagination ? new RootColumnSuffix() : undefined);
                    return;
                }
                if (prop.isEntityProp) {
                    const entityProp = prop as spi.EntityProp;
                    const column = entityProp.toStorage(this._strategy) as spi.Column;
                    this._compositeStack.current.add(this._createColumn(realTable, column.name));
                    this._compositeStack.current.add(complexPagination ? new RootColumnSuffix() : undefined);
                }
            }
        });
        joinFetchVisitor.visit(fetchedView.view.mapper);
    }

    visitPropExpr(expr: spi.PropExprContract): void {
        let table: spi.AbstractTable = expr.table;
        let prop = expr.prop;
        let column: spi.Column;
        if (this.sqlClient.isDirectAssociatedKey(expr)) {
            table = table.__joinOperation!.parent;
            column = expr.table.__joinOperation!
                .joinProp!.sub(prop.subPath)
                .toStorage(this._strategy) as spi.Column;
        } else {
            if (!prop.isMiddleTableProp && !prop.isIdProp) {
                table = (table as spi.AbstractEntityTable).__to(
                    (prop as spi.EntityProp).declaringEntity
                );
            }
            column = prop.toStorage(this._strategy) as spi.Column;
        }
        const realTable = this._toRealTable(table);
        this._compositeStack.current.add(this._createColumn(realTable, column.name));
    }

    visitIsPred(pred: spi.IsPred): void {
        using _ = this._precedenceStack.with(Precedence.COMPARISON);
        const realTable = this._toRealTable(pred.table);
        addTypeMatch(
            realTable, 
            pred.currentEntity,
            pred.derivedEntity, 
            (realTable, columnName) => this._createColumn(realTable, columnName), 
            pred.neg, 
            this._compositeStack.current
        );
    }

    visitCoalesceExpr(expr: spi.CoalesceExprContract): void {
        using _ = this._precedenceStack.with(Precedence.ROOT);
        this._compositeStack.current.add("coalesce")
        using __ = this._compositeStack.with(new Scope("VALUES"));
        expr.expr.accept(this);
        for (const defaultExpr of expr.defaultExprs) {
            this._compositeStack.current.separator();
            defaultExpr.accept(this);
        }
    }

    visitNativeExpr(expr: spi.NativeExprContract): void {
        using _ = this._precedenceStack.with(Precedence.ROOT);
        const current = this._compositeStack.current;
        for (const part of expr.parts) {
            if (Array.isArray(part)) {
                using __ = this._compositeStack.with(new Scope("COMMA", false));
                const current = this._compositeStack.current;
                for (const e of part) {
                    current.separator();
                    if (e instanceof ExpressionOrder) {
                        (e.expression as spi.AbstractExpr<any>).accept(this);
                        current.add(e.desc ? " desc" : " asc");
                        if (e.nullsType !== "UNSPECIFIED") {
                            current.add(`nulls ${e.nullsType.toLowerCase()}`);
                        }
                    } else {
                        (e as spi.AbstractExpr<any>).accept(this);
                    }
                }
            } else if (typeof part === "string") {
                current.add(part);
            } else {
                (part as spi.AbstractExpr<any>).accept(this);
            }
        }
    }

    visitNativePred(pred: spi.NativePredContract): void {
        if (pred.neg) {
            this._compositeStack.current.add("not ");
            using _ = this._compositeStack.with(new Scope("VALUES"));
            this.visitNativeExpr(pred);
        } else {
            this.visitNativeExpr(pred);
        }
    }

    visitSubQueryExpr(expr: spi.SubQueryExprContract): void {
        this._compositeStack.current.add(expr.op.toLowerCase());
        expr.subQuery.accept(this);
    }

    visitShadowExpr(expr: spi.ShadowExprContract): void {
        const shadow = expr.shadow;
        if (shadow != null) {
            const realTable = this._toRealTable(shadow);
            this._compositeStack.current.add(new ShadowExpr(realTable, expr.anchor.exportedName));
        } else {
            (expr.anchor.original as any as spi.Node).accept(this);
        }
    }

    visitLowerExpr(expr: spi.LowerExpr): void {
        using _ = this._precedenceStack.with(Precedence.ROOT);
        const current = this._compositeStack.current;
        current.add("lower(");
        expr.expr.accept(this);
        current.add(")");
    }

    visitUpperExpr(expr: spi.UpperExpr): void {
        using _ = this._precedenceStack.with(Precedence.ROOT);
        const current = this._compositeStack.current;
        current.add("upper(");
        expr.expr.accept(this);
        current.add(")");
    }

    visitReverseExpr(expr: spi.ReverseExpr): void {
        this._nodeRender.renderReverseExpr(expr, this._nodeRenderContext);
    }

    visitTrimExpr(expr: spi.TrimExpr): void {
        this._nodeRender.renderTrimExpr(expr, this._nodeRenderContext);
    }

    visitLengthExpr(expr: spi.LengthExpr): void {
        this._nodeRender.renderLengthExpr(expr, this._nodeRenderContext);
    }

    visitReplaceExpr(expr: spi.ReplaceExpr): void {
        using _ = this._precedenceStack.with(Precedence.ROOT);
        const current = this._compositeStack.current;
        current.add("replace(");
        expr.expr.accept(this);
        current.add(", ");
        expr.oldStrExpr.accept(this);
        current.add(", ");
        expr.newStrExpr.accept(this);
        current.add(")");
    }

    visitPadExpr(expr: spi.PadExpr): void {
        this._nodeRender.renderPadExpr(expr, this._nodeRenderContext);
    }

    visitLeftExpr(expr: spi.LeftExpr): void {
        this._nodeRender.renderLeftExpr(expr, this._nodeRenderContext);
    }

    visitRightExpr(expr: spi.RightExpr): void {
        this._nodeRender.renderRightExpr(expr, this._nodeRenderContext);
    }

    visitPositionExpr(expr: spi.PositionExpr): void {
        this._nodeRender.renderPositionExpr(expr, this._nodeRenderContext);
    }

    visitSubstringExpr(expr: spi.SubstringExpr): void {
        this._nodeRender.renderSubstringExpr(expr, this._nodeRenderContext);
    }

    visitConcatExpr(expr: spi.ConcatExpr): void {
        this._nodeRender.renderConcatExpr(expr, this._nodeRenderContext);
    }

    visitUnaryMinusExpr(expr: spi.UnaryMinusExpr<any>): void {
        using _ = this._precedenceStack.with(Precedence.UNARY);
        this._compositeStack.current.add("-");
        expr.expr.accept(this);
    }

    visitBinaryNumExpr(expr: spi.BinaryNumExpr<any>): void {
        using _ = this._precedenceStack.with(
            expr.op === "+" || expr.op === "-"
                ? Precedence.PLUS
                : Precedence.TIMES
        );
        expr.leftExpr.accept(this);
        this._compositeStack.current.add(" ").add(expr.op).add(" ");
        expr.rightExpr.accept(this);
    }

    visitAggregateExpr(expr: spi.AggregateExpr<any>): void {
        using _ = this._precedenceStack.with(Precedence.ROOT);
        const current = this._compositeStack.current;
        current.add(expr.op.toLowerCase());
        current.add("(");
        if (expr.expr == null) {
            current.add("1");
        } else {
            expr.expr.accept(this);
        }
        current.add(")");
    }

    visitDtPlusExpr(expr: spi.DtPlusExpr): void {
        this._nodeRender.renderDtPlusExpr(expr, this._nodeRenderContext);
    }

    visitDtDiffExpr(expr: spi.DtDiffExpr): void {
        this._nodeRender.renderDtDiffExpr(expr, this._nodeRenderContext);
    }

    visitLiteral(value: any): void {
        this._compositeStack.current.add(new Value(value));
    }

    visitConstant(value: number): void {
        this._compositeStack.current.add(value.toString());
    }

    visitNull(): void {
        this._compositeStack.current.add("null");
    }

    private _visitProjection(projection: spi.ProjectionContract): void {
        switch (projection.kind) {
            case "ROOT_SINGLE":
                this._visitRootSelection(projection.selection);
                break;
            case "ROOT_ARRAY":
                for (const selection of projection.selections) {
                    this._compositeStack.current.separator();
                    this._visitRootSelection(selection);
                }
                break;
            case "ROOT_MAP":
                for (const key in projection.selections) {
                    this._compositeStack.current.separator();
                    this._visitRootSelection(projection.selections[key]!);
                }
                break;
            case "SUB_SINGLE":
                (projection.selection as any as spi.Node).accept(this);
                break;
            case "SUB_ARRAY":
                for (const selection of projection.selections) {
                    this._compositeStack.current.separator();
                    (selection as any as spi.Node).accept(this);
                }
                break;
            case "BASE":
                for (const selection of this._baseQueryMetadata!.selections) {
                    this._compositeStack.current.separator();
                    if (selection.columnName == null) {
                        const expr = projection.args[selection.exportedName] as any as spi.ShadowExprContract;
                        expr.accept(this);
                        if (!this.isInsertSource && !this._baseQueryMetadata!.isCte) {
                            this._compositeStack.current.add(" ").add(selection.alias);
                        }
                    } else {
                        const table = projection.args[selection.exportedName] as spi.AbstractEntityTable;
                        const realTable = this._toRealTable(table);
                        this._compositeStack.current.add(new TableAlias(realTable)).add(".").add(selection.columnName);
                        if (!this.isInsertSource && !this._baseQueryMetadata!.isCte) {
                            this._compositeStack.current.add(" ").add(selection.alias);
                        }
                    }
                }
                break;
        }
    }

    private _visitRootSelection(selection: RootQuerySelection<any>): void {
        (selection as any as spi.Node).accept(this);
        if (selection instanceof spi.AbstractExpr) {
            this._compositeStack.current.add(
                typeof this.sqlClient.driver.paginationStrategy !== "string"
                    ? new RootColumnSuffix()
                    : undefined
            );
        }
    }

    private _toRealTable(
        table: spi.AbstractTable
    ): RealTable {
        if (table.__isPrev) {
            return this._baseQueryMetadata!.realTable;
        }
        return this._tableMap.get(table.__prototype) 
            ?? err.makeErr(`No mapped real table for ${
                table.__entity != null 
                    ? `entity table "${table.__entity.name}"`
                : table.__associationEntity != null
                    ? `association table ${table.__associationEntity.toString()}`
                : `base table`
            }`);
    }

    private _createColumn(
        realTable: RealTable, 
        columnName: string
    ): Column {
        const shadow = realTable.shadow;
        if (shadow != null) {
            const exportedName = realTable.symbol.__anchor!.exportedName;
            if (shadow.symbol.__isPrev) {
                return new Column(this._baseQueryMetadata!.realTable, exportedName, columnName);
            }
            return new Column(shadow, exportedName, columnName);
        }
        return new Column(realTable, undefined, columnName);
    }

    toResult(): Composite {
        if (this._precedenceStack.size() !== 0) {
            throw new err.StateError("precedenceStack is not cleanup");
        }
        if (this._compositeStack.size() != 1) {
            throw new err.StateError("compositeStack is not cleanup");
        }
        return this._compositeStack.current as Composite;
    }

    private _fillTableFragments(tables: ReadonlyArray<RealTable>) {
        for (const table of tables) {
            if (table.symbol.__isCte) {
                table.cteDefinitionFragment = this._tableFragmentCreator.createDefinition(table, false);
            }
            table.fragment = this._tableFragmentCreator.createUsage(table);
            this._fillTableFragments(table.children);
        }
    }
}

enum DMLKind {
    MERGE,
    MERGE_WITH_SOURCE_ROW_INDEX,
    OTHER
}