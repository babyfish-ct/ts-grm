import { EntityProp } from "@/impl/entity_prop";
import { AnyAssociationModel, AnyModel, MutationResult } from "..";
import { __MutatedMembers, __MutatedReturn } from "./mutate_internal_types";
import { AtLeastOne, MutationResultWithData } from "./utils";
import { AssociationProp } from "@/impl/association_entity";
import { Entity } from "@/impl/entity";

export interface Delete<TModel extends AnyModel | AnyAssociationModel> {

    returning<
        const TReturnedKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedDelete<TModel, TReturnedKeys>;

    mode(mode: DeleteMode): Delete<TModel>;

    dissociate(dissociate: boolean): Delete<TModel>;

    ignoreFilters(): Delete<TModel>;

    execute(): Promise<DeletionResult>;
}

export interface ReturnedDelete<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> {
    mode(mode: DeleteMode): ReturnedDelete<TModel, TKeys>;

    dissociate(dissociate: boolean): ReturnedDelete<TModel, TKeys>;

    ignoreFilters(): ReturnedDelete<TModel, TKeys>;

    execute<
        TNullAsUndefined extends boolean = false
    >(
        options?: {
            nullAsUndefined: TNullAsUndefined
        }
    ): Promise<
        TKeys["length"] extends 1
            ? DeletionResultWithData<
                __MutatedReturn<TModel, TKeys[0], TNullAsUndefined> 
            >
            : DeletionResultWithData<{
                -readonly [K in keyof TKeys]: __MutatedReturn<TModel, TKeys[K], TNullAsUndefined> 
            }>
    >;
}



/**
 * - `AUTO`: Delete logically if the entity supports logical deletion,
 *   otherwise delete physically.
 * - `PHYSICAL`: Remove the rows from the database.
 * - `LOGICAL`: Mark the rows as deleted without removing them.
 */
export type DeleteMode = "AUTO" | "PHYSICAL" | "LOGICAL";

export type DissociateAction = boolean;

/**
 * Actions available when the foreign key of the dependent object is nullable.
 *
 * In addition to the values of `DissociateAction`:
 *
 * - `SET_NULL`: Keep the dependent objects, but set their foreign key
 *   to null. Their own dependents are not affected.
 */
export type NullableDissociateAction = DissociateAction | "SET_NULL";

export type DeletePath = DissociatePath | InheritPath;

export interface DissociatePath { 
    readonly kind: "BACK_REF";
    readonly prop: EntityProp | AssociationProp;
}

export interface InheritPath {
    readonly kind: "SUPER" | "DERIVED";
    readonly entity: Entity
}

export interface DeletionResult extends MutationResult {

    readonly dissociatedMap: {
        readonly [key: string]: DissociationResult;
    }
}

export interface DeletionResultWithData<T> extends MutationResultWithData<T> {

    readonly dissociatedMap: {
        readonly [key: string]: DissociationResult;
    }
}

export interface DissociationResult extends DeletionResult {
    readonly path: DeletePath;
}