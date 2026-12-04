import { err, SqlClient } from "@ts-grm/core";
import { SqlRecord, useMySqlClient, useOracle12Client, useOracleClient, usePostgresClient, useSqliteClient, useSqlServer2012Client, useSqlServerClient } from "./utils";
import { beforeAll, beforeEach } from "vitest";
import { INITIAL_SQL } from "./data";
import { SqlClientImplementor } from "@/sql_client";
import { TableDef } from "@/impl/schema_def";

export function useSqliteClientWithData(sqlRecord: SqlRecord): SqlClient {
    const sqlClient = useSqliteClient(true, sqlRecord);
    initializeDatabase(sqlClient, {
        resetter: (tableName, startWith) => 
            `update sqlite_sequence set seq = ${
                startWith
            } - 1 where name = '${
                tableName
            }'`
    });
    return sqlClient;
}

export function usePostgresClientWithData(sqlRecord: SqlRecord): SqlClient {
    const sqlClient = usePostgresClient(sqlRecord) as SqlClientImplementor;
    initializeDatabase(sqlClient, {
        resetter: (tableName, startWith) =>
            `alter table ${tableName} alter column id restart with ${startWith}`
    });
    return sqlClient;
}

export function useMySqlClientWithData(sqlRecord: SqlRecord): SqlClient {
    const sqlClient = useMySqlClient(sqlRecord) as SqlClientImplementor;
    initializeDatabase(sqlClient, {
        resetter: (tableName, startWith) =>
            `alter table ${tableName} auto_increment = ${startWith}`,
        replacements: [
            { oldRegExp: /"([^"]+)"/g, newText: "`$1`"}
        ]
    });
    return sqlClient;
}

export function useOracleClientWithData(
    sqlRecord: SqlRecord
): SqlClient {
    const sqlClient = useOracleClient(sqlRecord) as SqlClientImplementor;
    initializeDatabase(sqlClient, {
        replacements: [
            { 
                oldRegExp: /'(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?)'/g, 
                newText: "TIMESTAMP '$1'"
            }
        ]
    });
    return sqlClient;
}

export function useOracle12ClientWithData(
    sqlRecord: SqlRecord
): SqlClient {
    const sqlClient = useOracle12Client(sqlRecord) as SqlClientImplementor;
    initializeDatabase(sqlClient, {
        replacements: [
            { 
                oldRegExp: /'(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?)'/g, 
                newText: "TIMESTAMP '$1'"
            }
        ]
    });
    return sqlClient;
}

export function useSqlServerClientWithData(
    sqlRecord: SqlRecord
): SqlClient {
    const sqlClient = useSqlServerClient(sqlRecord) as SqlClientImplementor;
    initializeDatabase(sqlClient, { 
        resetter: (tableName, startWith) =>
            `dbcc checkident ('dbo.${tableName}', reseed, ${startWith - 1})`,
        replacements: [{
            oldRegExp: /true/g, newText: "1"}, 
            { oldRegExp: /false/g, newText: "0"}
        ],
        beforeInsert: (tableName) => `set identity_insert ${tableName} on`,
        afterInsert: (tableName) => `set identity_insert ${tableName} off`
    });
    return sqlClient;
}

export function useSqlServer2012ClientWithData(
    sqlRecord: SqlRecord
): SqlClient {
    const sqlClient = useSqlServer2012Client(sqlRecord) as SqlClientImplementor;
    initializeDatabase(sqlClient, { 
        resetter: (tableName, startWith) =>
            `dbcc checkident ('dbo.${tableName}', reseed, ${startWith - 1})`,
        replacements: [{
            oldRegExp: /true/g, newText: "1"}, 
            { oldRegExp: /false/g, newText: "0"}
        ],
        beforeInsert: (tableName) => `set identity_insert ${tableName} on`,
        afterInsert: (tableName) => `set identity_insert ${tableName} off`
    });
    return sqlClient;
}

async function initializeDatabase(
    sqlClient: SqlClientImplementor,
    options?: {
        readonly resetter?: AutoIncrementResetter;
        readonly replacements?: ReadonlyArray<Replacement>;
        readonly beforeInsert?: InsertInterceptor;
        readonly afterInsert?: InsertInterceptor;
    }
): Promise<void> {
    beforeAll(async () => {
        const schema = await sqlClient.createSchema();
        await schema.execute();
        await sqlClient.execute(async () => {
            for (const part of INITIAL_SQL.split(";")) {
                const sql = replace(part.trim(), options?.replacements ?? []);
                if (sql === "") {
                    continue;
                }
                const bi = options?.beforeInsert;
                const ai = options?.afterInsert;
                const tableName = bi != null || ai != null 
                    ? tableNameOf(sql)
                    : undefined;
                const tableDefs: ReadonlyArray<TableDef> = (schema as any).tableDefs;
                const def = tableDefs.find(def => def.name === tableName);
                const identity = def?.entity?.idGeneratorSettings?.kind === "IDENTITY";
                try {
                    if (bi != null && identity) {
                        await sqlClient.executor.execute(bi(tableName!));
                    }
                    try {
                        await sqlClient.executor.execute(sql);
                    } finally {
                        if (ai != null && identity) {
                            await sqlClient.executor.execute(ai(tableName!));
                        }
                    }
                } catch (ex) {
                    console.error("Failed to execute: ", sql, ex);
                    throw ex;
                }
            }
        });
    });
    const resetter = options?.resetter;
    if (resetter != null) {
        beforeEach(async() => {
            const entities = await sqlClient.options.entityManager!.entities();
            for (const entity of entities) {
                const settings = entity.idGeneratorSettings;
                if (settings?.kind === "IDENTITY") {
                    const sql = resetter(
                        entity.toTableName(sqlClient.strategy), 
                        settings.startWith
                    );
                    await sqlClient.execute(async() => {
                        await sqlClient.executor.execute(sql);
                    });
                }
            }
        });
    }
}

function replace(
    text: string,
    replacements: ReadonlyArray<Replacement>
): string {
    for (const replacement of replacements) {
        text = text.replace(replacement.oldRegExp, replacement.newText);
    }
    return text;
}

interface Replacement {
    readonly oldRegExp: RegExp;
    readonly newText: string;
}

export type AutoIncrementResetter = (tableName: string, startWith: number) => string;

export type InsertInterceptor = (tableName: string) => string;

function tableNameOf(sql: string): string {
    const insertIntoIndex = sql.indexOf(INSERT_INTO);
    if (insertIntoIndex === -1) {
        throw new err.ArgumentError(`Cannot find "${INSERT_INTO}" in "${sql}"`);
    }
    const tableEndIndex = sql.indexOf("(", insertIntoIndex + INSERT_INTO.length);
    if (tableEndIndex === -1) {
        throw new err.ArgumentError(`Cannot find "(" in "${sql}"`);
    }
    return sql.substring(insertIntoIndex + INSERT_INTO.length, tableEndIndex).trim();
};

const INSERT_INTO = "insert into ";