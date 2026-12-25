import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useMySqlClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK, BOOK_STORE } from "../../model/model";
import { dsl, err } from "@ts-grm/core";

describe.runIf(isExternalDbTestEnabled)("UpdateMySqlTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useMySqlClientWithData(sqlRecord);

    it("updateBySelfFailed", () => {
        expect(() => {
            sqlClient
                .createUpdate(BOOK, (q, _) => {
                    q.set("name", "")
                })
                .returning("id")
        }).toThrow(
            new err.StateError(
                "The current database (MySql) does not support the RETURNING clause in UPDATE statements."
            )
        );
    });

    it("updateBySelf", async () => {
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
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK tb_1_
                set 
                    tb_1_.PRICE = tb_1_.PRICE + ?
                where 
                    (tb_1_.NAME, tb_1_.EDITION) in(
                        (?, ?),
                        (?, ?)
                    )
            `,
            args: [10, 'GraphQL in Action', 2, 'GraphQL in Action', 3],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2
        });
    });

    it("updateByParentFailed", () => {
        expect(() => {
            sqlClient.createUpdate(BOOK, BOOK_STORE, (_1, _2, _3) => {});
        }).toThrow(
            new err.ArgumentError(
                "\"createUpdate\" does not accept multiple models. " +
                "The current database (MySql) uses the JOIN strategy for UPDATE statements, " +
                "so please pass only the primary model as the argument and " +
                "build the joined tables from the primary table."
            )
        );
    });

    it("updateByParent", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createUpdate(BOOK, (u, book) => {
                    u.set("price", book.price.plus(10));
                    u.where(
                        book.store().name.eq("MANNING")
                    );
                })
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK tb_1_
                inner join BOOK_STORE tb_2_ on 
                    tb_1_.STORE_ID = tb_2_.ID
                set 
                    tb_1_.PRICE = tb_1_.PRICE + ?
                where 
                    tb_2_.NAME = ?
            `,
            args: [10, "MANNING"],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 3
        });
    });

    it("updateByDerivedModel", async () => {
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
                .createUpdate(BOOK, (u, book) => {
                    const old = book.join(oldModel, ctx => ctx.source.name.eq(ctx.target.a)).$acceptMulti();
                    u.set("price", book.price.plus(10));
                    u.where(
                        book.edition.eq(3),
                        book.name.eq(old.a),
                        old.b.lt(60)
                    );
                })
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK tb_1_
                inner join (
                    select 
                        tb_3_.NAME c1,
                        tb_3_.PRICE c2
                    from BOOK tb_3_
                    where 
                        tb_3_.EDITION = ?
                ) tb_2_ on 
                    tb_1_.NAME = tb_2_.c1
                set 
                    tb_1_.PRICE = tb_1_.PRICE + ?
                where 
                        tb_1_.EDITION = ?
                    and
                        tb_1_.NAME = tb_2_.c1
                    and
                        tb_2_.c2 < ?
            `,
            args: [2, 10, 3, 60],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2
        });
    });

    it("updateByCteModel", async () => {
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
                .createUpdate(BOOK, (u, book) => {
                    const old = book.join(oldModel, ctx => ctx.source.name.eq(ctx.target.a)).$acceptMulti();
                    u.set("price", book.price.plus(10));
                    u.where(
                        book.edition.eq(3),
                        book.name.eq(old.a),
                        old.b.lt(60)
                    );
                })
                .execute();
        });
        sqlRecord.assert({
            sql: `
                with 
                    tb_2_(c1, c2) as (
                        select 
                            tb_3_.NAME,
                            tb_3_.PRICE
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = ?
                    )
                update BOOK tb_1_
                inner join tb_2_ on 
                    tb_1_.NAME = tb_2_.c1
                set 
                    tb_1_.PRICE = tb_1_.PRICE + ?
                where 
                        tb_1_.EDITION = ?
                    and
                        tb_1_.NAME = tb_2_.c1
                    and
                        tb_2_.c2 < ?
            `,
            args: [2, 10, 3, 60],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2
        });
    });
});