import { describe, it, expect } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useSqlServerClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK, LEARNING_LINK } from "../../model/model";
import { dsl, INSERTED_FLAG } from "@ts-grm/core";

describe.runIf(isExternalDbTestEnabled)("InsertSqlServerTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useSqlServerClientWithData(sqlRecord);

    it("insertOnlyOneEntity", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .row("PaperBook", "Cockroach DB Guide", 1, 67.9, "2")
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
                values
                    (@p1, @p2, @p3, @p4, @p5)
            `,
            args: ['PaperBook', 'Cockroach DB Guide', 1, 67.9, '2'],
            purpose: "insert"
        });
        expect(result).toEqual({ 
            affectedRowCount: 1, 
            rows: [ 100 ] 
        });
    });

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

    it("insertEntityOnConflictDoUpdate", async () => {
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
                        PRICE = tb_1_.PRICE + merged_source__.PRICE,
                        STORE_ID = merged_source__.STORE_ID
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
            args: ['[["PaperBook","GraphQL in Action",3,69.9,"2"],["PaperBook","Cockroach DB",4,69.9,"2"]]'],
            purpose: "insert"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [ [ 101, true ], [ 12, false ] ] 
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
                    update set /* fake update */ 
                        EDITION = merged_source__.EDITION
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
            args: ['[["PaperBook","GraphQL in Action",3,69.9,"2"],["PaperBook","Cockroach DB",4,69.9,"2"]]'],
            purpose: "insert"
        });
        expect(result).toEqual({ 
            affectedRowCount: 2, 
            rows: [ [ 101, true ], [ 12, false ] ] 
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
            args: ['[["PaperBook","GraphQL in Action",3,69.9,"2"],["PaperBook","Cockroach DB",4,69.9,"2"]]'],
            purpose: "insert"
        });
        expect(result).toEqual({ 
            affectedRowCount: 1, 
            rows: [ [ 101, true ] ] 
        });
    });

    it("insertAssociationByDerivedModel", async () => {
        const result = await sqlClient.execute(async() => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(dsl.associationModel(BOOK, "authors"), "sourceId", "targetId")
                .using(ctx => 
                    ctx.source(LEARNING_LINK, (q, link) => {
                        return q.select({
                            sourceId: link.studentId,
                            targetId: link.courseId
                        })
                    })
                )
                .onConflictAll()
                .doFakeUpdate()
                .returning("sourceId", "targetId")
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
                when matched then
                    update set /* fake update */ 
                        book_id = tb_2_.c1
                when not matched then
                    insert(
                        book_id,
                        author_id
                    ) values(
                        tb_2_.c1,
                        tb_2_.c2
                    )
                output 
                    inserted.book_id,
                    inserted.author_id
                ;
            `,
            args: [],
            purpose: "insert"
        });
        expect(result).toEqual({
            affectedRowCount: 8,
            rows: [
                [ 1, 2 ], [ 1, 3 ],
                [ 2, 1 ], [ 2, 4 ],
                [ 3, 2 ], [ 3, 3 ],
                [ 4, 1 ], [ 4, 4 ]
            ]
        });
    });

    it("insertAssociationByCteModel", async () => {
        const result = await sqlClient.execute(async() => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createInsert(dsl.associationModel(BOOK, "authors"), "sourceId", "targetId")
                .using("CTE", ctx => 
                    ctx.source(LEARNING_LINK, (q, link) => {
                        return q.select({
                            sourceId: link.studentId,
                            targetId: link.courseId
                        })
                    })
                )
                .onConflictAll()
                .doFakeUpdate()
                .returning("sourceId", "targetId")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                with 
                    tb_2_(c1, c2) as (
                        select 
                            tb_3_.THE_STUDENT_ID,
                            tb_3_.THE_COURSE_ID
                        from LEARNING_LINK tb_3_
                    )
                merge into book_author_mapping tb_1_
                using tb_2_
                on 
                        tb_1_.book_id = tb_2_.c1
                    and
                        tb_1_.author_id = tb_2_.c2
                when matched then
                    update set /* fake update */ 
                        book_id = tb_2_.c1
                when not matched then
                    insert(
                        book_id,
                        author_id
                    ) values(
                        tb_2_.c1,
                        tb_2_.c2
                    )
                output 
                    inserted.book_id,
                    inserted.author_id
                ;
            `,
            args: [],
            purpose: "insert"
        });
        expect(result).toEqual({
            affectedRowCount: 8,
            rows: [
                [ 1, 2 ], [ 1, 3 ],
                [ 2, 1 ], [ 2, 4 ],
                [ 3, 2 ], [ 3, 3 ],
                [ 4, 1 ], [ 4, 4 ]
            ]
        });
    });
});