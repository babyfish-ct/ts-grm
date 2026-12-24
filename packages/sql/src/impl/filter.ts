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
import { AnyModel, dsl, EntityTable, Predicate, spi } from "@ts-grm/core";

export function withFilters(
    sqlClient: SqlClientImplementor,
    tables: ReadonlyArray<spi.AbstractTable>,
    pred: spi.AbstractPred | undefined
): spi.AbstractPred | undefined {
    let mergedPred = pred;
    for (const table of tables) {
        const entity = table.__entity;
        if (entity != null) {
            const filters = sqlClient.getFilters(entity);
            if (filters.length !== 0) {
                for (const filter of filters) {
                    const pred = filter(table as any as EntityTable<AnyModel>);
                    if (pred != null) {
                        mergedPred = dsl.and(mergedPred as Predicate | undefined, pred) as 
                            spi.AbstractPred;
                    }
                }
            }
            mergedPred = dsl.and(
                mergedPred as Predicate | undefined, 
                (table as spi.AbstractEntityTable).__typePredicate
            ) as spi.AbstractPred;
        }
    }
    return mergedPred;
}