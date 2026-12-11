import { describe, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useSqlServerClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { dsl } from "@ts-grm/core";
import { AUTHOR, BOOK } from "../../model/model";

describe.runIf(isExternalDbTestEnabled)("DeleteSqlServerTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useSqlServerClientWithData(sqlRecord);

    it("deleteBySelf", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createDelete(dsl.associationModel(BOOK, "authors"), association => {
                    return association.targetId.eq(2)
                })
                .returning("sourceId", "targetId")
                .execute();
        });
        sqlRecord.log();
        console.log(result);
    });

    it("deleteByParent", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createDelete(dsl.associationModel(BOOK, "authors"), AUTHOR, (association, author) => {
                    return dsl.and(
                        association.targetId.eq(author.id),
                        author.name().firstName.eq("Alex")
                    )
                })
                .returning("sourceId", "targetId")
                .execute();
        });
        sqlRecord.log();
        console.log(result);
    });
});