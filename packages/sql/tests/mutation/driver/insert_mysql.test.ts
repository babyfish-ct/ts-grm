import { describe, expect, it } from "vitest";
import { newSqlRecord } from "../../utils";
import { useMySqlClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK } from "../../model/model";
import { INSERTED_FLAG } from "@ts-grm/core";

describe("InsertMySqlTest", () => {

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
                    PRICE = PRICE + values(PRICE),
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
                .returning("id", INSERTED_FLAG)
                .execute();
        });
        sqlRecord.log();
        expect(result).toEqual({ 
            affectedRowCount: 3, 
            rows: [ 
                [ 12, false ], 
                [ 102, true ] 
            ]
        });
    });
});