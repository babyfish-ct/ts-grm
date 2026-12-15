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
import { AnyAssociationModel, AnyModel, DeleteMode, DissociateAction, dsl, err, NullableDissociateAction, Predicate, spi } from "@ts-grm/core";
import { DEFAULT_TRANSACTION_OPTIONS, MutationResult, processMutationRows } from "./utils";
import { Composite } from "@/sql/fragment";
import { SqlBuilder } from "@/sql/sql_builder";
import { DeletePurpose } from "@/transaction/executor";
import { entityOf } from "../insert_impl";
import { usingExplicitPurpose } from "../query_executor/util";
import { executeUpdate } from "./execute_update";
import { ReturnedUpdateImpl, UpdateImpl } from "../update_impl";
import { toTable } from "../utils";
import { DeleteImpl } from "../delete_impl";
import { MutableSubQueryImpl } from "../mutable_sub_query_impl";
import { AtomNumSubQueryImpl } from "../atom_sub_query_impl";

export async function executeDelete(
    contextPath: string,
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
    await executeDissociation(contextPath, sqlClient, del, options);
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

async function executeDissociation(
    contextPath: string,
    sqlClient: SqlClientImplementor,
    del: spi.DeleteContract,
    options: DeleteOptions
): Promise<{
    readonly [key: string]: MutationResult
}> {
    const entity = entityOf(del.model);
    if (!(entity instanceof spi.Entity)) {
        return {};
    }
    if (options.dissociateAction === "NONE" && options.nullableDissociateAction === "NONE") {
        return {};
    }
    del.tables[0]!.__suspendLock();
    try {
        const tableEntity = entity.tableEntity;
        for (const prop of entity.allPropMap.values()) {
            if (prop.associationType == null || prop.declaringEntity.tableEntity !== tableEntity) {
                continue;
            }
            let model: AnyModel | AnyAssociationModel;
            let table: spi.AbstractTable;
            let predicate: Predicate;
            if (prop.storageType === "MIDDLE_TABLE") {
                model = dsl.associationModel(del.model as AnyModel, prop.name);
                const associationEntity = spi.AssociationEntity.of(model);
                table = toTable(model);
                if (!sqlClient.driver.deleteStrategy.aliasRequired) {
                    table = table.__lock("", undefined);
                }
                predicate = dependencyExists(table, del.tables[0]!, associationEntity.sourceKeyProp);
            } else if (prop.mappedByProp != null) {
                const childEntity = prop.targetEntity!;
                model = childEntity.model;
                table = toTable(childEntity.model);
                if (!sqlClient.driver.deleteStrategy.aliasRequired) {
                    table = table.__lock("", undefined);
                }
                predicate = dependencyExists(table, del.tables[0]!, prop.mappedByProp!.referenceKeyProp!);
            } else {
                return {};  
            }
            
            const mutableQuery = new MutableSubQueryImpl(del.tables);
            mutableQuery.where(predicate).where(del.wherePred as Predicate | undefined);
            const subQuery = new AtomNumSubQueryImpl(
                mutableQuery, 
                mutableQuery.select(dsl.constant(1)),
                undefined
            );
            const deepDel = new DeleteImpl(
                sqlClient,
                model,
                [table],
                dsl.exists(subQuery) as spi.AbstractPred | undefined
            );
            await executeDelete(
                contextPath === ""
                    ? prop.name
                    : `${contextPath}.${prop.name}`,
                sqlClient, 
                deepDel, 
                options
            );
        }
    } finally {
        del.tables[0]!.__resumeLock();
    }
    return {};
}

function dependencyExists(
    table: spi.AbstractTable,
    dependencyTable: spi.AbstractTable,
    dependencyProp: spi.EntityProp | spi.AssociationProp
): Predicate {
    const predicates = dependencyProp.scalarProps!.map(p => {
        const expr = (table as any).__expression(p);
        const dependencyExpr = (dependencyTable as any).__expression(p.targetKeyProp);
        return dependencyExpr.eq(expr);
    });
    return dsl.and(...predicates)!;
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