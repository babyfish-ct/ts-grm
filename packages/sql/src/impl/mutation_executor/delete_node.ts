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

import { AnyModel, DeletePath, DissociateAction, dsl, EntityManager, Predicate, spi } from "@ts-grm/core";
import { MutableSubQueryImpl } from "../mutable_sub_query_impl";
import { AtomNumSubQueryImpl } from "../atom_sub_query_impl";
import { KeySource } from "./key_source";

export async function createDeleteNode(
    entity: spi.Entity | spi.AssociationEntity,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number,
    ctx: DeleteContext
): Promise<DeleteNode> {
    const deleteNode = new DeleteNode(entity);
    await createChildNodes(deleteNode, entityManager, maxDissociateSubQueryDepth, ctx);
    return deleteNode;
}

async function createChildNodes(
    parent: DeleteNode,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number,
    ctx: DeleteContext
) {
    if (parent.depth > maxDissociateSubQueryDepth) {
        parent.__restart();
        return;
    }
    if (parent.entity instanceof spi.Entity) {
        await createDerivedNodes(parent, parent.entity, entityManager, maxDissociateSubQueryDepth, ctx);
        if (ctx.dissociateAction) {
            await createDissocateNodes(parent, parent.entity, entityManager, maxDissociateSubQueryDepth, ctx);
        }
        await createSuperNodes(parent, parent.entity, ctx);
    }
}

async function createDissocateNodes(
    parent: DeleteNode,
    entity: spi.Entity,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number,
    ctx: DeleteContext
): Promise<void> {
    const backProps = await collectBackProps(entity, entityManager);
    for (const backProp of backProps) {
        const path: DeletePath = Object.assign(Object.create(DELETE_PATH_PROTO), { kind: "BACK_REF", prop: backProp });
        const deleteNode = new DeleteNode({parent, path});
        await createChildNodes(
            deleteNode, 
            entityManager, 
            maxDissociateSubQueryDepth, 
            { ...ctx, direction: InheritanceDirection.Both }
        );
        deleteNode.__attach();
    }
}

async function createDerivedNodes(
    parent: DeleteNode,
    entity: spi.Entity,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number,
    ctx: DeleteContext
): Promise<void> {
    if ((ctx.direction & InheritanceDirection.Derived) === 0) {
        return;
    }
    const inheritanceRoot = parent.inheritanceRoot;
    const tableEntity = (inheritanceRoot.entity as spi.Entity).tableEntity;
    for (const derivedEntity of entity.derivedEntities) {
        if (derivedEntity.tableEntity === tableEntity) {
            await createDerivedNodes(
                parent, 
                derivedEntity, 
                entityManager, 
                maxDissociateSubQueryDepth, 
                { ...ctx, direction: InheritanceDirection.Derived }
            );
        } else {
            const path: DeletePath = Object.assign(Object.create(DELETE_PATH_PROTO), { kind: "DERIVED", entity: derivedEntity });
            const deleteNode = new DeleteNode({parent: inheritanceRoot, path});
            await createChildNodes(
                deleteNode, 
                entityManager, 
                maxDissociateSubQueryDepth, 
                { ...ctx, direction: InheritanceDirection.Derived }
            );
            deleteNode.__attach();
        }
    }
}

async function createSuperNodes(
    parent: DeleteNode,
    entity: spi.Entity,
    ctx: DeleteContext
) {
    if ((ctx.direction & InheritanceDirection.Super) === 0) {
        return;
    }
    const inheritanceRoot = parent.inheritanceRoot;
    const tableEntity = (inheritanceRoot.entity as spi.Entity).tableEntity;
    for (let superEntity = entity.superEntity; 
        superEntity != null; 
        superEntity = superEntity.superEntity
    ) {
        if (tableEntity != superEntity.tableEntity) {
            const path: DeletePath = Object.assign(Object.create(DELETE_PATH_PROTO), { kind: "SUPER", entity: superEntity });
            const deleteNode = new DeleteNode({parent: inheritanceRoot, path});
            deleteNode.__attach();
            deleteNode.__restart();
            break;
        }
    }
}

export class DeleteNode {

    readonly parentNode: DeleteNode | undefined;

    private readonly _preNodes: Array<DeleteNode> = [];

    private readonly _postNodes: Array<DeleteNode> = [];

    readonly depth: number;

