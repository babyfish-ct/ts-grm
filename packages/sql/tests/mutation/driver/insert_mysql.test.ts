import { describe, it } from "vitest";
import { newSqlRecord } from "../../utils";
import { useMySqlClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK } from "../../model/model";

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
        sqlRecord.log();
        console.log(result);
    });
});