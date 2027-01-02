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

import { AnyAssociationModel } from "./association";
import { __MutatedValue, __MutatedMembers, __MutatedLiterals, __MutatedReturn, __MutatedReturnKey } from "./mutate_internal_types";
import { AnyModel } from "@/schema/model";
import { AtLeastOne, ImportedResultType, MutationResult } from "./utils";
import { AbstractMutableBaseQuery, BaseModel, BaseQueryProjection, BaseQuerySelectMapArgs } from "./base_query";
import { Table } from "./table";
import { __TableLike } from "./table_internal_types";
import { __TargetModelOf } from "@/index_internal";
import { PartialTable } from "./partial_table";

export interface MutableInsert<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> {
    row(
        ...values: __MutatedLiterals<TModel, TKeys>
    ): OnConflictInsert<TModel, TKeys, true>;
    
    rows(
        ...rows: ReadonlyArray<__MutatedLiterals<TModel, TKeys>>
    ): OnConflictInsert<TModel, TKeys, true>;

    using(
        fn: (
            ctx: MutableInsertSourceContext<{
                readonly [K in TKeys[number]]: __MutatedMembers<TModel, true>[K & keyof __MutatedMembers<TModel, true>]
            } & BaseQuerySelectMapArgs>
        ) => InsertSource<{
            readonly [K in TKeys[number]]: __MutatedMembers<TModel, true>[K & keyof __MutatedMembers<TModel, true>]
        } & BaseQuerySelectMapArgs>
    ): OnConflictInsert<TModel, TKeys, false>;

    using(
        kind: "DERIVED" | "CTE",
        fn: (
            ctx: MutableInsertSourceContext<{
                readonly [K in TKeys[number]]: __MutatedMembers<TModel, true>[K & keyof __MutatedMembers<TModel, true>]
            } & BaseQuerySelectMapArgs>
        ) => InsertSource<{
            readonly [K in TKeys[number]]: __MutatedMembers<TModel, true>[K & keyof __MutatedMembers<TModel, true>]
        } & BaseQuerySelectMapArgs>
    ): OnConflictInsert<TModel, TKeys, false>;
}

export interface MutableInsertSourceContext<TSelectionMap extends BaseQuerySelectMapArgs> {

    source<
        const TModels extends AtLeastOne<AnyModel | BaseModel<any> | AnyAssociationModel>
    >(
        ...args: [
            ...models: TModels,
            fn: (
                q: MutableInsertSourceQuery<TSelectionMap>,
                ...tables: {
                    [K in keyof TModels]: Table<TModels[K]>
                } extends infer T ? T extends any[] ? T : never : never
            ) => BaseQueryProjection<TSelectionMap>
        ]
    ): InsertSource<TSelectionMap>;

    union(
        ...sources: AtLeastOne<InsertSource<TSelectionMap>>
    ): InsertSource<TSelectionMap>; 

    unionAll(
        ...sources: AtLeastOne<InsertSource<TSelectionMap>>
    ): InsertSource<TSelectionMap>; 

    except(
        ...sources: AtLeastOne<InsertSource<TSelectionMap>>
    ): InsertSource<TSelectionMap>; 

    exceptAll(
        ...sources: AtLeastOne<InsertSource<TSelectionMap>>
    ): InsertSource<TSelectionMap>; 

    intersect(
        ...sources: AtLeastOne<InsertSource<TSelectionMap>>
    ): InsertSource<TSelectionMap>; 

    intersectAll(
        ...sources: AtLeastOne<InsertSource<TSelectionMap>>
    ): InsertSource<TSelectionMap>; 
}

export interface MutableInsertSourceQuery<
    TSelectionMap extends BaseQuerySelectMapArgs
> extends AbstractMutableBaseQuery {

    select(
        selectionMap: TSelectionMap
    ): BaseQueryProjection<TSelectionMap>;

    selectDistinct(
        selectionMap: TSelectionMap
    ): BaseQueryProjection<TSelectionMap>;
}

export interface InsertSource<
    TSelectionMap extends BaseQuerySelectMapArgs
> {
    __type(): { 
        insertSource: BaseQueryProjection<TSelectionMap> | true;
    };
}

export interface InsertBySource<
    TModel extends AnyModel | AnyAssociationModel,
