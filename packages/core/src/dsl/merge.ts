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

import { AnyModel } from "@/schema/model";
import { AnyAssociationModel } from "./association";
import { __MergeMatchedContext, __MutatedLiterals, __MutatedMembers, __MutatedReturn, __MutatedValue, __MutatedReturnKey, __MergeConditionContext, __MergeUnmatchedContext } from "./mutate_internal_types";
import { BaseModel, BaseQuery, BaseQueryMapOf } from "./base_query";
import { Predicate } from "./expression";
import { __MakeType, __TableLike } from "./table_internal_types";
import { AtLeastOne, MutationResult, MutationResultWithData } from "./utils";
import { Table } from "./table";
import { PartialTable } from "./partial_table";

export interface MutableMerge<
    TModel extends AnyModel | AnyAssociationModel
> {
    using<
        const TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...keys: TKeys
    ): MutableMergeByValues<
        TModel,  
        TKeys
    >;

    using<
        TQuery extends BaseQuery<any>
    >(
        query: TQuery    
    ): MutableMergeMatcher<
        TModel, 
        Table<BaseModel<BaseQueryMapOf<TQuery>>, "NONE">,
        false
    >;

    using<
        TSourceModel extends BaseModel<any>
    >(
        model: TSourceModel
    ): MutableMergeMatcher<
        TModel, 
        Table<TSourceModel, "NONE">,
        false
    >;
}

export interface MutableMergeByValues<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> {
    row(
        ...values: __MutatedLiterals<TModel, TKeys>
    ): MutableMergeMatcher<TModel, PartialTable<TModel, TKeys[number]>, true>;

    rows(
        ...rows: ReadonlyArray<
            __MutatedLiterals<TModel, TKeys>
        >
    ): MutableMergeMatcher<TModel, PartialTable<TModel, TKeys[number]>, true>;
}

export interface MutableMergeMatcher<
    TModel extends AnyModel | AnyAssociationModel,
    TSourceTableLike extends __TableLike,
    TByValues extends boolean
> {
    on(
        fn: (
            ctx: __MergeConditionContext<TModel, TSourceTableLike>
        ) => Predicate
    ): MutableMergeMatchable<TModel, TSourceTableLike, TByValues>;
}

export interface MutableMergeMatchable<
    TModel extends AnyModel | AnyAssociationModel,
    TSourceTableLike extends __TableLike,
    TByValues extends boolean
> {
    matched(
        fn?: (ctx: __MergeMatchedContext<TModel, TSourceTableLike>) => void
    ): MutableMergeUnmatchable<TModel, TSourceTableLike, TByValues>;
}

export interface MutableMergeUnmatchable<
    TModel extends AnyModel | AnyAssociationModel,
    TSourceTableLike extends __TableLike,
    TByValues extends boolean
> {
    unmatched(
        fn?: (ctx: __MergeUnmatchedContext<TModel, TSourceTableLike>) => void    
    ): TByValues extends true 
        ? MergeByValues<TModel>
        : MergeBySource<TModel>;
}

export interface MergeBySource<
    TModel extends AnyModel | AnyAssociationModel
> {
    execute(): Promise<MutationResult>;

    returning<
        const TKeys extends AtLeastOne<__MutatedReturnKey<TModel>>
    >(
        ...keys: TKeys
    ): ReturnedMerge<TModel, TKeys, false>;
}

export interface MergeByValues<
    TModel extends AnyModel | AnyAssociationModel
> {
    execute(): Promise<MutationResult>;

    /**
     * Returns the result set exactly as the database produces it.
     *
     * Note:
     * - There may be fewer result rows than input rows
     *   (e.g. conflicting rows skipped by `doNothing`, or unmatched rows).
     * - The order of result rows is not guaranteed to match the input order.
     *
     * Do not correlate results with input rows by array index.
     * Use {@link returningAligned} if you need that correspondence.
     */
    returning<
        const TKeys extends AtLeastOne<__MutatedReturnKey<TModel>>
    >(
        ...keys: TKeys
    ): ReturnedMerge<TModel, TKeys, false>;

    /**
     * Returns results aligned one-to-one with the input rows.
     *
     * - The returned array has the same length as the input.
     * - `rows[i]` corresponds to the `i`-th input row.
     * - The entry is `null`/`undefined` if that input row produced no result.
     *
     * Only available when the data source is provided by `row(...)` or `rows(...)`.
     */
    returningAligned<
        const TKeys extends AtLeastOne<__MutatedReturnKey<TModel>>
    >(
        ...keys: TKeys
    ): ReturnedMerge<TModel, TKeys, true>;
}

export interface ReturnedMerge<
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
        TAligned extends false
            ? TKeys["length"] extends 1
                ? MutationResultWithData<
                    __MutatedReturn<TModel, TKeys[0], TNullAsUndefined> 
                >
                : MutationResultWithData<{
                    -readonly [K in keyof TKeys]: __MutatedReturn<TModel, TKeys[K], TNullAsUndefined> 
                }>
        : TNullAsUndefined extends true
            ? TKeys["length"] extends 1
                ? MutationResultWithData<
                    __MutatedReturn<TModel, TKeys[0], TNullAsUndefined> | undefined
                >
                : MutationResultWithData<{
                    -readonly [K in keyof TKeys]: __MutatedReturn<TModel, TKeys[K], TNullAsUndefined> 
                } | undefined>
        : TKeys["length"] extends 1
            ? MutationResultWithData<
                __MutatedReturn<TModel, TKeys[0], TNullAsUndefined> | null
            >
            : MutationResultWithData<{
                -readonly [K in keyof TKeys]: __MutatedReturn<TModel, TKeys[K], TNullAsUndefined> 
            } | null>
    >;
}
