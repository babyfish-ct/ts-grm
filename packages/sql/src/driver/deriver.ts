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

import { NodeRender, NodeRenderContext } from "./node_render";
import { TransactionManager } from "@/transaction/transaction_manger";
import { FetchRangeOptions, ScalarType, spi } from "@ts-grm/core";
import { Composite } from "@/sql/fragment";
import { DataGetter } from "@/impl/mutation_executor/utils";

export interface Driver extends spi.DatabaseKeywordStrategy {

    readonly name: string;

    readonly transactionManager: TransactionManager;

    readonly nodeRender: NodeRender;

    readonly nameParameterPrefix: string | undefined;

    readonly parameterTypeSuffix: ((scalarType: ScalarType<any>) => string) | undefined;

    readonly isRecursiveKeywordRequired: boolean;

    readonly isUnorderedPaginationAllowed: boolean;

    readonly paginationStrategy: PaginationStrategy;

    readonly upsertStrategy: UpsertStrategy;

    readonly updateStrategy: UpdateStrategy;

    readonly deleteStrategy: DeleteStragtegy;

    readonly sourceRowsAsQuery: boolean;

    readonly returningStrategy: ReturningStrategy;

    readonly requiresInlineConstraints: boolean;

    typeName(scalarType: ScalarType<any>): string;

    identityPrimaryKeySuffix(settings: spi.IdentitySettings): string;

    writeTableDeletion(
        tableName: string, 
        writer: spi.CodeWriter
    ): void;
}

export type PaginationStrategy =
    "STANDARD_OFFSET_FETCH"
    | "CLASSIC_LIMIT_OFFSET"
    | PaginationTransformer;

export type PaginationTransformer = (
    composite: Composite, 
    options: FetchRangeOptions
) => Composite;

export interface UpsertStrategy {
    readonly mergeInto: boolean | {
        readonly insertFlagRender: InsertFlagRender | undefined;
        readonly semiRequired: boolean;
    };
    readonly insertConflict: boolean | {
        readonly sourceAliasRequired: boolean;
        readonly insertFlagRender: InsertFlagRender | undefined;
        readonly extraUpdateIdRender: InsertConflictExtraUpdateRender | undefined;
        readonly insertSourceConditionRequired: boolean;
        readonly duplicateKeyOnly: boolean;
        readonly excludedAlias: string;
    };
}

export type InsertFlagRender = 
    (ctx: NodeRenderContext) => void;

export type InsertConflictExtraUpdateRender = 
    (
        entity: spi.Entity, 
        strategy: spi.DatabaseStrategy, 
        ctx: NodeRenderContext
    ) => void;

export interface ReturningStrategy {
    readonly mode: "EXPLICIT" | "INSERT_ID" | "OUTPUT";
    readonly batchSupported: boolean;
    readonly insertedFlagSupported: boolean;
    readonly getter: DataGetter | undefined;
    readonly prefix: string | undefined;
    readonly deletedPrefix: string | undefined;
}

export interface UpdateStrategy {
    readonly multipleTableMode: "FROM" | "JOIN" | "NONE";
    readonly rootTableUnderFrom: boolean;
    readonly unqualifiedPrimaryTable: boolean;
    readonly returnable: boolean;
}

export interface DeleteStragtegy {
    readonly secondTableOperator: "USING" | "FROM" | "COMMA" | "NONE";
    readonly joinable: boolean;
    readonly unqualifiedPrimaryTable: boolean;
    readonly returnable: boolean;
    readonly aliasRequired: boolean;
}