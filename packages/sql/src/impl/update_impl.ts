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

import { __MutatedMembers, __MutatedReturn, AnyAssociationModel, AnyModel, AtLeastOne, err, MutationResult, MutationResultWithData, ReturnedUpdate, spi, Update } from "@ts-grm/core";
import { executeUpdate } from "./mutation_executor/execute_update";
import { SqlClientImplementor } from "@/sql_client";
import { mutatedPropsOf } from "./utils";

export class UpdateImpl<
    TModel extends AnyModel | AnyAssociationModel
> implements Update<TModel>, spi.Node, spi.UpdateContract {

    constructor(
        private readonly _sqlClient: SqlClientImplementor,
        readonly model: AnyModel | AnyAssociationModel,
        readonly tables: ReadonlyArray<spi.AbstractTable>,
        readonly bindings: ReadonlyArray<spi.Binding>,
        readonly wherePred: spi.AbstractPred | undefined,
        readonly isFilterIgnored: boolean
    ) {
    }

    get returnedProps(): ReadonlyArray<spi.EntityProp | spi.AssociationProp> | undefined {
        return undefined;
    }

    execute(): Promise<MutationResult> {
        return executeUpdate(this._sqlClient, this, { nullAsUndefined: false }) as any;
    }

    returning<
        const TReturnedKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedUpdate<TModel, TReturnedKeys> {
        if (keys.length < 1) {
            throw new err.ArgumentError(`The function "returning" must accept at least one key`);
        }
        const driver = this._sqlClient.driver;
        if (!driver.updateStrategy.returnable) {
            throw new err.StateError(
                `The current database (${driver.name}) does not support the RETURNING clause in UPDATE statements.`
            );
        }
        const returnedProps = mutatedPropsOf(this.model, keys as ReadonlyArray<string>);
        return new ReturnedUpdateImpl(
            this._sqlClient,
            this.model,
            this.tables,
            this.bindings,
            this.wherePred,    
            this.isFilterIgnored,
            returnedProps
        );
    }

    ignoreFilters(): Update<TModel> {
        return new UpdateImpl(
            this._sqlClient,
            this.model,
            this.tables,
            this.bindings,
            this.wherePred,    
            true
        );
    }

    accept(visitor: spi.Visitor) {
        visitor.visitUpdate(this);
    }
}

export class ReturnedUpdateImpl<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> implements ReturnedUpdate<TModel, TKeys>, spi.Node, spi.UpdateContract {

    constructor(
        private readonly _sqlClient: SqlClientImplementor,
        readonly model: AnyModel | AnyAssociationModel,
        readonly tables: ReadonlyArray<spi.AbstractTable>,
        readonly bindings: ReadonlyArray<spi.Binding>,
        readonly wherePred: spi.AbstractPred | undefined,
        readonly isFilterIgnored: boolean,
        readonly returnedProps: ReadonlyArray<spi.EntityProp | spi.AssociationProp> | undefined
    ) {
    }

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
    > {
        return executeUpdate(
            this._sqlClient, 
            this, 
            { nullAsUndefined: options?.nullAsUndefined ?? false }
        ) as any;
    }

    ignoreFilters(): ReturnedUpdate<TModel, TKeys> {
        return new ReturnedUpdateImpl(
            this._sqlClient,
            this.model,
            this.tables,
            this.bindings,
            this.wherePred,
            true,
            this.returnedProps
        );
    }

    accept(visitor: spi.Visitor) {
        visitor.visitUpdate(this);
    }
}