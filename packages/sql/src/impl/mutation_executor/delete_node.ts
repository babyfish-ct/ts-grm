import { AnyModel, dsl, EntityManager, spi } from "@ts-grm/core";

export async function createDeleteNode(
    entity: spi.Entity,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number
): Promise<DeleteNode> {
    const deleteNode = new DeleteNode(entity);
    await createChildNodes(deleteNode, entityManager, maxDissociateSubQueryDepth);
    return deleteNode;
}

async function createChildNodes(
    parent: DeleteNode,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number
) {
    if (parent.depth > maxDissociateSubQueryDepth) {
        parent.restart();
        return;
    }
    if (parent.entity instanceof spi.Entity) {
        await createDissocateNodes(parent, parent.entity, entityManager, maxDissociateSubQueryDepth);
        await createDerivedNodes(parent, parent.entity, entityManager, maxDissociateSubQueryDepth);
        await createSuperNodes(parent, parent.entity, entityManager, maxDissociateSubQueryDepth);
    }
}

async function createDissocateNodes(
    parent: DeleteNode,
    entity: spi.Entity,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number
): Promise<void> {
    const backProps = await collectBackProps(entity, entityManager);
    for (const backProp of backProps) {
        const path: DeletePath = { kind: "BACK_REF", prop: backProp };
        const deleteNode = new DeleteNode({parent, path});
        await createChildNodes(deleteNode, entityManager, maxDissociateSubQueryDepth);
    }
}

async function createDerivedNodes(
    parent: DeleteNode,
    entity: spi.Entity,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number
): Promise<void> {
    if (parent?.path?.kind === "SUPER") {
        return;
    }
    const inheritanceRoot = parent.inheritanceRoot;
    const tableEntity = (inheritanceRoot.entity as spi.Entity).tableEntity;
    for (const derivedEntity of entity.derivedEntities) {
        if (derivedEntity.tableEntity === tableEntity) {
            await createDerivedNodes(parent, derivedEntity, entityManager, maxDissociateSubQueryDepth);
        } else {
            const path: DeletePath = { kind: "DERIVED", entity: derivedEntity };
            const deleteNode = new DeleteNode({parent: inheritanceRoot, path});
            await createChildNodes(deleteNode, entityManager, maxDissociateSubQueryDepth);
        }
    }
}

async function createSuperNodes(
    parent: DeleteNode,
    entity: spi.Entity,
    entityManager: EntityManager | undefined,
    maxDissociateSubQueryDepth: number
) {
    if (parent?.path?.kind === "DERIVED") {
        return;
    }
    const inheritanceRoot = parent.inheritanceRoot;
    const tableEntity = (inheritanceRoot.entity as spi.Entity).tableEntity;
    for (let superEntity = entity.superEntity; 
        superEntity != null; 
        superEntity = superEntity.superEntity
    ) {
        if (tableEntity != superEntity.tableEntity) {
            const path: DeletePath = { kind: "SUPER", entity: superEntity };
            const deleteNode = new DeleteNode({parent: inheritanceRoot, path});
            await createChildNodes(deleteNode, entityManager, maxDissociateSubQueryDepth);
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

    private _mode: "NORMAL" | "QUERY" | "RESTART" = "NORMAL";

    constructor(
        options: spi.Entity | {
            readonly parent: DeleteNode;
            readonly path: DeletePath;
        }
    ) {
        if (options instanceof spi.Entity) {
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
            if (options.path.kind === "SUPER") {
                options.parent._postNodes.push(this);
            } else {
                options.parent._preNodes.push(this);
            }
        }
    }

    get preNodes(): ReadonlyArray<DeleteNode> {
        return this._preNodes;
    }

    get postNodes(): ReadonlyArray<DeleteNode> {
        return this._postNodes;
    }

    get mode(): "NORMAL" | "QUERY" | "RESTART" {
        return this._mode;
    }

    toJSON(): any {
        return {
            mode: this._mode,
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

    restart() {
        this._mode = "RESTART";
        this.parentNode!._mode = "QUERY"; 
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