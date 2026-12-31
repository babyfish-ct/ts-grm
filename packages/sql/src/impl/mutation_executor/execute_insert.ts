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

import { SqlClientImplementor } from "@/sql_client";
import { dsl, spi } from "@ts-grm/core";
import { DEFAULT_TRANSACTION_OPTIONS, fakeUpdatedProp, MutationResult, processMutationRows } from "./utils";
import { Composite } from "@/sql/fragment";
import { SqlBuilder } from "@/sql/sql_builder";
import { executeMerge } from "./execute_merge";
import { MergeImpl, ReturnedMergeImpl } from "../merge_impl";
import { usingExplicitPurpose } from "../query_executor/util";
import { BaseModelImpl } from "../abstract_base_query_impl";

export async function executeInsert(
    sqlClient: SqlClientImplementor,
    insert: spi.InsertContract,
    options: {
        readonly nullAsUndefined: boolean;
    }
): Promise<MutationResult> {
    if (!(insert.source instanceof BaseModelImpl)) {
        const itr = (insert.source as Iterable<any>)[Symbol.iterator]();
        if (itr.next().done) {
            return insert.returnedProps != null
                ? { affectedRowCount: 0, rows: [] }
                : { affectedRowCount: 0 };
        }
    }
    if (insert.conflict?.replacedByMerge === true) {
        const merge = insertToMerge(sqlClient, insert);
        return usingExplicitPurpose(
            { kind: "INSERT" }, 
            () => executeMerge(sqlClient, merge, options)
        );
    }
    const [sql, args] = buildInsertStatement(sqlClient, insert);
    const transactionManager = sqlClient.driver.transactionManager;
    return await transactionManager.execute(DEFAULT_TRANSACTION_OPTIONS, async () => {
        if (insert.returnedProps != null) {
            const rows = await sqlClient.executor.executeQuery(sql, args, { kind: "INSERT"});
            return {
                affectedRowCount: rows.length === 1
                    ? (rows[0] as any).affectedRowCount ?? 1
                    : rows.length,
                rows: processMutationRows(
                    rows, 
                    insert.returnedProps, 
                    options.nullAsUndefined, 
                    sqlClient.driver.returningStrategy.getter
                )
            };
        }
        const affectedRowCount = await sqlClient.executor.executeUpdate(sql, args, { kind: "INSERT" });
        return {
            affectedRowCount
        };
    });
}

function buildInsertStatement(
    sqlClient: SqlClientImplementor,
    insert: spi.InsertContract
): [string, ReadonlyArray<any>] {
    const composite = Composite.of(insert, sqlClient, undefined, false)
    const builder = SqlBuilder.of(sqlClient);
    composite.into(builder);
    const [sql, argumentMap] = builder.build();
    const args = Array.from(argumentMap.values());
    return [sql, args];
}

function insertToMerge(
    sqlClient: SqlClientImplementor,
    insert: spi.InsertContract
): spi.MergeContract {
    const sourceTable = insert.sourceTable ?? insert.conflict!.sourceTable;
    const targetTable = insert.conflict!.targetTable!;
    const props = insert.source instanceof BaseModelImpl
        ? insert.bindings.map(binding => (binding as spi.Binding).prop) as ReadonlyArray<spi.EntityProp> | ReadonlyArray<spi.AssociationProp>
        : insert.bindings as ReadonlyArray<spi.EntityProp> | ReadonlyArray<spi.AssociationProp>;
    const exprMap = insert.source instanceof BaseModelImpl
        ? new Map<spi.EntityProp | spi.AssociationProp, spi.AbstractExpr<any>>()
        : undefined;
    if (exprMap != null) {
        for (const binding of insert.bindings) {
            const ib = binding as spi.Binding;
            exprMap.set(ib.prop, ib.valueExpr);
        }
    }
    const predicates = insert.conflict!.props!.map(prop => {
        return (targetTable as any).__expression(prop).eq(
            exprMap != null ? 
                exprMap.get(prop) : 
                (sourceTable as any).__expression(prop)
        );
    });
    let matchedBindings = insert.conflict?.bindings;
    let isFakeUpdate = false;
    if (matchedBindings != null && matchedBindings.length === 0) {
        const prop = fakeUpdatedProp(props);
        const valueExpr = exprMap != null 
            ? exprMap.get(prop)
            : (sourceTable as any).__expression(prop);
        matchedBindings = [{prop, valueExpr}];
        isFakeUpdate = true;
    }
    const umatchedBindings: Array<spi.Binding> = [];
    for (const prop of props) {
        const valueExpr = 
            exprMap != null
                ? exprMap.get(prop)
                : (sourceTable as any).__expression(prop);
        umatchedBindings.push({ prop, valueExpr });
    }
    if (insert.returnedProps == null) {
        return new MergeImpl<any>(
            sqlClient,
            insert.model,
            insert.source,
            props,
            targetTable,
            sourceTable!,
            dsl.and(...predicates) as spi.AbstractPred,
            insert.conflict!.bindings as any,
            umatchedBindings,
            isFakeUpdate
        );
    }
    return new ReturnedMergeImpl<any, any, any>(
        sqlClient,
        insert.source,
        props,
        targetTable,
        sourceTable!,
        dsl.and(...predicates) as spi.AbstractPred,
        matchedBindings,
        umatchedBindings,
        isFakeUpdate,
        {
            props: insert.returnedProps!,
            aligned: false,
            alignedRowCount: undefined,
            alignedMappings: undefined
        }
    );
}