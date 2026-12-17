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
import { AnyModel, DeleteMode, DissociateAction, dsl, err, NullableDissociateAction, Predicate, spi } from "@ts-grm/core";
import { DEFAULT_TRANSACTION_OPTIONS, MutationResult, processMutationRows } from "./utils";
import { Composite } from "@/sql/fragment";
import { SqlBuilder } from "@/sql/sql_builder";
import { DeletePurpose } from "@/transaction/executor";
import { entityOf } from "../insert_impl";
import { usingExplicitPurpose } from "../query_executor/util";
import { executeUpdate } from "./execute_update";
import { ReturnedUpdateImpl, UpdateImpl } from "../update_impl";
import { DeleteImpl } from "../delete_impl";
import { MutableSubQueryImpl } from "../mutable_sub_query_impl";
import { AtomNumSubQueryImpl } from "../atom_sub_query_impl";

export async function executeDelete(
    sqlClient: SqlClientImplementor,
    ctx: DeleteContext,
    options: DeleteOptions
): Promise<MutationResult> {
    const del = ctx.del;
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
    await executeDeleteDerived(sqlClient, ctx, options);
    await executeDissociate(sqlClient, ctx, options);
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
        await executeDeleteSuper(sqlClient, ctx, options);
        return { affectedRowCount };
    }
    const rows = await transactionManager.execute(DEFAULT_TRANSACTION_OPTIONS, async () => {
        return await sqlClient.executor.executeQuery(sql, args, purpose);
    });
    await executeDeleteSuper(sqlClient, ctx, options);
    return {
        affectedRowCount: rows.length,
        rows: processMutationRows(rows, del.returnedProps, options.nullAsUndefined, undefined)
    };
}

export class DeleteContext {

    readonly parent: DeleteContext | undefined;

    readonly path: DeletePath | undefined;

    constructor(
        readonly del: spi.DeleteContract,
        options: {
            readonly parent?: DeleteContext,
            readonly path: DeletePath  
        } | undefined
    ) {
        this.parent = options?.parent;
        this.path = options?.path;
    }

