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

    execute(
        options?: DeleteOptions
    ): Promise<DeletionResult>;
}

export interface ReturnedDelete<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> {
    execute<
        TNullAsUndefined extends boolean = false
    >(
        options?: ReturnableDeleteOptions<TNullAsUndefined>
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
 * Options for delete operations.
 */
export interface DeleteOptions {

    /**
     * How the objects are deleted.
     */
    readonly mode?: DeleteMode;

    /**
     * Action applied to objects that depend on a deleted object,
     * at every level of the dependency chain.
     *
     * Dependents whose association already has a database-level cascade
     * action configured are not affected by this option.
     */
    readonly dissociateAction?: DissociateAction;

    /**
     * Overrides `dissociateAction` for dependent objects whose foreign key
     * is nullable. Falls back to `dissociateAction` if unspecified.
     *
     * Dependents whose association already has a database-level cascade
     * action configured are not affected by this option.
     */
    readonly nullableDissociateAction?: NullableDissociateAction;
}

/**
 * Options for delete operations that return data.
 *
 * @typeParam TNullAsUndefined - Whether empty values are typed and returned
 * as `undefined` instead of `null`.
 */
export interface ReturnableDeleteOptions<
    TNullAsUndefined extends boolean
> extends DeleteOptions {

    /**
     * Whether to return `undefined` instead of `null` for empty values
     * in the returned data.
     *
     * @default false
     */
    readonly nullAsUndefined?: TNullAsUndefined;
}

/**
 * - `AUTO`: Delete logically if the entity supports logical deletion,
 *   otherwise delete physically.
 * - `PHYSICAL`: Remove the rows from the database.
 * - `LOGICAL`: Mark the rows as deleted without removing them.
 */
export type DeleteMode = "AUTO" | "PHYSICAL" | "LOGICAL";

/**
 * - `NONE`: Take no action on dependent objects.
 * - `CHECK`: Fail the operation if any dependent objects exist.
 * - `DELETE`: Delete the dependent objects, then process their own
 *   dependents in the same way.
 */
export type DissociateAction = "NONE" | "CHECK" | "DELETE";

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
    readonly location: ReadonlyArray<DeletePath>;
}