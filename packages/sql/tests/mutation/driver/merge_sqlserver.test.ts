import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useSqlServerClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK, LEARNING_LINK } from "../../model/model";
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
                ) merged_source__(
                    TYPE,
                    NAME,
                    EDITION,
                    PRICE,
                    STORE_ID
                )
                on 
                        tb_1_.NAME = merged_source__.NAME
                    and
                        tb_1_.EDITION = merged_source__.EDITION
                when matched then
                    update set
                        PRICE = tb_1_.PRICE + merged_source__.PRICE
                when not matched then
                    insert(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    ) values(
                        merged_source__.TYPE,
                        merged_source__.NAME,
                        merged_source__.EDITION,
                        merged_source__.PRICE,
                        merged_source__.STORE_ID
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

    it("mergeEntityAndReturnAligned", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createMerge(BOOK)
                .using("__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "CockroachDB Guide", 1, 67.9, "2"],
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
                .returningAligned("id", INSERTED_FLAG)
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
                        STORE_ID bigint '$[4]',
                        source_row_index__ int '$[5]'
                    )
                ) merged_source__(
                    TYPE,
                    NAME,
                    EDITION,
                    PRICE,
                    STORE_ID,
                    source_row_index__
                )
                on 
                        tb_1_.NAME = merged_source__.NAME
                    and
                        tb_1_.EDITION = merged_source__.EDITION
                when matched then
                    update set
                        PRICE = tb_1_.PRICE + merged_source__.PRICE
                when not matched then
                    insert(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    ) values(
                        merged_source__.TYPE,
                        merged_source__.NAME,
                        merged_source__.EDITION,
                        merged_source__.PRICE,
                        merged_source__.STORE_ID
                    )
                output 
                    inserted.ID,
                    $action,
                    merged_source__.source_row_index__
                ;
            `,
            args: [
                '[["PaperBook","CockroachDB Guide",1,67.9,"2",0],["PaperBook","GraphQL in Action",3,67.9,"2",1]]'
            ],
            purpose: "merge"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [ [ 101, true ], [ 12, false ] ] 
        });
    });

    it("mergeEntityWithNullAlignedRow", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createMerge(BOOK)
                .using("__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "CockroachDB Guide", 1, 67.9, "2"],
                    ["PaperBook", "GraphQL in Action", 3, 57.9, "2"],
                    ["PaperBook", "YugabyteDB Guide", 3, 67.5, "2"]
                )
                .on(ctx =>
                    dsl.tuple(ctx.old.name, ctx.old.edition).eq(
                        dsl.tuple(ctx.new.name, ctx.new.edition)
                    )
                )
                .matched()
                .unmatched(ctx => ctx
                    .insert("__discriminator", ctx.new.__discriminator)
                    .insert("name", ctx.new.name)
                    .insert("edition", ctx.new.edition)
                    .insert("price", ctx.new.price)
                    .insert("storeId", ctx.new.storeId)
                )
                .returningAligned("id", INSERTED_FLAG)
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
                        STORE_ID bigint '$[4]',
                        source_row_index__ int '$[5]'
                    )
                ) merged_source__(
                    TYPE,
                    NAME,
                    EDITION,
                    PRICE,
                    STORE_ID,
                    source_row_index__
                )
                on 
                        tb_1_.NAME = merged_source__.NAME
                    and
                        tb_1_.EDITION = merged_source__.EDITION
                when not matched then
                    insert(
                        TYPE,
                        NAME,
                        EDITION,
                        PRICE,
                        STORE_ID
                    ) values(
                        merged_source__.TYPE,
                        merged_source__.NAME,
                        merged_source__.EDITION,
                        merged_source__.PRICE,
                        merged_source__.STORE_ID
                    )
                output 
                    inserted.ID,
                    $action,
                    merged_source__.source_row_index__
                ;
            `,
            args: [
                '[["PaperBook","CockroachDB Guide",1,67.9,"2",0],["PaperBook","GraphQL in Action",3,57.9,"2",1],["PaperBook","YugabyteDB Guide",3,67.5,"2",2]]'
            ],
            purpose: "merge"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [ 
                [ 101, true ], 
                null, 
                [ 102, true ] 
            ] 
        });
    });

    it("mergeAssociation", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createMerge(dsl.associationModel(BOOK, "authors"))
                .using(
                    dsl.baseQuery(LEARNING_LINK, (q, link) => {
                        return q.select({
                            a: link.studentId,
                            b: link.courseId
                        });
                    })
                )
                .on(ctx => 
                    dsl.tuple(ctx.old.sourceId, ctx.old.targetId).eq(
                        dsl.tuple(ctx.new.a, ctx.new.b)
                    )
                )
                .matched()
                .unmatched(ctx => ctx
                    .insert("sourceId", ctx.new.a)
                    .insert("targetId", ctx.new.b)
                )
                .execute();
        });
        sqlRecord.assert({
            sql: `
                merge into book_author_mapping tb_1_
                using(
                    select 
                        tb_3_.THE_STUDENT_ID c1,
                        tb_3_.THE_COURSE_ID c2
                    from LEARNING_LINK tb_3_
                ) tb_2_
                on 
                        tb_1_.book_id = tb_2_.c1
                    and
                        tb_1_.author_id = tb_2_.c2
                when not matched then
                    insert(
                        book_id,
                        author_id
                    ) values(
                        tb_2_.c1,
                        tb_2_.c2
                    )
                ;
            `,
            args: [],
            purpose: "merge"
        });
        expect(result).toEqual({
            affectedRowCount: 5
        });
    });
});