> {
    /**
     * Returns the result set exactly as the database produces it.
     *
     * Note:
     * - There may be fewer result rows than input rows
     *   (e.g. conflicting rows skipped by `doNothing`).
     * - The order of result rows is not guaranteed to match the input order.
     *
     * Do not correlate results with input rows by array index.
     */
    returning<
        const TReturnedKeys extends AtLeastOne<__MutatedReturnKey<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedInsert<TModel, TReturnedKeys, false>;

    execute(): Promise<MutationResult>;
}

export interface InsertByValues<
    TModel extends AnyModel | AnyAssociationModel,
> {
    /**
     * Returns the result set exactly as the database produces it.
     *
     * Note:
     * - There may be fewer result rows than input rows
     *   (e.g. conflicting rows skipped by `doNothing`).
     * - The order of result rows is not guaranteed to match the input order.
     *
     * Do not correlate results with input rows by array index.
     */
    returning<
        const TReturnedKeys extends AtLeastOne<__MutatedReturnKey<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedInsert<TModel, TReturnedKeys, false>;

    /**
     * Returns results aligned one-to-one with the input rows.
     *
     * - The returned array has the same length as the input.
     * - `rows[i]` corresponds to the `i`-th input row.
     * - The entry is `null` if that input row produced no result.
     */
    returningAligned<
        const TReturnedKeys extends AtLeastOne<__MutatedReturnKey<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedInsert<TModel, TReturnedKeys, true>;

    execute(): Promise<MutationResult>;
}

export type Insert<
    TModel extends AnyModel | AnyAssociationModel,
    TByValues extends boolean
> = TByValues extends true 
    ? InsertByValues<TModel> 
    : InsertBySource<TModel>;

export type OnConflictInsert<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>,
    TByValues extends boolean
> = 
    TModel extends AnyAssociationModel
        ? OnConflictAssociationInsert<TModel, TByValues>
    : TModel extends AnyModel
        ? OnConflictEntityInsert<TModel, TKeys, TByValues>
    : never;

export type OnConflictEntityInsert<
    TModel extends AnyModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>,
    TAligned extends boolean
> = Insert<TModel, TAligned> & {

    onConflict<
        TConflictKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...conflictKeys: TConflictKeys
    ): OnConflictEntityUpdate<
        TModel,
        TKeys[number],
        Exclude<TKeys[number], TConflictKeys[number]>,
        TAligned
    >;
};

export type OnConflictAssociationInsert<
    TModel extends AnyAssociationModel,
    TAligned extends boolean
> = Insert<TModel, TAligned> & {

    onConflictAll(): OnConflictAssociationUpdate<TModel, TAligned>;

    onConflict<
        TConflictKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...conflictKeys: TConflictKeys
    ): OnConflictAssociationUpdate<TModel, TAligned>;
};

export interface OnConflictEntityUpdate<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends keyof __MutatedMembers<TModel>,
    TUpdatableKeys extends keyof __MutatedMembers<TModel>,
    TAligned extends boolean
> {
    doNothing(): Insert<TModel, TAligned>;

    doFakeUpdate(): Insert<TModel, TAligned>;
    
    doUpdate(
        fn: (ctx: OnConflictEntityUpdateContext<TModel, TKeys, TUpdatableKeys>) => void
    ): Insert<TModel, TAligned>;
}

export interface OnConflictAssociationUpdate<
    TModel extends AnyModel | AnyAssociationModel,
    TAligned extends boolean
> {
    doNothing(): Insert<TModel, TAligned>;

    doFakeUpdate(): Insert<TModel, TAligned>;
}

export interface OnConflictEntityUpdateContext<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends keyof __MutatedMembers<TModel>,
    TUpdatableKeys extends keyof __MutatedMembers<TModel>
> {
    readonly old: PartialTable<TModel, TKeys>;
    readonly new: PartialTable<TModel, TKeys>;
    update<
        TUpdatableKey extends TUpdatableKeys
    >(
        key: TUpdatableKey,
        value: __MutatedValue<__MutatedMembers<TModel>[TUpdatableKey]>
    ): this;
}

export type InsertReturnedRow<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<__MutatedReturnKey<TModel>>,
    TNullAsUndefined extends boolean
> = 
    TKeys["length"] extends 1
        ? __MutatedReturn<TModel, TKeys[0], TNullAsUndefined>
        : {
            -readonly [K in keyof TKeys]: __MutatedReturn<TModel, TKeys[K], TNullAsUndefined>
        };

export interface ReturnedInsert<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<__MutatedReturnKey<TModel>>,
    TAligned extends boolean
> {

    execute<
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
    >;
}
