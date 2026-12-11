import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useSqlServerClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK } from "../../model/model";
import { dsl, INSERTED_FLAG } from "@ts-grm/core";

describe.runIf(isExternalDbTestEnabled)("MergeSqlServerTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useSqlServerClientWithData(sqlRecord);
    
    it("mergeEntity", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createMerge(BOOK)
                .using("__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "Cockroach DB Guide", 1, 67.9, "2"],
                    ["PaperBook", "GraphQL in Action", 3, 67.9, "2"]
                )
                .on(ctx =>
                    dsl.tuple(ctx.old.name, ctx.old.edition).eq(
                        dsl.tuple(ctx.new.name, ctx.new.edition)
                    )
                )
                .matched(ctx => ctx
                    .update("price", ctx.old.price.plus(ctx.new.price))
                )
                .unmatched(ctx => ctx
                    .insert("__discriminator", ctx.new.__discriminator)
                    .insert("name", ctx.new.name)
                    .insert("edition", ctx.new.edition)
                    .insert("price", ctx.new.price)
                    .insert("storeId", ctx.new.storeId)
                )
                .returning("id", INSERTED_FLAG)
                .execute();
        });
        sqlRecord.assert({
            sql: `
                merge into BOOK tb_1_
                using(
                    select * from openjson(@p1)
                    with(
                        TYPE nvarchar(17) '$[0]',
                        NAME nvarchar(50) '$[1]',
                        EDITION int '$[2]',
                        PRICE decimal(10, 2) '$[3]',
                        STORE_ID bigint '$[4]'
                    )
                ) __merged_source(
                    TYPE,
                    NAME,
                    EDITION,
                    PRICE,
                    STORE_ID
                )
                on 
                        tb_1_.NAME = __merged_source.NAME
                    and
                        tb_1_.EDITION = __merged_source.EDITION
                when matched then
                    update set
                        PRICE = tb_1_.PRICE + __merged_source.PRICE
                when not matched then
                    insert(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    ) values(
                        __merged_source.TYPE,
                        __merged_source.NAME,
                        __merged_source.EDITION,
                        __merged_source.PRICE,
                        __merged_source.STORE_ID
                    )
                output 
                    inserted.ID,
                    $action
                ;
            `,
            args: ['[["PaperBook","Cockroach DB Guide",1,67.9,"2"],["PaperBook","GraphQL in Action",3,67.9,"2"]]'],
            purpose: "merge"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [
                [ 100, true ], 
                [ 12, false ] 
            ] 
        });
    });
});