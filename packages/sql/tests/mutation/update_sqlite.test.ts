import { describe, expect, it } from "vitest";
import { newSqlRecord } from "../utils";
import { useSqliteClientWithData } from "../data_utils";
import { setRollbackOnly } from "./utils";
import { BOOK, BOOK_STORE, COURSE } from "../model/model";
import { __AllModelMembers, __MakeExpression, dsl, err, Expression } from "@ts-grm/core";
import { newSqlClient, spi } from "@/index";

describe("UpdateSqliteTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useSqliteClientWithData(sqlRecord);

    it("updateBySelf", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createUpdate(BOOK, (u, book) => {
                    u.set("price", book.price.plus(10));
                    u.where(
                        dsl.tuple(book.name, book.edition).in(
                            ["GraphQL in Action", 2],
                            ["GraphQL in Action", 3]
                        )
                    );
                })
                .returning("id", "__discriminator")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK 
                set 
                    PRICE = BOOK.PRICE + ?
                where 
                    (BOOK.NAME, BOOK.EDITION) in(
                        (?, ?),
                        (?, ?)
                    )
                returning 
                    ID,
                    TYPE
            `,
            args: [10, 'GraphQL in Action', 2, 'GraphQL in Action', 3],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [
                [11, "PdfElectronicBook"],
                [12, "PdfElectronicBook"]
            ]
        });
    });

    it("updateBySelfForIssue19", async() => {
        const sc = newSqlClient(sqlClient, { sqlLogger: { pretty: false }});
        const result = await sc.execute(async () => {
            setRollbackOnly(sc);
            return await sc
                .createUpdate(BOOK, (u, book) => {
                    u.set("price", book.price.plus(10));
                    u.where(
                        dsl.tuple(book.name, book.edition).in(
                            ["GraphQL in Action", 2],
                            ["GraphQL in Action", 3]
                        )
                    );
                })
                .returning("id", "__discriminator")
                .execute();
        });
        sqlRecord.assert({
            sql: `update BOOK  set PRICE = BOOK.PRICE + ? where (BOOK.NAME, BOOK.EDITION) in((?, ?), (?, ?)) returning ID, TYPE`,
            args: [10, 'GraphQL in Action', 2, 'GraphQL in Action', 3],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [
                [11, "PdfElectronicBook"],
                [12, "PdfElectronicBook"]
            ]
        });
    });

    it("updateBySelfForIssue20", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createUpdate(BOOK, (u, book) => {
                    u.set("storeId", "1");
                    u.set("price", book.price.plus(10));
                    u.where(
                        dsl.tuple(book.name, book.edition).in(
                            ["GraphQL in Action", 2],
                            ["GraphQL in Action", 3]
                        )
                    );
                })
                .returning("id", "__discriminator")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK 
                set 
                    STORE_ID = ?,
                    PRICE = BOOK.PRICE + ?
                where 
                    (BOOK.NAME, BOOK.EDITION) in(
                        (?, ?),
                        (?, ?)
                    )
                returning 
                    ID,
                    TYPE
            `,
            args: ["1", 10, 'GraphQL in Action', 2, 'GraphQL in Action', 3],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [
                [11, "PdfElectronicBook"],
                [12, "PdfElectronicBook"]
            ]
        });
    });

    it("updateBySelfForIssue21", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createUpdate(BOOK, (u, book) => {
                    u.set("storeId", undefined);
                    u.where(
                        dsl.tuple(book.name, book.edition).in(
                            ["GraphQL in Action", 2],
                            ["GraphQL in Action", 3]
                        )
                    );
                })
                .returning("id", "__discriminator")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK 
                set 
                    STORE_ID = null
                where 
                    (BOOK.NAME, BOOK.EDITION) in(
                        (?, ?),
                        (?, ?)
                    )
                returning 
                    ID,
                    TYPE
            `,
            args: ['GraphQL in Action', 2, 'GraphQL in Action', 3],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [
                [11, "PdfElectronicBook"],
                [12, "PdfElectronicBook"]
            ]
        });
    });

    it("updateSelfByIssue22", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createUpdate(COURSE, (u, course) => {
                    const expr = dsl.concat(course.description, "(online)");
                    u.set("description", expr);
                    u.where(course.isOnline);
                })
                .returning("id")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update COURSE 
                set 
                    DESCRIPTION = concat(
                        COURSE.DESCRIPTION,
                        ?)
                where 
                    COURSE.IS_ONLINE = ?
                returning 
                    ID
            `,
            args: ['(online)', true],
            purpose: "update"
        });
        expect(result).toEqual({ 
            affectedRowCount: 3, 
            rows: [ 1, 3, 4 ] 
        });
    });

    it("updateByParentFailed", () => {
        expect(() => {
            sqlClient.createUpdate(BOOK, (q, book) => {
                q.where(book.store().name.eq("MANNING"))
            });
        }).toThrow(
            new err.StateError(
                "Cannot create joined tables from the current table. Please pass multiple models to \"createUpdate\": " +
                "in the current database (sqlite), this is the only way to associate the primary table (the first table) " +
                "of the UPDATE statement with other tables."
            )
        );
    });

    it("updateByParent", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createUpdate(BOOK, BOOK_STORE, (u, book, store) => {
                    u.set("price", book.price.plus(10));
                    u.where(
                        book.storeId.eq(store.id),
                        store.name.eq("MANNING")
                    );
                })
                .returning("id", "__discriminator")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK 
                set 
                    PRICE = BOOK.PRICE + ?
                from 
                    BOOK_STORE tb_1_
                where 
                        BOOK.STORE_ID = tb_1_.ID
                    and
                        tb_1_.NAME = ?
                returning 
                    ID,
                    TYPE
            `,
            args: [10, "MANNING"],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 3,
            rows: [
                [10, "PdfElectronicBook"],
                [11, "PdfElectronicBook"],
                [12, "PdfElectronicBook"]
            ]
        });
    });

    it("updateByDerivedModel", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            const oldModel = dsl.derivedModel(
                dsl.baseQuery(BOOK, (q, book) => {
                    q.where(book.edition.eq(2));
                    return q.select({
                        a: book.name,
                        b: book.price
                    })
                })
            );
            return await sqlClient
                .createUpdate(BOOK, oldModel, (u, book, old) => {
                    u.set("price", book.price.plus(10));
                    u.where(
                        book.edition.eq(3),
                        book.name.eq(old.a),
                        old.b.lt(60)
                    );
                })
                .returning("id", "name")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK 
                set 
                    PRICE = BOOK.PRICE + ?
                from 
                    (
                        select 
                            tb_2_.NAME c1,
                            tb_2_.PRICE c2
                        from BOOK tb_2_
                        where 
                            tb_2_.EDITION = ?
                    ) tb_1_
                where 
                        BOOK.EDITION = ?
                    and
                        BOOK.NAME = tb_1_.c1
                    and
                        tb_1_.c2 < ?
                returning 
                    ID,
                    NAME
            `,
            args: [10, 2, 3, 60],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [
                [3, "Learning GraphQL"],
                [6, "Effective TypeScript"]
            ]
        });
    });

    it("updateByCteModel", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            const oldModel = dsl.cteModel(
                dsl.baseQuery(BOOK, (q, book) => {
                    q.where(book.edition.eq(2));
                    return q.select({
                        a: book.name,
                        b: book.price
                    })
                })
            );
            return await sqlClient
                .createUpdate(BOOK, oldModel, (u, book, old) => {
                    u.set("price", book.price.plus(10));
                    u.where(
                        book.edition.eq(3),
                        book.name.eq(old.a),
                        old.b.lt(60)
                    );
                })
                .returning("id", "name")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                with 
                    tb_1_(c1, c2) as (
                        select 
                            tb_2_.NAME,
                            tb_2_.PRICE
                        from BOOK tb_2_
                        where 
                            tb_2_.EDITION = ?
                    )
                update BOOK 
                set 
                    PRICE = BOOK.PRICE + ?
                from 
                    tb_1_
                where 
                        BOOK.EDITION = ?
                    and
                        BOOK.NAME = tb_1_.c1
                    and
                        tb_1_.c2 < ?
                returning 
                    ID,
                    NAME
            `,
            args: [2, 10, 3, 60],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [
                [3, "Learning GraphQL"],
                [6, "Effective TypeScript"]
            ]
        });
    });
});