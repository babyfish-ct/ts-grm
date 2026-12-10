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
import { __MutatedMembers, __MutatedReturn, AnyAssociationModel, AnyModel, AtLeastOne, Delete, DeleteMode, err, MutationResult, MutationResultWithData, ReturnedDelete, spi } from "@ts-grm/core";
import { mutatedPropsOf } from "./utils";
import { executeDelete } from "./mutation_executor/execute_delete";

export class DeleteImpl<
    TModel extends AnyModel | AnyAssociationModel
> implements Delete<TModel>, spi.Node, spi.DeleteContract {

    constructor(
        private readonly _sqlClient: SqlClientImplementor,
        readonly model: AnyModel | AnyAssociationModel,
        readonly tables: ReadonlyArray<spi.AbstractTable>,
        readonly wherePred: spi.AbstractPred | undefined,
        readonly mode: DeleteMode
    ) {
    }

    get returnedProps(): ReadonlyArray<spi.EntityProp | spi.AssociationProp> | undefined {
        return undefined;
    }

    setMode(mode: DeleteMode): Delete<TModel> {
        if (this.mode === mode) {
            return this;
        }
        return new DeleteImpl(
            this._sqlClient, 
            this.model, 
            this.tables, 
            this.wherePred, 
            mode
        );
    }

    execute(): Promise<MutationResult> {
        return executeDelete(this._sqlClient, this, { nullAsUndefined: false }) as any;
    }

    returning<
        const TReturnedKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
    >(
        ...keys: TReturnedKeys
    ): ReturnedDelete<TModel, TReturnedKeys> {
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
        return new ReturnedDeleteImpl(
            this._sqlClient,
            this.model,
            this.tables,
            this.wherePred,           
            returnedProps,
            this.mode
        );
    }

    accept(visitor: spi.Visitor) {
        visitor.visitDelete(this);
    }
}

class ReturnedDeleteImpl<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> implements ReturnedDelete<TModel, TKeys>, spi.Node, spi.DeleteContract {

    constructor(
        private readonly _sqlClient: SqlClientImplementor,
        readonly model: AnyModel | AnyAssociationModel,
        readonly tables: ReadonlyArray<spi.AbstractTable>,
        readonly wherePred: spi.AbstractPred | undefined,
        readonly returnedProps: ReadonlyArray<spi.EntityProp | spi.AssociationProp> | undefined,
        readonly mode: DeleteMode
    ) {
    }

    setMode(mode: DeleteMode): ReturnedDelete<TModel, TKeys> {
        if (this.mode === mode) {
            return this;
        }
        return new ReturnedDeleteImpl(
            this._sqlClient, 
            this.model, 
            this.tables, 
            this.wherePred, 
            this.returnedProps,
            mode
        );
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
        return executeDelete(
            this._sqlClient, 
            this, 
            { nullAsUndefined: options?.nullAsUndefined ?? false }
        ) as any;
    }

    accept(visitor: spi.Visitor) {
        visitor.visitDelete(this);
    }
}