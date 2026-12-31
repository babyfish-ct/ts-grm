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

import { INSERTED_FLAG, ScalarProvider, ScalarType, spi, TimeUnit } from "@ts-grm/core";
import { AbstractNodeRender } from "./abstract_node_render";
import { NodeRender, NodeRenderContext } from "./node_render";
import { Precedence } from "@/sql/precedence";
import { UnsupportedFeatureError } from "@/error/unsupported_feature_error";
import { AbstractDriver } from "./abstract_drivier";
import { TransactionManager } from "@/transaction/transaction_manger";
import { SqlServerPool, SqlServerTransactionManager } from "@/transaction/sqlserver_transaction_manager";
import { MetadataError } from "@/error/metadata_error";
import { KEYWORDS, projectionScope } from "./utils";
import { Composite, Statement, RootOrderByClause, RootProjectionCaluse, RootQueryWrapper, Scope, Value, valueOf } from "@/sql/fragment";
import { DeleteStragtegy, PaginationStrategy, PaginationTransformer, ReturningStrategy, UpdateStrategy, UpsertStrategy } from "./deriver";
import { SqlClientImplementor } from "@/sql_client";
import { SourceRowImpl } from "@/impl/utils";
import { SOURCE_ROW_INDEX } from "@/impl/mutation_executor/utils";

export class SqlServerDriver extends AbstractDriver {

    constructor(
        protected pool: SqlServerPool
    ) {
        super();
    }

    override get name(): string {
        return "SqlServer"; 
    }

    override get nameParameterPrefix(): string | undefined {
        return "@p";
    }

    override get isUnorderedPaginationAllowed(): boolean {
        return false;
    }

    override get paginationStrategy(): PaginationStrategy {
        return paginationTransformer;
    }

    override get isRecursiveKeywordRequired(): boolean {
        return false;
    }

    override identityPrimaryKeySuffix(settings: spi.IdentitySettings): string {
        return `identity(${settings.startWith}, ${settings.incrementBy}) primary key`;
    }

    override quoteIdentifier(value: string): string {
        if (KEYWORDS.has(value.toLowerCase())) {
            return `[${value}]`;
        }
        return value;
    }

    override get upsertStrategy(): UpsertStrategy {
        return {
            mergeInto: {
                insertFlagRender: ctx => ctx.text("$action"),
                semiRequired: true
            },
            insertConflict: false
        };
    }

    override get returningStrategy(): ReturningStrategy {
        return {
            mode: "OUTPUT",
            batchSupported: true,
            insertedFlagSupported: true,
            getter: (row, i, prop) => prop === INSERTED_FLAG
                ? row[i] === "INSERT"
                : row[i],
            prefix: "inserted",
            deletedPrefix: "deleted"
        };
    }

    override get updateStrategy(): UpdateStrategy {
        return {
            multipleTableMode: "FROM",
            rootTableUnderFrom: true,
            unqualifiedPrimaryTable: false,
            returnable: true
        };
    }

    override get deleteStrategy(): DeleteStragtegy {
        return {
            secondTableOperator: "COMMA",
            joinable: true,
            unqualifiedPrimaryTable: false,
            returnable: true,
            aliasRequired: true
        }
    }

    override typeName(scalarType: ScalarType<any>): string {
        switch (scalarType.kind) {
            case "STR":
                return `nvarchar(${scalarType.length})`;
            case "TEXT":
                return "text";
            case "BOOL":
                return "bit";
            case "I8":
                return "tinyint";
            case "I16":
                return "smallint";
            case "I32":
                return "int";
            case "I64":
                return "bigint";
            case "F32":
                return "real"; 
            case "F64":
                return "float";
            case "NUM":
                return `decimal(${scalarType.precision}, ${scalarType.scale})`;
            case "DATETIME":
                return "datetime2";
            case "BINARY":
                return "varbinary(max)";
            case "JSON":
                return "nvarchar(max)";
            case "JSONB":
                return "varbinary(max)";
            default:
                throw new MetadataError(`Unsupported scalar type: ${scalarType.kind}`);
        }
    }

    protected createTransactionManager(): TransactionManager {
        return new SqlServerTransactionManager(this.pool);
    }

    protected override createNodeRender(): NodeRender {
        return new SqlServerNodeRender(this);
    }
}

export class SqlServerNodeRender extends AbstractNodeRender {

    renderTupleCmpPred(
        pred: spi.TupleCmpPred, 
        ctx: NodeRenderContext
    ): void {
        renderTupleCmp(
            pred.op, 
            pred.leftTuple, 
            pred.rightTuple, 
            pred.providers, 
            ctx
        );
    }

