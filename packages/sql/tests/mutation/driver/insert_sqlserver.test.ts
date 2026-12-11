import { describe, it, expect } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useSqlServerClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK } from "../../model/model";

describe.runIf(isExternalDbTestEnabled)("InsertSqlServerTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useSqlServerClientWithData(sqlRecord);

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
                select * from openjson(@p1)
                with(
                    TYPE nvarchar(17) '$[0]',
                    NAME nvarchar(50) '$[1]',
                    EDITION int '$[2]',
                    PRICE decimal(10, 2) '$[3]',
                    STORE_ID bigint '$[4]'
                )
            `,
            args: ['[["PaperBook","Cockroach DB Guide",1,67.9,"2"],["PaperBook","TiDB Guide",1,67.9,"2"]]'],
            purpose: "insert"
        });
        expect(result).toEqual({ affectedRowCount: 2 });
    });

    it("insertEntityWithReturning", async() => {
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
        sqlRecord.assert({
            sql: `
                insert into BOOK(
                    TYPE,
                    NAME,
                    EDITION,
                    PRICE,
                    STORE_ID
                )
                output 
                    inserted.ID
                select * from openjson(@p1)
                with(
                    TYPE nvarchar(17) '$[0]',
                    NAME nvarchar(50) '$[1]',
                    EDITION int '$[2]',
                    PRICE decimal(10, 2) '$[3]',
                    STORE_ID bigint '$[4]'
                )
            `,
            args: ['[["PaperBook","Cockroach DB Guide",1,67.9,"2"],["PaperBook","TiDB Guide",1,67.9,"2"]]'],
            purpose: "insert"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2,
            rows: [101, 102]
        });
    });
});