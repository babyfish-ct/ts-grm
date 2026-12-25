import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { usePostgresClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK, LEARNING_LINK } from "../../model/model";
import { dsl } from "@ts-grm/core";
import { newSqlClient } from "@/index";

describe.runIf(isExternalDbTestEnabled)("InsertPostgresTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = usePostgresClientWithData(sqlRecord);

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
                values
                    ($1, $2, $3, $4, $5)
                returning 
                    ID
            `,
            args: ['PaperBook', 'Cockroach DB Guide', 1, 67.9, '2'],
            purpose: "insert"
        });
        expect(result).toEqual({ 
            affectedRowCount: 1, 
            rows: [ 101 ] 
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

    it("insertEntityForIssue18", async() => {
        const sc = newSqlClient(sqlClient, { sqlLogger: { pretty: false }});
        const result = await sc.execute(async () => {
            setRollbackOnly(sc);
            return await sc
                .createInsert(BOOK, "__discriminator", "name", "edition", "price", "storeId")
                .rows(
                    ["PaperBook", "Cockroach DB Guide", 1, 67.9, "2"],
                    ["PaperBook", "TiDB Guide", 1, 67.9, "2"]
                )
                .returning ("id")
                .execute();
        });
        sqlRecord.assert({
            sql: `insert into BOOK(TYPE, NAME, EDITION, PRICE, STORE_ID) select unnest($1::text[]) TYPE, unnest($2::text[]) NAME, unnest($3::integer[]) EDITION, unnest($4::numeric(10, 2)[]) PRICE, unnest($5::bigint[]) STORE_ID returning ID`,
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

    it("insertAssocaitonByDerivedModel", async () => {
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
                insert into book_author_mapping(
                    book_id,
                    author_id
                )
                select 
                    tb_1_.THE_STUDENT_ID,
                    tb_1_.THE_COURSE_ID
                from LEARNING_LINK tb_1_
                on conflict(
                    book_id,
                    author_id
                ) do update set /* fake update */ book_id = excluded.book_id
                returning 
                    book_id,
                    author_id
            `,
            args: [],
            purpose: "insert"
        });
        expect(result).toEqual({
            affectedRowCount: 8,
            rows: [
                [ 1, 2 ], [ 1, 3 ],
                [ 2, 4 ], [ 2, 1 ],
                [ 3, 2 ], [ 3, 3 ],
                [ 4, 4 ], [ 4, 1 ]
            ]
        });
    });

    it("insertAssocaitonByCteModel", async () => {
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
                    inserted_source__(c1, c2) as (
                        select 
                            tb_1_.THE_STUDENT_ID,
                            tb_1_.THE_COURSE_ID
                        from LEARNING_LINK tb_1_
                    )
                insert into book_author_mapping(
                    book_id,
                    author_id
                )
                select * from inserted_source__
                on conflict(
                    book_id,
                    author_id
                ) do update set /* fake update */ book_id = excluded.book_id
                returning 
                    book_id,
                    author_id
            `,
            args: [],
            purpose: "insert"
        });
        expect(result).toEqual({
            affectedRowCount: 8,
            rows: [
                [ 1, 2 ], [ 1, 3 ],
                [ 2, 4 ], [ 2, 1 ],
                [ 3, 2 ], [ 3, 3 ],
                [ 4, 4 ], [ 4, 1 ]
            ]
        });
    });
});