    renderTupleInCollectionPred(
        pred: spi.TupleInCollectionPred, 
        ctx: NodeRenderContext
    ): void {
        const providers = pred.providers;
        const leftTuple = pred.tuple;
        const op = pred.neg ? "<>" : "=";
        using _ = ctx.withComposite(
            pred.neg
                ? new Scope("AND")
                : new Scope("OR")
        );
        for (const rightTuple of pred.tuples) {
            ctx.separator();
            renderTupleCmp(
                op, 
                leftTuple, 
                rightTuple, 
                providers, 
                ctx
            );
        }
    }

    override renderDtPlusExpr(
        expr: spi.DtPlusExpr, 
        ctx: NodeRenderContext
    ): void {
        
        let value = expr.neg ? -expr.value : expr.value;
        const unit = expr.unit;
        
        if (unit === "DECADES") {
            value = value * 10;
        } else if (unit === "CENTURIES") {
            value = value * 100;
        }
        
        if (!Number.isInteger(value)) {
            throw new UnsupportedFeatureError(`SQL Server does not support fractional time units: ${value} ${unit}`);
        }
        
        const finalUnit = unit === "DECADES" || unit === "CENTURIES" 
            ? "year" 
            : unitMap[unit]!;
        
        using _ = ctx.withPrecedence(Precedence.ROOT);
        ctx.text("DATEADD(");
        ctx.text(finalUnit);
        ctx.text(", ");
        ctx.text(value.toString());
        ctx.text(", ");
        ctx.render(expr.expr);
        ctx.text(")");
    }

    override renderDtDiffExpr(
        expr: spi.DtDiffExpr, 
        ctx: NodeRenderContext
    ): void {
        if (expr.unit === "MILLISECONDS") {
            this._renderDtDiffExpr(expr, ctx);
            return;
        }
        using _ = ctx.withPrecedence(Precedence.TIMES);
        this._renderDtDiffExpr(expr, ctx);
        switch (expr.unit) {
            case "NANOSECONDS":
                ctx.text(" * 1000000");
                break;
            case "MICROSECONDS":
                ctx.text(" * 1000");
                break;
            case "SECONDS":
                ctx.text(" / 1000.0");
                break;
            case "MINUTES":
                ctx.text(" / 60000.0");
                break;
            case "HOURS":
                ctx.text(" / 3600000.0");
                break;
            case "DAYS":
                ctx.text("/ 86400000.0");
                break;
            case "WEEKS":
                ctx.text(` / ${86400000 * 7.0}`);
                break;
            case "MONTHS":
                ctx.text(` / ${86400000 * 30.436875}`);
                break;
            case "QUARTERS":
                ctx.text(` / ${86400000 * 91.310625}`);
                break;
            case "YEARS":
                ctx.text(` / ${86400000 * 365.2425}`);
                break;
            case "DECADES":
                ctx.text(` / ${86400000 * 3652.425}`);
                break;
            case "CENTURIES":
                ctx.text(` / ${86400000 * 36524.25}`);
                break;
        }
    }

    private _renderDtDiffExpr(
        expr: spi.DtDiffExpr, 
        ctx: NodeRenderContext
    ) {
        ctx.text("datediff");
        using _ = ctx.withComposite(new Scope("VALUES"));
        using __ = ctx.withPrecedence(Precedence.ROOT);
        ctx.render("millisecond");
        ctx.separator();
        ctx.render(expr.valueExpr);
        ctx.separator();
        ctx.render(expr.expr);
    }

    renderSourceRows(
        rows: Iterable<spi.SourceRow>,
        props: ReadonlyArray<spi.EntityProp | spi.AssociationProp>,
        alignedRowCount: number | undefined,
        sqlClient: SqlClientImplementor,
        ctx: NodeRenderContext
    ): void {
        
        const itr = rows[Symbol.iterator]();
        itr.next(); 
        if (itr.next().done) {
            super.renderSourceRows(rows, props, alignedRowCount, sqlClient, ctx);
            return;
        }

        const span = props.length;
        const items = [];
        let rowIndex = 0;
        for (const row of rows) {
            if (alignedRowCount == null && row instanceof SourceRowImpl) {
                items.push(row.data);
            } else {
                const item = [];
                for (let i = 0; i < span; i++) {
                    item.push(row.get(i));
                }
                if (alignedRowCount != null) {
                    item.push(rowIndex++);
                }
                items.push(item);
            }
        }
        ctx.text("\nselect * from openjson(");
        ctx.render(new Value(JSON.stringify(items)));
        ctx.text(")\nwith");
        using _ = ctx.withComposite(new Scope("VALUES"));
        const strategy = sqlClient.strategy;
        const driver = sqlClient.driver;
        for (let i = 0; i < props.length; i++) {
            const prop = props[i]!;
            ctx.separator();
            const column = prop.toStorage(strategy) as spi.Column;
            ctx.text(column.name);
            ctx.text(" ");
            ctx.text(driver.typeName(prop.scalarType!));
            ctx.text(` '$[${i}]'`);
        }
        if (alignedRowCount != null) {
            ctx.separator();
            ctx.text(SOURCE_ROW_INDEX)
            ctx.text(" int '$[");
            ctx.text(props.length.toString())
            ctx.text("]'")
        }
    }
}

