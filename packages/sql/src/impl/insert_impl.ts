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
import { 
    __MutatedMembers, 
    __MutatedReturn, 
    AnyAssociationModel, 
    AnyModel, 
    AtLeastOne, 
    BaseModel, 
    err, 
    MutationResult, 
    OnConflictAssociationInsert, 
    OnConflictEntityInsert,  
    OnConflictEntityUpdate,
    OnConflictAssociationUpdate, 
    ReturnedInsert, 
    spi, 
    INSERTED_FLAG,
    __MutatedReturnKey,
    InsertByValues,
    ImportedResultType
} from "@ts-grm/core";
import { executeInsert } from "./mutation_executor/execute_insert";
import { hasAll, importedPropsOf } from "./utils";
import { BaseModelImpl } from "./abstract_base_query_impl";
import { OnConflictUpdateContextImpl } from "./on_conflict_update_context_impl";
import { OnConflictEntityUpdateContext } from "@ts-grm/core";
import { MERGED_SOURCE } from "./mutation_executor/utils";

export class InsertImpl<
    TModel extends AnyModel | AnyAssociationModel
> implements InsertByValues<TModel>, spi.InsertContract, spi.Node {

    constructor(
        readonly sqlClient: SqlClientImplementor,
        readonly model: TModel,
        readonly source: Iterable<spi.SourceRow> | BaseModel<any>,
        readonly bindings: ReadonlyArray<spi.Binding> | ReadonlyArray<spi.EntityProp> | ReadonlyArray<spi.AssociationProp>,
        readonly sourceTable: spi.AbstractTable | undefined,
        readonly conflict: spi.InsertConflict | undefined
    ) {
    }

    get kind(): "BY_VALUES" | "BY_BASE_MODEL" {
        return this.source instanceof BaseModelImpl
            ? "BY_BASE_MODEL"
            : "BY_VALUES";
    }

    get entity(): spi.Entity | spi.AssociationEntity {
        return entityOf(this.model);
    }

    async execute(
        options?: {
            readonly nullAsUndefined?: boolean
        }
    ): Promise<any> {
        const result = await executeInsert(
            this.sqlClient,
            this,
            {
                nullAsUndefined: options?.nullAsUndefined ?? false
            }
        );
        return result as MutationResult;
    }

    returning<
        const TReturnedKeys extends AtLeastOne<__MutatedReturnKey<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedInsert<TModel, TReturnedKeys, false> {
        if (keys.length < 1) {
            throw new err.ArgumentError(`The function "returning" must accept at least one key`);
        }
        if (!this.sqlClient.driver.returningStrategy.insertedFlagSupported 
            && keys.find(key => key === INSERTED_FLAG) != null
        ) {
            throw new err.ArgumentError(
                `The returning clause cannot be INSERTED_FLAG because the current database does not support`
            );
        }
        if (!this.sqlClient.driver.returningStrategy.batchSupported
            && this.source instanceof BaseModelImpl
        ) {
            throw new err.ArgumentError(
                "The returning clause is not suppported when the inserted source is base query, " + 
                "because the current database don't support multiple returned rows"
            );
        }
        if (this.sqlClient.driver.returningStrategy.mode === "INSERT_ID") {
            if (!(this.entity instanceof spi.Entity)) {
                throw new err.ArgumentError(
                    `The insert-statement with "returing" must be based on entity ` +
                    `because of the limit of current database`);
            }
            if (!(this.entity.idProp.scalarType?.isNumeric ?? false)) {
                throw new err.ArgumentError(
                    `The insert-statement with "returing" must be based on entity whose id is number ` +
                    `because of the limit of current database`);
            }
            for (const key of keys) {
                if (key !== this.entity.idProp.name && key !== INSERTED_FLAG) {
                    throw new err.ArgumentError(
                        `The insert-statement can only return the id property "${
                            this.entity.idProp.name                            
                        }" or INSERTED_FLAG because of the limit of current database`);
                }
            }
        }
        const returnedProps = importedPropsOf(this.model, keys as ReadonlyArray<string | typeof INSERTED_FLAG>);
        return new ReturnedInsertImpl<TModel, TReturnedKeys, false>(
            this.sqlClient, 
            this.model, 
            this.source, 
            this.bindings, 
            this.sourceTable, 
            this.conflict,
            returnedProps
        );
    }

    returningAligned<
        const TReturnedKeys extends AtLeastOne<__MutatedReturnKey<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedInsert<TModel, TReturnedKeys, true> {
        throw new Error("Not implemented");
    }

    get returnedProps(): ReadonlyArray<spi.EntityProp | spi.AssociationProp | typeof INSERTED_FLAG> | undefined {
        return undefined;
    }

    accept(visitor: spi.Visitor) {
        visitor.visitInsert(this);
    }

    protected createKeys(): Set<string> {
        const keys = new Set<string>();
        if (this.model instanceof BaseModelImpl) {
            for (const binding of this.bindings) {
                keys.add((binding as spi.Binding).prop.path);   
            }
        } else {
            for (const binding of this.bindings) {
                keys.add((binding as spi.EntityProp | spi.AssociationProp).path);   
            }
        }
        return keys;
    }

    static uniqueContraintsOf(
        entity: spi.Entity,
        props: ReadonlyArray<spi.EntityProp> | ReadonlySet<spi.EntityProp>
    ): ReadonlyArray<ReadonlyArray<spi.EntityProp>> {
        const set = props instanceof Set ? props : new Set(props);
        const matchedContrains: Array<ReadonlyArray<spi.EntityProp>> = [];
        for (const contraint of entity.uniqueConstraints) {
            if (contraint.find(p => !set.has(p)) == null) {
                matchedContrains.push(contraint);
            }
        }
        return matchedContrains;
    }
}

