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
    Delete, 
    DeleteOptions, 
    DeletionResult, 
    DeletionResultWithData, 
    err, 
    ReturnableDeleteOptions, 
    ReturnedDelete, 
    spi 
} from "@ts-grm/core";
import { mutatedPropsOf } from "./utils";
import { executeDelete } from "./mutation_executor/execute_delete";
import { InheritanceDirection } from "./mutation_executor/delete_node";

export class DeleteImpl<
    TModel extends AnyModel | AnyAssociationModel
> implements Delete<TModel>, spi.Node, spi.DeleteContract {

    constructor(
        private readonly _sqlClient: SqlClientImplementor,
        readonly model: AnyModel | AnyAssociationModel,
        readonly tables: ReadonlyArray<spi.AbstractTable>,
        readonly wherePred: spi.AbstractPred | undefined
    ) {
    }

    get returnedProps(): ReadonlyArray<spi.EntityProp | spi.AssociationProp> | undefined {
        return undefined;
    }

    execute(
        options?: DeleteOptions
    ): Promise<DeletionResult> {
        return executeDelete(
            this._sqlClient, 
            this, 
            { 
                mode: options?.mode ?? "AUTO",
                dissociateAction: options?.dissociateAction ?? "NONE",
                nullableDissociateAction: options?.nullableDissociateAction ?? options ?.dissociateAction ?? "NONE",
                nullAsUndefined: false 
            },
            { direction: InheritanceDirection.Both }
        ) as any;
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
                `The current database (${driver.name}) does not support the RETURNING clause in DELETE statements.`
            );
        }
        const returnedProps = mutatedPropsOf(this.model, keys as ReadonlyArray<string>);
        return new ReturnedDeleteImpl(
            this._sqlClient,
            this.model,
            this.tables,
            this.wherePred,           
            returnedProps
        );
    }

    accept(visitor: spi.Visitor) {
        visitor.visitDelete(this);
    }
}

export class ReturnedDeleteImpl<
    TModel extends AnyModel | AnyAssociationModel,
    TKeys extends AtLeastOne<keyof __MutatedMembers<TModel>>
> implements ReturnedDelete<TModel, TKeys>, spi.Node, spi.DeleteContract {

    constructor(
        private readonly _sqlClient: SqlClientImplementor,
        readonly model: AnyModel | AnyAssociationModel,
        readonly tables: ReadonlyArray<spi.AbstractTable>,
        readonly wherePred: spi.AbstractPred | undefined,
        readonly returnedProps: ReadonlyArray<spi.EntityProp | spi.AssociationProp> | undefined
    ) {
    }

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
    > {
        return executeDelete(
            this._sqlClient, 
            this, 
            {
                mode: options?.mode ?? "AUTO",
                dissociateAction: options?.dissociateAction ?? "NONE",
                nullableDissociateAction: options?.nullableDissociateAction ?? options ?.dissociateAction ?? "NONE", 
                nullAsUndefined: options?.nullAsUndefined ?? false 
            },
            { direction: InheritanceDirection.Both }
        ) as any;
    }

    accept(visitor: spi.Visitor) {
        visitor.visitDelete(this);
    }
}

export function createDeleteContract(
    sqlClient: SqlClientImplementor,
    model: AnyModel | AnyAssociationModel,
    tables: ReadonlyArray<spi.AbstractTable>,
    wherePred: spi.AbstractPred | undefined,
    returnedProps: ReadonlyArray<spi.EntityProp | spi.AssociationProp> | undefined
): spi.DeleteContract {
    if (returnedProps == null) {
        return new DeleteImpl(
            sqlClient,
            model,
            tables,
            wherePred
        );
    }
    return new ReturnedDeleteImpl(
        sqlClient,
        model,
        tables,
        wherePred,
        returnedProps
    );
}