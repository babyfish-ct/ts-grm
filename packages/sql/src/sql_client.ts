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

import { err, spi, SqlClient } from "@ts-grm/core";
import { SqlClientOptions } from "./cfg/sql_client_options";
import { Driver } from "./driver/deriver";
import { SqlClientImpl } from "./impl/sql_client_impl";
import { DeepPartial, merge } from "./utils";
import { AnyFilter, FilterManager } from "./cfg/filter";
import { Executor } from "./transaction/executor";

export function newSqlClient(
    data: Driver | SqlClient,
    options: DeepPartial<SqlClientOptions>
): SqlClient {
    const originalSqlClient =
        (data as any).createQuery != null
            ? data as SqlClientImplementor
            : undefined;
    const driver = 
        originalSqlClient?.driver ?? (data as Driver);
    const finalOptions = merge(
        options, 
        originalSqlClient?.options ?? createDefaultOptions()
    );
    if (finalOptions.defaultBatchSize < 2) {
        throw new err.ArgumentError(
            `"options.defaultBatchSize" cannot be less than 2 when it is specified`
        );
    }
    if (finalOptions.defaultListBatchSize < 2) {
        throw new err.ArgumentError(
            `"options.defaultListBatchSize" cannot be less than 2 when it is specified`
        );
    }
    if (finalOptions.maxJoinFetchDepth < 0) {
        throw new err.ArgumentError(
            `"options.maxJoinFetchDepth" cannot be less than 0`
        );  
    }
    if (finalOptions.maxJoinFetchOffset < 0) {
        throw new err.ArgumentError(
            `"options.maxJoinFetchOffset" cannot be less than 0`
        );
    }
    if (finalOptions.maxJoinFetchDepth > 10) {
        throw new err.ArgumentError(
            `"options.maxJoinFetchDepth" cannot be greater than 10`
        );  
    }
    if (finalOptions.maxDissociateSubQueryDepth < 1) {
        throw new err.ArgumentError(
            `"options.maxDissociateSubQueryDepth" cannot be less than 1`
        );
    }
    if (finalOptions.maxDissociateSubQueryDepth > 10) {
        throw new err.ArgumentError(
            `"options.maxDissociateSubQueryDepth" cannot be greater than 10`
        );
    }
    return new SqlClientImpl(driver, finalOptions);
}

export interface SqlClientImplementor extends SqlClient {

    readonly driver: Driver;

    readonly options: SqlClientOptions;

    isDirectAssociatedKey(
        expr: spi.PropExprContract
    ): boolean;

    isDirectAssociatedField(
        field: spi.DtoMapperField
    ): boolean;

    getFilters(
        entity: spi.Entity
    ): ReadonlyArray<AnyFilter>;

    readonly executor: Executor;
    
    readonly strategy: spi.DatabaseStrategy;

    readonly isValidated: boolean;

    validate(): Promise<void>;
}

function createDefaultOptions(): SqlClientOptions {
    return {
        strategy: spi.UPPER_SNAKE_CASE_DATABASE_NAMING_STRATEGY,
        defaultBatchSize: 128,
        defaultListBatchSize: 16,
        maxJoinFetchDepth: 5,
        maxJoinFetchOffset: 0,
        maxDissociateSubQueryDepth: 2,
        sqlLogger: {
            pretty: false,
            parameter: "PLACEHOLDER"
        },
        filterManager: new FilterManager(),
        entityManager: undefined,
        isUnorderedPaginationDisabled: false,
        executorCreator: defaultExecutor => defaultExecutor
    };
}
