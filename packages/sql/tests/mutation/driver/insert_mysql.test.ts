import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useMySqlClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK } from "../../model/model";

describe.runIf(isExternalDbTestEnabled)("InsertMySqlTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useMySqlClientWithData(sqlRecord);

    it("insertEntity", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "Cockroach DB Guide", 1, 67.9, "2"],
                    ["PaperBook", "TiDB Guide", 1, 67.9, "2"]
                )
                .execute();
        });
        sqlRecord.assert({
            sql: `
                insert into BOOK(
                    TYPE,
                    NAME,
                    EDITION,
                    PRICE,
                    STORE_ID
                )
                values
                    (?, ?, ?, ?, ?),
                    (?, ?, ?, ?, ?)
            `,
            args: [
                'PaperBook', 'Cockroach DB Guide', 1, 67.9, '2',
                'PaperBook', 'TiDB Guide', 1, 67.9, '2'
            ],
            purpose: "insert"                                                                                          
        });
        expect(result).toEqual({ affectedRowCount: 2 });
    });

    it("insertEntityAndReturn", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "Cockroach DB Guide", 1, 67.9, "2"],
                    ["PaperBook", "TiDB Guide", 1, 67.9, "2"]
                )
                .returning("id")
                .execute();
        });
        sqlRecord.assert(
            {
                sql: `
                    insert into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?)
                `,
                args: [
                    'PaperBook', 'Cockroach DB Guide', 1, 67.9, '2'
                ],
                purpose: "insert"                                                                                       
            },
            {
                sql: `
                    insert into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?)
                `,
                args: [
                    'PaperBook', 'TiDB Guide', 1, 67.9, '2'
                ],
                purpose: "insert"                                                                                       
            }
        );
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [101, 102]
        });
    });

    it("insertEntityOnConflictDoUpdate", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "GraphQL in Action", 3, 69.9, "2"],
                    ["PaperBook", "Cockroach DB", 4, 69.9, "2"]
                )
                .onConflict("name", "edition")
                .doUpdate(ctx => ctx
                    .update("price",ctx.old.price.plus(ctx.new.price))
                    .update("storeId", ctx.new.storeId)
                )
                .execute();
        });
        sqlRecord.assert({
            sql: `
                insert into BOOK(
                    TYPE,
                    NAME,
                    EDITION,
                    PRICE,
                    STORE_ID
                )
                values
                    (?, ?, ?, ?, ?),
                    (?, ?, ?, ?, ?)
                on duplicate key update 
                    PRICE = BOOK.PRICE + values(PRICE),
                    STORE_ID = values(STORE_ID)
            `,
            args: [
                'PaperBook', 'GraphQL in Action', 3, 69.9, '2',
                'PaperBook', 'Cockroach DB', 4, 69.9, '2'
            ],
            purpose: "insert"
        });
        expect(result).toEqual({ affectedRowCount: 3 });
    });

    it("insertEntityOnConflictDoUpdateWithReturning", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "GraphQL in Action", 3, 69.9, "2"],
                    ["PaperBook", "Cockroach DB", 4, 69.9, "2"]
                )
                .onConflict("name", "edition")
                .doUpdate(ctx => ctx
                    .update("price",ctx.old.price.plus(ctx.new.price))
                    .update("storeId", ctx.new.storeId)
                )
                .returning("id")
                .execute();
        });
        sqlRecord.assert(
            {
                sql: `
                    insert into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?)
                    on duplicate key update 
                        ID = last_insert_id(ID),
                        PRICE = BOOK.PRICE + values(PRICE),
                        STORE_ID = values(STORE_ID)
                `,
                args: ['PaperBook', 'GraphQL in Action', 3, 69.9, '2'],
                purpose: "insert"
            },
            {
                sql: `
                    insert into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?)
                    on duplicate key update 
                        ID = last_insert_id(ID),
                        PRICE = BOOK.PRICE + values(PRICE),
                        STORE_ID = values(STORE_ID)
                `,
                args: ['PaperBook', 'Cockroach DB', 4, 69.9, '2'],
                purpose: "insert"
            }
        );
        expect(result).toEqual({ 
            affectedRowCount: 3, 
            rows: [12, 102]
        });
    });

    it("insertEntityOnConflictDoFakeUpdate", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "GraphQL in Action", 3, 69.9, "2"],
                    ["PaperBook", "Cockroach DB", 4, 69.9, "2"]
                )
                .onConflict("name", "edition")
                .doFakeUpdate()
                .execute();
        });
        sqlRecord.assert({
            sql: `
                insert into BOOK(
                    TYPE,
                    NAME,
                    EDITION,
                    PRICE,
                    STORE_ID
                )
                values
                    (?, ?, ?, ?, ?),
                    (?, ?, ?, ?, ?)
                on duplicate key update  /* fake update */ ID = last_insert_id(ID)
            `,
            args: [
                'PaperBook', 'GraphQL in Action', 3, 69.9, '2',
                'PaperBook', 'Cockroach DB', 4, 69.9, '2'
            ],
            purpose: "insert"
        });
        expect(result).toEqual({ affectedRowCount: 2 });
    });

    it("insertEntityOnConflictDoFakeUpdateWithReturning", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "GraphQL in Action", 3, 69.9, "2"],
                    ["PaperBook", "Cockroach DB", 4, 69.9, "2"]
                )
                .onConflict("name", "edition")
                .doFakeUpdate()
                .returning("id")
                .execute();
        });
        sqlRecord.assert(
            {
                sql: `
                    insert into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?)
                    on duplicate key update  /* fake update */ ID = last_insert_id(ID)
                `,
                args: ['PaperBook', 'GraphQL in Action', 3, 69.9, '2'],
                purpose: "insert"
            },
            {
                sql: `
                    insert into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?)
                    on duplicate key update  /* fake update */ ID = last_insert_id(ID)
                `,
                args: ['PaperBook', 'Cockroach DB', 4, 69.9, '2'],
                purpose: "insert"
            }
        );
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [ 12, 102 ] 
        });
    });

    it("insertEntityOnConflictDoNothing", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "GraphQL in Action", 3, 69.9, "2"],
                    ["PaperBook", "Cockroach DB", 4, 69.9, "2"]
                )
                .onConflict("name", "edition")
                .doNothing()
                .execute();
        });
        sqlRecord.assert(
            {
                sql: `
                    insert ignore into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?),
                        (?, ?, ?, ?, ?)
                `,
                args: [
                    'PaperBook', 'GraphQL in Action', 3, 69.9, '2',
                    'PaperBook', 'Cockroach DB', 4, 69.9, '2'
                ],
                purpose: "insert"
            }
        );
        expect(result).toEqual({ affectedRowCount: 1 });
    });

    it("insertEntityOnConflictDoNothingWithReturning", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "GraphQL in Action", 3, 69.9, "2"],
                    ["PaperBook", "Cockroach DB", 4, 69.9, "2"]
                )
                .onConflict("name", "edition")
                .doNothing()
                .returning("id")
                .execute();
        });
        sqlRecord.assert(
            {
                sql: `
                    insert ignore into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?)
                `,
                args: ['PaperBook', 'GraphQL in Action', 3, 69.9, '2'],
                purpose: "insert"
            },
            {
                sql: `
                    insert ignore into BOOK(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    )
                    values
                        (?, ?, ?, ?, ?)
                `,
                args: ['PaperBook', 'Cockroach DB', 4, 69.9, '2'],
                purpose: "insert"
            }
        );
        expect(result).toEqual({ 
            affectedRowCount: 1, 
            rows: [ 102 ] 
        });
    });
});