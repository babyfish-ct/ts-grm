import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { usePostgresClientWithData } from "../../data_utils";
import { BOOK, LEARNING_LINK } from "../../model/model";
import { dsl, INSERTED_FLAG } from "@ts-grm/core";
import { setRollbackOnly } from "../utils";

describe.runIf(isExternalDbTestEnabled)("MergePostgresTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = usePostgresClientWithData(sqlRecord);

    it("mergeEmtptyData", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createMerge(BOOK)
                .using("__discriminator", "name", "edition", "price", "storeId")
                .rows()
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
        sqlRecord.assert();
        expect(result).toEqual({ 
            affectedRowCount: 0, 
            rows: [] 
        });
    });

    it("mergeEntity", async () => {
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
                .returning("id", INSERTED_FLAG)
                .execute();
        });
        sqlRecord.assert({
            sql: `
                merge into BOOK tb_1_
                using(
                    select 
                        unnest($1::text[]) TYPE,
                        unnest($2::text[]) NAME,
                        unnest($3::integer[]) EDITION,
                        unnest($4::numeric(10, 2)[]) PRICE,
                        unnest($5::bigint[]) STORE_ID
                ) merged_source__
                on 
                    (tb_1_.NAME, tb_1_.EDITION) = (merged_source__.NAME, merged_source__.EDITION)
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
                returning 
                    ID,
                    merge_action() = 'INSERT'
            `,
            args: [
                [ 'PaperBook', 'PaperBook' ],
                [ 'CockroachDB Guide', 'GraphQL in Action' ],
                [ 1, 3 ],
                [ 67.9, 67.9 ],
                [ '2', '2' ]
            ],
            purpose: "merge"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [
                [ 101, true ], 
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
                    select 
                        unnest($1::text[]) TYPE,
                        unnest($2::text[]) NAME,
                        unnest($3::integer[]) EDITION,
                        unnest($4::numeric(10, 2)[]) PRICE,
                        unnest($5::bigint[]) STORE_ID,
                        generate_series(0, 1) source_row_index__
                ) merged_source__
                on 
                    (tb_1_.NAME, tb_1_.EDITION) = (merged_source__.NAME, merged_source__.EDITION)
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
                returning 
                    ID,
                    merge_action() = 'INSERT',
                    merged_source__.source_row_index__
            `,
            args: [
                [ 'PaperBook', 'PaperBook' ],
                [ 'CockroachDB Guide', 'GraphQL in Action' ],
                [ 1, 3 ],
                [ 67.9, 67.9 ],
                [ '2', '2' ]
            ],
            purpose: "merge"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [
                [ 101, true ], 
                [ 12, false ] 
            ] 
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
                    select 
                        unnest($1::text[]) TYPE,
                        unnest($2::text[]) NAME,
                        unnest($3::integer[]) EDITION,
                        unnest($4::numeric(10, 2)[]) PRICE,
                        unnest($5::bigint[]) STORE_ID,
                        generate_series(0, 2) source_row_index__
                ) merged_source__
                on 
                    (tb_1_.NAME, tb_1_.EDITION) = (merged_source__.NAME, merged_source__.EDITION)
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
                returning 
                    ID,
                    merge_action() = 'INSERT',
                    merged_source__.source_row_index__
            `,
            args: [
                [ 'PaperBook', 'PaperBook', 'PaperBook' ],
                [ 'CockroachDB Guide', 'GraphQL in Action', 'YugabyteDB Guide' ],
                [ 1, 3, 3 ],
                [ 67.9, 57.9, 67.5 ],
                [ '2', '2', '2' ]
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

    it("mergeAssociation", async () => {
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
                    (tb_1_.book_id, tb_1_.author_id) = (tb_2_.c1, tb_2_.c2)
                when not matched then
                    insert(
                        book_id,
                        author_id
                    ) values(
                        tb_2_.c1,
                        tb_2_.c2
                    )
            `,
            args: [],
            purpose: "merge"
        });
        expect(result).toEqual({ affectedRowCount: 5 });
    });
});