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

import { Composite } from "@/sql/fragment";
import { SqlBuilder } from "@/sql/sql_builder";
import { SqlClientImplementor } from "@/sql_client";
import { spi } from "@ts-grm/core";
import { DEFAULT_TRANSACTION_OPTIONS, MutationResult, processMutationRows } from "./utils";
import { getExplicitPurpose } from "../query_executor/util";

export async function executeUpdate(
    sqlClient: SqlClientImplementor,
    update: spi.UpdateContract,
    options: {
        readonly nullAsUndefined: boolean
    }
): Promise<MutationResult> {
    const [sql, args] = buildUpdateStatement(sqlClient, update);
    const transactionManager = sqlClient.driver.transactionManager;
    if (update.returnedProps == null) {
        const affectedRowCount = await transactionManager.execute(DEFAULT_TRANSACTION_OPTIONS, async () => {
            return await sqlClient.executor.executeUpdate(
                sql, 
                args, 
                getExplicitPurpose() ?? { kind: "UPDATE" }
            );
        });
        return { affectedRowCount };
    }
    const rows = await transactionManager.execute(DEFAULT_TRANSACTION_OPTIONS, async () => {
        return await sqlClient.executor.executeQuery(
            sql, 
            args, 
            getExplicitPurpose() ?? { kind: "UPDATE" }
        );
    });
    return {
        affectedRowCount: rows.length,
        rows: processMutationRows(
            rows, 
            update.returnedProps, 
            undefined, 
            options.nullAsUndefined, 
            undefined
        )
    };
}

function buildUpdateStatement(
    sqlClient: SqlClientImplementor,
    update: spi.UpdateContract
): [string, ReadonlyArray<any>] {
    const composite = Composite.of(update, sqlClient, undefined, false)
    const builder = SqlBuilder.of(sqlClient);
    composite.into(builder);
    const [sql, argumentMap] = builder.build();
    const args = Array.from(argumentMap.values());
    return [sql, args];
}