export class OnConflictInsertImpl<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> extends InsertImpl<TModel> 
implements OnConflictEntityInsert<any, any, true>, OnConflictAssociationInsert<any, true> {

    constructor(
        readonly sqlClient: SqlClientImplementor,
        readonly model: TModel,
        readonly source: Iterable<spi.SourceRow> | BaseModel<any>,
        readonly bindings: ReadonlyArray<spi.Binding> | ReadonlyArray<spi.EntityProp> | ReadonlyArray<spi.AssociationProp>,
        readonly sourceTable: spi.AbstractTable | undefined
    ) {
        super(sqlClient, model, source, bindings, sourceTable, undefined);
    }
    
    onConflict<
        TConflictKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...conflictKeys: TConflictKeys
    ): any {
        const upsertStrategy = this.sqlClient.driver.upsertStrategy;
        if (!upsertStrategy.mergeInto && !upsertStrategy.insertConflict) {
            throw new err.StateError(
                `Cannot call the function "onConflict", the current database "${
                    this.sqlClient.driver.name
                }" support neither "insert ... on conflict" nor "merge"`
            );
        }
        const entity = entityOf(this.model);
        const keys = this.createKeys();
        const sortedConflictArr = [...conflictKeys].sort() as ReadonlyArray<string>;
        for (let i = 0; i < sortedConflictArr.length; i++) {
            if (i > 0 && sortedConflictArr[i - 1] === sortedConflictArr[i]) {
                throw new err.ArgumentError(`Duplicated conflict key "${sortedConflictArr[i]}"`);
            }
            if (!keys.delete(sortedConflictArr[i]!)) {
                throw new err.ArgumentError(`The conflict key "${sortedConflictArr[i]}" is not belong to inserted keys`);
            }
        }
        if (entity instanceof spi.Entity) {
            let matched = false;
            if (sortArrayEq(sortedConflictArr, entity.idProp.scalarProps!.map(p => p.path).sort())) {
                matched = true;
            } else {
                for (const contraint of entity.uniqueConstraints) {
                    if (sortArrayEq(sortedConflictArr, contraint.map(p => p.path).sort())) {
                        matched = true;
                        break;
                    }
                }
                const insertConflict = upsertStrategy.insertConflict;
                if (typeof insertConflict === "object" && insertConflict.duplicateKeyOnly) {
                    const props = new Set(
                        this.bindings.map(b => 
                            b instanceof spi.EntityProp 
                                ? b 
                                : (b as spi.Binding).prop as spi.EntityProp
                            )
                    );
                    if (hasAll(props, entity.idProp.scalarProps!)) {
                        throw new err.ArgumentError(
                            `The conflict keys must be id property keys ` +
                            `when the id keys are contained by inserted keys ` +
                            `because the current database only support duplicate key`
                        );
                    }
                    const matchedConstraints = InsertImpl.uniqueContraintsOf(entity, props);
                    if (matchedConstraints.length > 1) {
                        throw new err.ArgumentError(
                            `The insert keys contain several(${
                                matchedConstraints.length}
                            ) unique contraints so that duplicated key cannot be determined ` +
                            `because the current database only support duplicate key`
                        );
                    }
                }
            }
            if (!matched) {
                throw new err.ArgumentError(
                    `The conflict key array ${
                        JSON.stringify(conflictKeys)
                    } does not match primary key and any unique contraint`
                );
            }
        } else {
            const props = [
                ...entity.sourceKeyProp.scalarProps!, 
                ...entity.targetKeyProp.scalarProps!
            ];
            if (!sortArrayEq(sortedConflictArr, props.map(p => p.path).sort())) {
                throw new err.ArgumentError(
                    `The conflict key array ${
                        JSON.stringify(conflictKeys)
                    } is does not match the foreign keys of association table ${
                        JSON.stringify(props.map(p => p.path).sort())
                    }`
                );
            }
        }
        return new OnConflictUpdateImpl<
            TModel,
            TKeys[number],
            Exclude<TKeys[number], TConflictKeys[number]>
        >(this, conflictKeys.map(ck => entity.expandedPropMap.get(ck as string)!) as any, keys);
    }

    onConflictAll(): OnConflictAssociationUpdate<TModel, true> {
        const entity = entityOf(this.model);
        if (!(entity instanceof spi.AssociationEntity)) {
            throw new err.StateError(`Only association model support "onConflictAll"`);
        }
        const props = [
            ...entity.sourceKeyProp.scalarProps!, 
            ...entity.targetKeyProp.scalarProps!
        ];
        return new OnConflictUpdateImpl<
            TModel,
            never,
            never
        >(this, props, new Set());
    }
}

