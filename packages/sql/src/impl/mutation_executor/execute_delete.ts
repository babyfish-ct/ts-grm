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
import { DeleteMode, DissociateAction, dsl, err, NullableDissociateAction, spi } from "@ts-grm/core";
import { DEFAULT_TRANSACTION_OPTIONS, MutationResult, processMutationRows } from "./utils";
import { Composite } from "@/sql/fragment";
import { SqlBuilder } from "@/sql/sql_builder";
import { DeletePurpose } from "@/transaction/executor";
import { entityOf } from "../insert_impl";
import { usingExplicitPurpose } from "../query_executor/util";
import { executeUpdate } from "./execute_update";
import { ReturnedUpdateImpl, UpdateImpl } from "../update_impl";

export async function executeDelete(
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract,
    options: DeleteOptions
): Promise<MutationResult> {
    const entity = entityOf(del.model);
    let logical = false;
    if (options.mode === "AUTO" && entity instanceof spi.Entity) {
        logical = entity.deletedProps.length !== 0;
    } else if (options.mode === "LOGICAL") {
        if (!(entity instanceof spi.Entity) || entity.deletedProps.length === 0) {
            throw new err.ArgumentError(
                `The entity "${entity.toString()}" does not support logical delete`
            );
        }
        logical = true;
    }
    if (logical) {
        const update = deleteToUpdate(sqlClient, del);
        return usingExplicitPurpose(
            { kind: "DELETE", mode: options.mode }, 
            () => executeUpdate(sqlClient, update, options)
        );
    }
    const [sql, args] = buildDeleteStatement(sqlClient, del);
    const transactionManager = sqlClient.driver.transactionManager;
    const purpose: DeletePurpose = {
        kind: "DELETE",
        mode: options.mode
    }
    if (del.returnedProps == null) {
        const affectedRowCount = await transactionManager.execute(DEFAULT_TRANSACTION_OPTIONS, async () => {
            return await sqlClient.executor.executeUpdate(sql, args, purpose);
        });
        return { affectedRowCount };
    }
    const rows = await transactionManager.execute(DEFAULT_TRANSACTION_OPTIONS, async () => {
        return await sqlClient.executor.executeQuery(sql, args, purpose);
    });
    return {
        affectedRowCount: rows.length,
        rows: processMutationRows(rows, del.returnedProps, options.nullAsUndefined, undefined)
    };
}

export interface DeleteOptions {
    readonly mode: DeleteMode;
    readonly dissociateAction: DissociateAction;
    readonly nullableDissociateAction?: NullableDissociateAction;
    readonly nullAsUndefined: boolean;
}

function buildDeleteStatement(
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract
): [string, ReadonlyArray<any>] {
    const composite = Composite.of(del, sqlClient, undefined, false)
    const builder = SqlBuilder.of(sqlClient);
    composite.into(builder);
    const [sql, argumentMap] = builder.build();
    const args = Array.from(argumentMap.values());
    return [sql, args];
}

function deleteToUpdate(
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract,
): spi.UpdateContract {
    const entity = entityOf(del.model) as spi.Entity;
    const bindings: ReadonlyArray<spi.Binding> = 
        entity.deletedProps.map(prop => {
            const value = prop.deletedOptions!.deletedValue();
            const valueExpr = dsl.literal(value) as spi.AbstractExpr<any>;
            return { prop, valueExpr };
        });
    if (del.returnedProps == null) {
        return new UpdateImpl(
            sqlClient,
            del.model,
            del.tables,
            bindings,
            del.wherePred
        )
    }
    return new ReturnedUpdateImpl(
        sqlClient,
        del.model,
        del.tables,
        bindings,
        del.wherePred,
        del.returnedProps
    );
}