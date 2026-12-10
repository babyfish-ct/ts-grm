import { AnyAssociationModel, AnyModel, MutationResult } from "..";
import { __MutatedMembers, __MutatedReturn } from "./mutate_internal_types";
import { AtLeastOne, MutationResultWithData } from "./utils";

export interface Delete<TModel extends AnyModel | AnyAssociationModel> {

    setMode(mode: DeleteMode): Delete<TModel>;

    returning<
        const TReturnedKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedDelete<TModel, TReturnedKeys>;

    execute(): Promise<MutationResult>;
}

export interface ReturnedDelete<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> {
    setMode(mode: DeleteMode): ReturnedDelete<TModel, TKeys>;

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

export type DeleteMode = "AUTO" | "PHYSICAL" | "LOGICAL";