class OnConflictUpdateImpl<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends keyof __MutatedMembers<TModel>,
    TUpdatableKeys extends keyof __MutatedMembers<TModel>
> implements OnConflictEntityUpdate<TModel, TKeys, TUpdatableKeys, true>, OnConflictAssociationUpdate<TModel, true> {

    private readonly _replacedByMerge: boolean;

    private readonly _excludedAlias: string;

    constructor(
        private readonly _insertImpl: OnConflictInsertImpl<TModel, AtLeastOne<TKeys>>,
        private readonly _conflictProps: ReadonlyArray<spi.EntityProp> | ReadonlyArray<spi.AssociationProp>,
        private readonly _keys: ReadonlySet<string>
    ) {
        const insertConflict = this._insertImpl.sqlClient.driver.upsertStrategy.insertConflict;
        this._replacedByMerge = !insertConflict;
        this._excludedAlias = 
            this._replacedByMerge 
                ? MERGED_SOURCE
                : typeof insertConflict === "object"
                    ? insertConflict.excludedAlias
                    : "excluded";
    }

    doNothing(): InsertByValues<TModel> {
        const conflict: spi.InsertConflict = {
            replacedByMerge: this._replacedByMerge,
            props: this._conflictProps,
            bindings: undefined,
            targetTable: this._createTargetTable(false),
            sourceTable: this._insertImpl.entity.table(undefined).__lock(
                this._excludedAlias, 
                Array.from(this._keys)
            )
        };
        return new InsertImpl<TModel>(
            this._insertImpl.sqlClient, 
            this._insertImpl.model, 
            this._insertImpl.source, 
            this._insertImpl.bindings, 
            this._insertImpl.sourceTable, 
            conflict
        );
    }

    doFakeUpdate(): InsertByValues<TModel> {
        const conflict: spi.InsertConflict = {
            replacedByMerge: this._replacedByMerge,
            props: this._conflictProps,
            bindings: [],
            targetTable: this._createTargetTable(false),
            sourceTable: this._insertImpl.entity.table(undefined).__lock(
                this._excludedAlias, Array.from(this._keys)
            )
        };
        return new InsertImpl<TModel>(
            this._insertImpl.sqlClient, 
            this._insertImpl.model, 
            this._insertImpl.source, 
            this._insertImpl.bindings, 
            this._insertImpl.sourceTable, 
            conflict
        );
    }

    doUpdate(
        fn: (ctx: OnConflictEntityUpdateContext<TModel, TKeys, TUpdatableKeys>) => void
    ): InsertByValues<TModel> {
        const targetTable = this._createTargetTable(true)!;
        const sourceTable = this._insertImpl.entity.table(undefined).__lock(
            this._excludedAlias, 
            Array.from(this._keys)
        );
        const ctx = new OnConflictUpdateContextImpl<TModel, TKeys, TUpdatableKeys>(
            this._insertImpl.entity,
            targetTable,
            sourceTable
        );
        fn(ctx);
        const conflict: spi.InsertConflict = {
            replacedByMerge: this._replacedByMerge,
            props: this._conflictProps,
            bindings: ctx.bindings,
            targetTable,
            sourceTable
        };
        return new InsertImpl<TModel>(
            this._insertImpl.sqlClient, 
            this._insertImpl.model, 
            this._insertImpl.source, 
            this._insertImpl.bindings, 
            this._insertImpl.sourceTable, 
            conflict
        );
    }

    private _createTargetTable(required: boolean): spi.AbstractTable | undefined {
        if (this._replacedByMerge) {
            return this._insertImpl.entity.table(undefined);
        }
        if (required) {
            return this._insertImpl.entity.table(undefined).__lock("", Array.from(this._keys));
        }
        return undefined;
    }
}

