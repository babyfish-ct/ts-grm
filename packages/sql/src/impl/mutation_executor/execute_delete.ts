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
import { ReturnedUpdateImpl, UpdateImpl } from "../update_impl";
import { DeleteImpl } from "../delete_impl";
import { createDeleteNode, DeleteNode } from "./delete_node";
import { usingExplicitPurpose } from "../query_executor/util";
import { executeUpdate } from "./execute_update";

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
    const deleteNode = await createDeleteNode(
        entity, 
        sqlClient.options.entityManager,
        sqlClient.options.maxDissociateSubQueryDepth
    );
    return await executeDeleteNode(sqlClient, del, deleteNode, options);
}

async function executeDeleteNode(
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract,
    deleteNode: DeleteNode,
    options: DeleteOptions
) {
    await executeChildNodes(sqlClient, del, deleteNode.preNodes, options);
    const result = await executeDeleteStatement(sqlClient, del, options);
    await executeChildNodes(sqlClient, del, deleteNode.postNodes, options);
    return result;
}

async function executeChildNodes(
    sqlClient: SqlClientImplementor,
    parentDel: spi.DeleteContract,
    childNodes: ReadonlyArray<DeleteNode>,
    options: DeleteOptions
): Promise<void> {
    if (childNodes.length === 0) {
        return;
    }
    parentDel.tables[0]!.__suspendLock();
    try {
        for (const childNode of childNodes) {
            const childEntity = childNode.entity;
            let table = childEntity.table(undefined);
            if (!sqlClient.driver.deleteStrategy.aliasRequired) {
                table = table.__lock("", undefined);
            }
            const predicate = childNode.predicate(table, parentDel.tables, parentDel.wherePred);
            const childDel = new DeleteImpl(
                sqlClient,
                childEntity.model,
                [table],
                predicate
            );
            await executeDeleteNode(
                sqlClient, 
                childDel,
                childNode, 
                { ...options, mode: "PHYSICAL" }
            );
        }
    } finally {
        parentDel.tables[0]!.__resumeLock();
    }
}

async function executeDeleteStatement(
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract,
    options: DeleteOptions
): Promise<MutationResult> {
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
        rows: processMutationRows(
            rows, 
            del.returnedProps, 
            options.nullAsUndefined, 
            sqlClient.driver.returningStrategy.getter
        )
    };
}

export type DeletePath = DissociatePath | InheritPath;

export interface DissociatePath { 
    readonly kind: "BACK_REF";
    readonly prop: spi.EntityProp | spi.AssociationProp;
}

export interface InheritPath {
    readonly kind: "SUPER" | "DERIVED";
    readonly entity: spi.Entity
};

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

