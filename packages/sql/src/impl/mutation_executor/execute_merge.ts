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
import { spi } from "@ts-grm/core";
import { DEFAULT_TRANSACTION_OPTIONS, MutationResult, processMutationRows } from "./utils";
import { Composite } from "@/sql/fragment";
import { SqlBuilder } from "@/sql/sql_builder";
import { getExplicitPurpose } from "../query_executor/util";
import { BaseModelImpl } from "../abstract_base_query_impl";

export async function executeMerge(
    sqlClient: SqlClientImplementor,
    merge: spi.MergeContract,
    options: {
        readonly nullAsUndefined: boolean
    }
): Promise<MutationResult> {
    if (!(merge.source instanceof BaseModelImpl)) {
        const itr = (merge.source as Iterable<any>)[Symbol.iterator]();
        if (itr.next().done) {
            return merge.returnedProps != null
                ? { affectedRowCount: 0, rows: [] }
                : { affectedRowCount: 0 };
        }
    }
    const [sql, args] = buildMergeStatement(sqlClient, merge);
    const transactionManager = sqlClient.driver.transactionManager;
    return await transactionManager.execute(DEFAULT_TRANSACTION_OPTIONS, async () => {
        if (merge.returnedProps != null) {
            const rows = await sqlClient.executor.executeQuery(
                sql, 
                args, 
                getExplicitPurpose() ?? { kind: "MERGE" }
            );
            return {
                affectedRowCount: rows.length,
                rows: processMutationRows(
                    rows, 
                    merge.returnedProps, 
                    merge.alignedRowCount,
                    options.nullAsUndefined, 
                    sqlClient.driver.returningStrategy.getter
                )
            };
        }
        const affectedRowCount = await sqlClient.executor.executeUpdate(sql, args, { kind: "MERGE" });
        return {
            affectedRowCount
        };
    });
}

function buildMergeStatement(
    sqlClient: SqlClientImplementor,
    insert: spi.MergeContract
): [string, ReadonlyArray<any>] {
    const composite = Composite.of(insert, sqlClient, undefined, false)
    const builder = SqlBuilder.of(sqlClient);
    composite.into(builder);
    const [sql, argumentMap] = builder.build();
    const args = Array.from(argumentMap.values());
    return [sql, args];
}