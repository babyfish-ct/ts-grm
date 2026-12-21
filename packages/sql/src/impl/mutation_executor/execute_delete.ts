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
import { DeleteMode, DeletePath, DissociateAction, dsl, err, NullableDissociateAction, spi } from "@ts-grm/core";
import { DEFAULT_TRANSACTION_OPTIONS, DeletionResult, DissociationResult, MutationResult, processMutationRows } from "./utils";
import { Composite } from "@/sql/fragment";
import { SqlBuilder } from "@/sql/sql_builder";
import { DeletePurpose } from "@/transaction/executor";
import { entityOf } from "../insert_impl";
import { ReturnedUpdateImpl, UpdateImpl } from "../update_impl";
import { DeleteImpl, ReturnedDeleteImpl } from "../delete_impl";
import { createDeleteNode, DeleteNode } from "./delete_node";
import { usingExplicitPurpose } from "../query_executor/util";
import { executeUpdate } from "./execute_update";
import { createKeySource, KeyReader, KeySource } from "./key_source";

export async function executeDelete(
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract,
    options: DeleteOptions
): Promise<DeletionResult> {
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
        const mutationResult = await usingExplicitPurpose(
            { kind: "DELETE", mode: options.mode }, 
            () => executeUpdate(sqlClient, update, options)
        );
        return Object.assign(Object.create(DELETION_RESULT_PROTO), {
            ...mutationResult,
            dissociatedMap: {}
        });
    }
    const deleteNode = await createDeleteNode(
        entity, 
        sqlClient.options.entityManager,
        sqlClient.options.maxDissociateSubQueryDepth
    );
    const result = await executeDeleteNode(sqlClient, del, deleteNode, options, undefined);
    return Object.assign(Object.create(DELETION_RESULT_PROTO), {
        affectedRowCount: result.affectedRowCount,
        rows: result.rows,
        dissociatedMap: result.dissociatedMap
    });
}

async function executeDeleteNode(
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract,
    deleteNode: DeleteNode,
    options: DeleteOptions,
    parentKeySource: KeySource | undefined
): Promise<DissociationResult> {
    let keySource: KeySource | undefined = undefined;
    [del, keySource] = await replaceDel(sqlClient, del, deleteNode);
    const dissociatedMap1 = await executeChildNodes(sqlClient, del, deleteNode.preNodes, options, keySource ?? parentKeySource);
    const result = await executeDeleteStatement(sqlClient, del, options);
    const dissociatedMap2 = await executeChildNodes(sqlClient, del, deleteNode.postNodes, options, keySource ?? parentKeySource);
    return Object.assign(Object.create(DELETION_RESULT_PROTO), {
        ...result,
        location: deleteNode.location,
        dissociatedMap: {
            ...dissociatedMap1,
            ...dissociatedMap2
        }
    });
}

async function replaceDel(
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract,
    deleteNode: DeleteNode
): Promise<[spi.DeleteContract, KeySource | undefined]> {
    if (deleteNode.mode !== "QUERY") {
        return [del, undefined];
    }
    const keySource = await createKeySource(sqlClient, deleteNode, del.tables, del.wherePred);
    const newDel = del.returnedProps == null
        ? new DeleteImpl(
            sqlClient,
            del.model,
            [del.tables[0]!],
            createPredicateByKeyReader(
                del.tables[0] as spi.AbstractEntityTable | spi.AbstractAssociationTable,
                keySource.primaryProp,
                keySource.primaryReader
            )
        )
        : new ReturnedDeleteImpl(
            sqlClient,
            del.model,
            [del.tables[0]!],
            createPredicateByKeyReader(
                del.tables[0] as spi.AbstractEntityTable | spi.AbstractAssociationTable,
                keySource.primaryProp,
                keySource.primaryReader
            ),
            del.returnedProps
        );
    return [newDel, keySource];
}

async function executeChildNodes(
    sqlClient: SqlClientImplementor,
    parentDel: spi.DeleteContract,
    childNodes: ReadonlyArray<DeleteNode>,
    options: DeleteOptions,
    parentKeySource: KeySource | undefined
): Promise<{[key: string]: DissociationResult}> {
    const dissociatedMap: {[key: string]: DissociationResult} = {};
    if (childNodes.length === 0) {
        return dissociatedMap;
    }
    parentDel.tables[0]!.__suspendLock();
    try {
        for (const childNode of childNodes) {
            const childEntity = childNode.entity;
            let table = childEntity.table(undefined);
            if (!sqlClient.driver.deleteStrategy.aliasRequired) {
                table = table.__lock("", undefined);
            }
            const path = childNode.path!;
            const predicate = parentKeySource == null
                ? childNode.predicate(table, parentDel.tables, parentDel.wherePred)
                : createPredicateByKeyReader(
                    table,
                    path.kind === "BACK_REF"
                        ? path.prop
                        : path.entity.idProp,
                    parentKeySource.reader(path)
                )
            const childDel = new DeleteImpl(
                sqlClient,
                childEntity.model,
                [table],
                predicate
            );
            const result = await executeDeleteNode(
                sqlClient, 
                childDel,
                childNode, 
                { ...options, mode: "PHYSICAL" },
                parentKeySource
            );
            dissociatedMap[locationStr(childNode.location)] = result;
        }
    } finally {
        parentDel.tables[0]!.__resumeLock();
    }
    return dissociatedMap;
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

function createPredicateByKeyReader(
    table: spi.AbstractEntityTable | spi.AbstractAssociationTable,
    prop: spi.EntityProp | spi.AssociationProp,
    keyReader: KeyReader
): spi.AbstractPred {
    let left: any;
    const values: Array<any> = [];
    const span = keyReader.span;
    if (span === 1) {
        left = table.__expression(prop as any);
        while (keyReader.read()) {
            values.push(keyReader.get(0));
        }
    } else {
        const propExprs: Array<any> = [];
        for (const scalarProp of prop.scalarProps!) {
            propExprs.push(table.__expression(scalarProp as any));
        }
        left = propExprs;
        while (keyReader.read()) {
            const tuple: Array<any> = new Array(span);
            for (let i = 0; i < span; i++) {
                tuple[i] = keyReader.get(i);
            }
        }
    }
    return left.in(...values) as spi.AbstractPred;
}

function locationStr(
    location: ReadonlyArray<DeletePath>
): string {
    return location.map(p => 
        p.kind === "BACK_REF"
            ? `[←${p.prop.toString()}]`
        : p.kind === "DERIVED"
            ? `[derived:${p.entity.name}]`
        : p.kind === "SUPER"
            ? `[super:${p.entity.name}]`
        : "" 
    ).join("");
}

const DELETION_RESULT_PROTO = {
    toJSON(this: DeletionResult | DissociationResult): any {
        const dissociatedMap: {[key: string]: any} = {};
        for (const key in this.dissociatedMap) {
            dissociatedMap[key] = (this.dissociatedMap[key] as any).toJSON();
        }
        if ((this as any).location) {
            const dissociationResult = this as DissociationResult;
            return {
                ...this,
                location: locationStr(dissociationResult.location),
                dissociatedMap
            };
        }
        return {
            ...this,
            dissociatedMap
        };
    }
};