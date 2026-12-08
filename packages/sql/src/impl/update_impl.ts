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

import { spi, Update } from "@ts-grm/core";
import { executeUpdate } from "./mutation_executor/execute_update";
import { SqlClientImplementor } from "@/sql_client";

export class UpdateImpl implements Update, spi.Node, spi.UpdateContract {

    constructor(
        private readonly _sqlClient: SqlClientImplementor,
        readonly tables: ReadonlyArray<spi.AbstractTable>,
        readonly bindings: ReadonlyArray<spi.Binding>,
        readonly wherePred: spi.AbstractPred | undefined
    ) {
    }

    accept(visitor: spi.Visitor) {
        visitor.visitUpdate(this);
    }

    execute(): Promise<number> {
        return executeUpdate(this._sqlClient, this);
    }
}