function renderTupleCmp(
    op: "=" | "<>",
    leftTuple: spi.TupleContract,
    rightTuple: spi.TupleContract,
    providers: ReadonlyArray<ScalarProvider<any, any> | undefined> | undefined,
    ctx: NodeRenderContext
) {
    const span = leftTuple.exprs.length;
    using _ = ctx.withComposite(
        op === "<>"
            ? new Scope("OR")
            : new Scope("AND")
    );
    for (let i = 0; i < span; i++) {
        ctx.separator();
        const provider = providers != null ? providers[i]! : undefined;
        const leftExpr = leftTuple.exprs[i]!;
        const rightExpr = rightTuple.exprs[i]!;
        if (provider != null && leftExpr.isValueExpr) {
            ctx.render(valueOf(leftExpr, provider));
        } else {
            ctx.render(leftExpr);
        }
        ctx.text(" ");
        ctx.text(op);
        ctx.text(" ");
        if (provider != null && rightExpr.isValueExpr) {
            ctx.render(valueOf(rightExpr, provider));
        } else {
            ctx.render(rightExpr);
        }
    }
}

const unitMap: Record<TimeUnit, string> = {
    "NANOSECONDS": "nanosecond",
    "MICROSECONDS": "microsecond",
    "MILLISECONDS": "millisecond",
    "SECONDS": "second",
    "MINUTES": "minute",
    "HOURS": "hour",
    "DAYS": "day",
    "WEEKS": "week",
    "MONTHS": "month",
    "QUARTERS": "quarter",
    "YEARS": "year",
    "DECADES": "year",
    "CENTURIES": "year"
};

const paginationTransformer: PaginationTransformer = (original, options) => {
    const query = original.fragments!.find(f => f instanceof Statement) as Statement | undefined;
    if (query == null) {
        throw new UnsupportedFeatureError(
            `Unable to paginate a set operation query (UNION, UNION ALL, EXCEPT, EXCEPT ALL, ` +
            `INTERSECT, or INTERSECT ALL) using "SqlServerDriver": pagination for SQL Server 2005~2008 ` +
            `relies on wrapping the query with "ROW_NUMBER() OVER(...)", which cannot be applied directly ` +
            `on top of a set operation query. To fix this, either use "SqlServer2012Driver" (or a later ` +
            `version), which supports "OFFSET ... FETCH NEXT ... ROWS ONLY" and can paginate set operation ` +
            `queries directly, or restructure the query so pagination is applied to each sub-query ` +
            `individually before the set operation is performed.`
        );
    }
    const orderByClause = query.fragments!.find(f => f instanceof RootOrderByClause) as RootOrderByClause | undefined;
    if (orderByClause == null) {
        throw new UnsupportedFeatureError(
            `Unable to paginate a query without an "order by" clause using "SqlServerDriver": ` +
            `pagination for SQL Server 2005~2008 relies on wrapping the query with ` +
            `"ROW_NUMBER() OVER(order by ...)", which requires an explicit ordering to produce ` +
            `a well-defined row order. To fix this, either use "SqlServer2012Driver" (or a later ` +
            `version), which supports "OFFSET ... FETCH NEXT ... ROWS ONLY" and does not strictly ` +
            `require an "order by" clause, or specify an explicit ordering (e.g. via "orderBy(...)") ` +
            `on the query.`
        );
    }
    const projection = query.fragments!.find(f => f instanceof RootProjectionCaluse) as RootProjectionCaluse;
    query.remove(orderByClause);
    projection
        .separator()
        .add("row_number() over")
        .add(new Scope("SUB_QUERY").add(orderByClause))
        .add(" rn__")
    return new Composite()
        .add("select ")
        .add(projectionScope(projection))
        .add("\nfrom ")
        .add(new RootQueryWrapper().add(original))
        .add(" core__")
        .add("\nwhere rn__ between ")
        .add(new Value((options.offset ?? 0) + 1, undefined, ScalarType.I32))
        .add(" and ")
        .add(new Value((options.offset ?? 0) + options.limit, undefined, ScalarType.I32))
        .add("\norder by rn__");
}