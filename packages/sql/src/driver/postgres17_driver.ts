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

import { Pool } from "pg";
import { PostgresDriver } from "./postgres_driver";
import { UpsertStrategy } from "./deriver";

export class Postgres17Driver extends PostgresDriver {

    constructor(pool: Pool) {
        super(pool);
    }

    get upsertStrategy(): UpsertStrategy {
        return {
            mergeInto: {
                insertFlagRender: ctx => ctx.text("merge_action() = 'INSERT'"),
                semiRequired: false
            },
            insertConflict: {
                sourceAliasRequired: true,
                insertFlagRender: ctx => ctx.text("xmax = 0"),
                extraUpdateIdRender: undefined,
                insertSourceConditionRequired: false,
                duplicateKeyOnly: false,
                excludedAlias: "excluded"
            },
        };
    }
}