    get inheritanceRoot(): DeleteContext {
        if (this.parent == null) {
            return this;
        }
        const kind = this.path!.kind;
        for (let c: DeleteContext | undefined = this; c != null; c = c.parent) {
            if (c.path?.kind !== kind) {
                return c;
            }
        }
        throw new err.StateError(`Internal bug`);
    }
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

async function executeDissociate(
    sqlClient: SqlClientImplementor,
    ctx: DeleteContext,
    options: DeleteOptions
): Promise<{
    readonly [key: string]: MutationResult
}> {
    const del = ctx.del;
    const entity = entityOf(del.model);
    if (!(entity instanceof spi.Entity)) {
        return {};
    }
    if (options.dissociateAction === "NONE" && options.nullableDissociateAction === "NONE") {
        return {};
    }
    del.tables[0]!.__suspendLock();
    try {
        const backProps = await collectBackProps(sqlClient, entity);
        for (const backProp of backProps) {
            const dissociatedEntity = backProp.declaringEntity as spi.Entity | spi.AssociationEntity;
            let table = dissociatedEntity.table(undefined);
            if (!sqlClient.driver.deleteStrategy.aliasRequired) {
                table = table.__lock("", undefined);
            }
            const mutableQuery = new MutableSubQueryImpl(del.tables);
            mutableQuery
                .where(dependencyExists(table, del.tables[0]!, backProp))
                .where(del.wherePred as Predicate | undefined);
            const subQuery = new AtomNumSubQueryImpl(
                mutableQuery, 
                mutableQuery.select(dsl.constant(1)),
                undefined
            );
            const deepDel = new DeleteImpl(
                sqlClient,
                dissociatedEntity.model,
                [table],
                dsl.exists(subQuery) as spi.AbstractPred | undefined
            );
            await executeDelete(
                sqlClient, 
                new DeleteContext(deepDel, {
                    parent: ctx,
                    path: { kind: "BACK_REF", prop: backProp }
                }), 
                { ...options, mode: "PHYSICAL" }
            );
        }
    } finally {
        del.tables[0]!.__resumeLock();
    }
    return {};
}

async function collectBackProps(
    sqlClient: SqlClientImplementor,
    entity: spi.Entity
): Promise<ReadonlyArray<spi.EntityProp | spi.AssociationProp>> {
    const backProps = new Set<spi.EntityProp | spi.AssociationProp>();
    const tableEntity = entity.tableEntity;
    for (const prop of entity.allPropMap.values()) {
        if (prop.associationType == null 
            || prop.declaringEntity.tableEntity !== tableEntity 
            || prop.middleEntity != null
        ) {
            continue;
        }
        if (prop.storageType === "MIDDLE_TABLE") {
            const model = dsl.associationModel(entity.model as AnyModel, prop.name);
            const associationEntity = spi.AssociationEntity.of(model);
            backProps.add(associationEntity.sourceKeyProp);
        } else if (prop.mappedByProp != null) {
            backProps.add(prop.mappedByProp.referenceKeyProp!);
        }
    }
    const entityManager = sqlClient.options.entityManager;
    if (entityManager != null) {
        for (const otherEntity of await entityManager.entities()) {
            if (otherEntity !== entity) {
                for (const backProp of otherEntity.allPropMap.values()) {
                    if (backProp.associationType == null 
                        || backProp.targetEntity!.tableEntity !== tableEntity 
                        || backProp.middleEntity != null
                    ) {
                        continue;
                    }
                    if (backProp.storageType === "MIDDLE_TABLE") {
                        const model = (dsl.associationModel(backProp.declaringEntity!.model as AnyModel, backProp.name) as any).inversedModel;
                        const associationEntity = spi.AssociationEntity.of(model);
                        backProps.add(associationEntity.sourceKeyProp);
                    } else if (backProp.mappedByProp == null) {
                        backProps.add(backProp.referenceKeyProp!);
                    }
                }
            }
        }
    }
    return Array.from(backProps);
}

async function executeDeleteDerived(
    sqlClient: SqlClientImplementor,
    ctx: DeleteContext,
    options: DeleteOptions
): Promise<{
    readonly [key: string]: MutationResult
}> {
    if (ctx.path?.kind === "SUPER") {
        return {};
    }
    const del = ctx.del;
    const entity = entityOf(del.model);
    if (!(entity instanceof spi.Entity)) {
        return {};
    }
    const inheritanceRootDel = ctx.inheritanceRoot.del;
    const tableEntity = entity.tableEntity;
    const derivedEntities = entity.derivedEntities;
    if (derivedEntities.length === 0) {
        return {};
    }
    for (const derivedEntity of derivedEntities) {
        if (derivedEntity.tableEntity === tableEntity) {
            await executeDeleteDerived(
                sqlClient,
                new DeleteContext(del, {
                    parent: ctx,
                    path: { kind: "DERIVED", entity: derivedEntity } 
                }),
                options
            );
        } else {
            let table = derivedEntity.table(undefined);
            if (!sqlClient.driver.deleteStrategy.aliasRequired) {
                table = table.__lock("", undefined);
            }
            const mutableQuery = new MutableSubQueryImpl(inheritanceRootDel.tables);
            mutableQuery
                .where(superExists(table, inheritanceRootDel.tables[0]!))
                .where(inheritanceRootDel.wherePred as Predicate | undefined);
            const subQuery = new AtomNumSubQueryImpl(
                mutableQuery, 
                mutableQuery.select(dsl.constant(1)),
                undefined
            );
            const deepDel = new DeleteImpl(
                sqlClient,
                derivedEntity.model,
                [table],
                dsl.exists(subQuery) as spi.AbstractPred | undefined
            );
            inheritanceRootDel.tables[0]!.__suspendLock();
            try {
                await executeDelete(
                    sqlClient, 
                    new DeleteContext(deepDel, { 
                        parent: ctx, 
                        path: { kind: "DERIVED", entity: derivedEntity }
                    }), 
                    { ...options, mode: "PHYSICAL" }
                );
            } finally {
                inheritanceRootDel.tables[0]!.__resumeLock();
            }
        }
    }
    return {};
}

async function executeDeleteSuper(
    sqlClient: SqlClientImplementor,
    ctx: DeleteContext,
    options: DeleteOptions
): Promise<{
    readonly [key: string]: MutationResult
}> {
    if (ctx?.path?.kind === "DERIVED") {
        return {};
    }
    const del = ctx.del;
    const entity = entityOf(del.model);
    if (!(entity instanceof spi.Entity)) {
        return {};
    }
    const inheritanceRootDel = ctx.inheritanceRoot.del;
    const tableEntity = entity.tableEntity;
    for (let superEntity = entity.superEntity; superEntity != null; superEntity = superEntity.superEntity) {
        if (superEntity.tableEntity !== tableEntity) {
            let table = superEntity.table(undefined);
            if (!sqlClient.driver.deleteStrategy.aliasRequired) {
                table = table.__lock("", undefined);
            }
            const mutableQuery = new MutableSubQueryImpl(inheritanceRootDel.tables);
            mutableQuery
                .where(superExists(inheritanceRootDel.tables[0]!, table))
                .where(inheritanceRootDel.wherePred as Predicate | undefined);
            const subQuery = new AtomNumSubQueryImpl(
                mutableQuery, 
                mutableQuery.select(dsl.constant(1)),
                undefined
            );
            const deepDel = new DeleteImpl(
                sqlClient,
                superEntity.model,
                [table],
                dsl.exists(subQuery) as spi.AbstractPred | undefined
            );
            inheritanceRootDel.tables[0]!.__suspendLock();
            try {
                await executeDelete(
                    sqlClient, 
                    new DeleteContext(deepDel, {
                        parent: ctx,
                        path: { kind: "SUPER", entity: superEntity }
                    }),
                    { ...options, mode: "PHYSICAL" }
                );
            } finally {
                inheritanceRootDel.tables[0]!.__resumeLock();
            }
            return {};
        }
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

function superExists(
    table: spi.AbstractTable,
    superTable: spi.AbstractTable,
): Predicate {
    const idProp = table.__entity!.idProp;
    const superEntity = superTable.__entity;
    const predicates = idProp.scalarProps!.map(p => {
        const expr = (table as any).__expression(p);
        const superExpr = (superTable as any).__expression(superEntity?.expandedPropMap.get(p.path));
        return superExpr.eq(expr);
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
