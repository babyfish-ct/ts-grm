import { AnyModel } from "@/schema/model";
import { Predicate } from "./expression";
import { AnyAssociationModel } from "./association";
import { __MutatedMembers, __MutatedReturn, __MutatedValue } from "./mutate_internal_types";
import { __ReferencePropContract, __ScalarPropContract } from "@/schema/prop_internal_types";
import { __AllModelMembers, __RequiredModelKey } from "@/schema/model_internal_types";
import { __MakeExpression } from "./table_internal_types";
import { AtLeastOne, MutationResult, MutationResultWithData } from "./utils";

export interface MutableUpdate<TModel extends AnyModel | AnyAssociationModel> {

    set<
        TKey extends keyof __MutatedMembers<TModel>
    >(
        key: TKey,
        value: __MutatedValue<__MutatedMembers<TModel>[TKey]>
    ): this;

    where(
        ...predicates: ReadonlyArray<Predicate | null | undefined>
    ): this;
}

export interface Update<
    TModel extends AnyModel | AnyAssociationModel
> {
    returning<
        const TReturnedKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedUpdate<TModel, TReturnedKeys>;
    
    ignoreFilters(): Update<TModel>;
    
    execute(): Promise<MutationResult>;
}

export interface ReturnedUpdate<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> {

    ignoreFilters(): ReturnedUpdate<TModel, TKeys>;
    
    execute<
        TNullAsUndefined extends boolean = false
    >(
        options?: {
            readonly nullAsUndefined: TNullAsUndefined
        }
    ): Promise<
        TKeys["length"] extends 1
            ? MutationResultWithData<
                __MutatedReturn<TModel, TKeys[0], TNullAsUndefined> 
            >
            : MutationResultWithData<{
                -readonly [K in keyof TKeys]: __MutatedReturn<TModel, TKeys[K], TNullAsUndefined> 
            }>
    >;
}