    readonly entity: spi.Entity | spi.AssociationEntity;

    readonly path: DeletePath | undefined;

    readonly inheritanceRoot: DeleteNode;

    private _query = false;
    
    private _restart = false;

    constructor(
        options: spi.Entity | spi.AssociationEntity | {
            readonly parent: DeleteNode;
            readonly path: DeletePath;
        }
    ) {
        if (options instanceof spi.Entity || options instanceof spi.AssociationEntity) {
            this.parentNode = undefined;
            this.depth = 0;
            this.entity = options;
            this.path = undefined;
            this.inheritanceRoot = this;
        } else {
            this.parentNode = options.parent;
            this.depth = options.parent.depth + 1;
            switch (options.path.kind) {
                case "BACK_REF":
                    this.entity = options.path.prop.declaringEntity;
                    this.inheritanceRoot = this;
                    break;
                default:
                    this.entity = options.path.entity;
                    this.inheritanceRoot = options.parent.inheritanceRoot;
                    break;
            }
            this.path = options.path;
        }
    }

    get preNodes(): ReadonlyArray<DeleteNode> {
        return this._preNodes;
    }

    get postNodes(): ReadonlyArray<DeleteNode> {
        return this._postNodes;
    }

    get query(): boolean {
        return this._query;
    }

    get restart(): boolean {
        return this._restart;
    }

    toJSON(): any {
        return {
            query: this._query,
            restart: this._restart,
            entity: this.entity.toString(),
            path: this.path != null
                ? this.path.kind === "BACK_REF" 
                    ? `←${this.path.prop.toString()}`
                    : `${this.path.kind.toLowerCase()}:${this.entity.toString()}`
                : undefined,
            preNodes: this._preNodes.map(n => n.toJSON()),
            postNodes: this._postNodes.map(n => n.toJSON())
        };
    }

    predicate(
        table: spi.AbstractEntityTable | spi.AbstractAssociationTable,
        parentTables: ReadonlyArray<spi.AbstractTable>,
        parentPredicate: spi.AbstractPred | undefined,
    ): spi.AbstractPred | undefined {
        if (parentPredicate == null) {
            return undefined;
        }
        const path = this.path!;
        const mutableQuery = new MutableSubQueryImpl(parentTables);
        switch (path.kind) {
            case "BACK_REF":
                mutableQuery.where(dependencyExists(table, parentTables[0]!, path.prop));
                break;
            case "DERIVED":
                mutableQuery.where(superExists(table, parentTables[0]!));
                break;
            case "SUPER":
                mutableQuery.where(superExists(parentTables[0]!, table));
                break;
        }
        mutableQuery.where(parentPredicate as Predicate | undefined);
        const subQuery = new AtomNumSubQueryImpl(
            mutableQuery, 
            mutableQuery.select(dsl.constant(1)),
            undefined
        );
        return dsl.exists(subQuery) as spi.AbstractPred | undefined;
    }

    __restart() {
        this._restart = true;
        this.parentNode!._query = true;
    }

    __attach() {
        if (this.path != null) {
            if (this.path.kind === "SUPER") {
                this.parentNode!._postNodes.push(this);
            } else {
                this.parentNode!._preNodes.push(this);
            }
        }
    }
}

export interface DeleteContext {
    readonly dissociateAction: DissociateAction;
    readonly direction: InheritanceDirection;
    readonly restartedDeleteNode?: DeleteNode | undefined;
    readonly keySource?: KeySource | undefined;
}

export enum InheritanceDirection {
    Super = 1 << 0,
    Derived = 1 << 1,
    Both = Super | Derived
}

async function collectBackProps(
    entity: spi.Entity,
    entityManager: EntityManager | undefined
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
    if (entityManager != null) {
        for (const backProp of await entityManager.backProps(entity)) {
            backProps.add(backProp);
        } 
    }
    return Array.from(backProps);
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

function toString(this: DeletePath): string {
    switch (this.kind) {
        case "BACK_REF":
            return `←${this.prop.toString()}`;
        case "DERIVED":
            return `derived:${this.entity.name}`;
        case "SUPER":
            return `super:${this.entity.name}`;
        default:
            return "";
    }
}

function toJSON(this: DeletePath): string {
    return this.toString();
}

const DELETE_PATH_PROTO = {
    toString,
    toJSON  
};