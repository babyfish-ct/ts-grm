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
                .returning("id", INSERTED_FLAG)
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
            rows: [
                { '0': 101, '1': true, insertId: 101, inserted: true },
                { '0': 102, '1': true, insertId: 102, inserted: true }
            ]
        });
    });
});