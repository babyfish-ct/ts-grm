import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { usePostgresClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK } from "../../model/model";

describe.runIf(isExternalDbTestEnabled)("InsertPostgresTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = usePostgresClientWithData(sqlRecord);

    it("insertEntity", async() => {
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
                select
                    unnest($1::text[]) TYPE,
                    unnest($2::text[]) NAME,
                    unnest($3::integer[]) EDITION,
                    unnest($4::numeric(10, 2)[]) PRICE,
                    unnest($5::bigint[]) STORE_ID
                returning 
                    ID
            `,
            args: [
                ["PaperBook", "PaperBook"],
                ["Cockroach DB Guide", "TiDB Guide"],
                [1, 1],
                [67.9, 67.9],
                ["2", "2"]
            ],
            purpose: "insert"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [ 101, 102 ] 
        });
    });
});