class ReturnedInsertImpl<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<__MutatedReturnKey<TModel>>,
    TAligned extends boolean
> implements spi.InsertContract, spi.Node {

    constructor(
        readonly sqlClient: SqlClientImplementor,
        readonly model: TModel,
        readonly source: Iterable<spi.SourceRow> | BaseModel<any>,
        readonly bindings: ReadonlyArray<spi.Binding> | ReadonlyArray<spi.EntityProp> | ReadonlyArray<spi.AssociationProp>,
        readonly sourceTable: spi.AbstractTable | undefined,
        readonly conflict: spi.InsertConflict | undefined,
        readonly returnedProps: ReadonlyArray<spi.EntityProp | spi.AssociationProp | typeof INSERTED_FLAG>,
    ) {}

    get kind(): "BY_VALUES" | "BY_BASE_MODEL" {
        return this.source instanceof BaseModelImpl
            ? "BY_BASE_MODEL"
            : "BY_VALUES";
    }

    get entity(): spi.Entity | spi.AssociationEntity {
        return (this.model as any).__type().associationModel != null
            ? spi.AssociationEntity.of(this.model as AnyAssociationModel)
            : spi.Entity.of(this.model as AnyModel);
    }

    async execute<
        TNullAsUndefined extends boolean = false
    >(
        options?: {
            readonly nullAsUndefined: TNullAsUndefined
        }
    ): Promise<
        ImportedResultType<
            TModel,
            TKeys,
            TAligned,
            TNullAsUndefined
        >
    > {
        if (!this.sqlClient.driver.returningStrategy.batchSupported) {
            const sourceRows = [...this.source as Iterable<spi.SourceRow>];
            if (sourceRows.length > 1) {
                let affectedRowCount = 0;
                const rows: Array<any> = [];
                for (const sourceRow of sourceRows) {
                    const result = await this._clone([sourceRow]).execute(options);
                    if (result.affectedRowCount !== 0) {
                        affectedRowCount += result.affectedRowCount;
                        rows.push(...result.rows);
                    }
                }
                return {
                    affectedRowCount,
                    rows
                };
            }
        }
        return await executeInsert(
            this.sqlClient,
            this,
            {nullAsUndefined: options?.nullAsUndefined ?? false}
        ) as any;
    }

    accept(visitor: spi.Visitor) {
        visitor.visitInsert(this);
    }

    private _clone(
        source: Iterable<spi.SourceRow>
    ): ReturnedInsertImpl<TModel, TKeys, any> {
        return new ReturnedInsertImpl(
            this.sqlClient,
            this.model,
            source,
            this.bindings,
            this.sourceTable,
            this.conflict,
            this.returnedProps
        );
    }
}

export function entityOf(
    model: AnyModel | AnyAssociationModel
): spi.Entity | spi.AssociationEntity {
    return (model as any).__type().associationModel != null
        ? spi.AssociationEntity.of(model as AnyAssociationModel)
        : spi.Entity.of(model as AnyModel);
}

function sortArrayEq(
    arr1: ReadonlyArray<string>, 
    arr2: ReadonlyArray<string>
): boolean {
    if (arr1.length !== arr2.length) {
        return false;
    }
    for (let i = 0; i < arr1.length; i++) {
        if (arr1[i] !== arr2[i]) {
            return false;
        }
    }
    return true;
}
