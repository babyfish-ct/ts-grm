import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { usePostgresClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK, BOOK_STORE } from "../../model/model";
import { dsl } from "@ts-grm/core";

describe.runIf(isExternalDbTestEnabled)("UpdatePostgresTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = usePostgresClientWithData(sqlRecord);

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
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK tb_1_
                set
                    PRICE = tb_1_.PRICE + $1
                where
                    (tb_1_.NAME, tb_1_.EDITION) in (
                        select 
                            unnest($2::text[]),
                            unnest($3::integer[])
                    )
            `,
            args: [10, ['GraphQL in Action', 'GraphQL in Action'], [2, 3]],
            purpose: "update"
        });
        expect(result).toEqual(2);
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
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update BOOK tb_1_
                set
                    PRICE = tb_1_.PRICE + $1
                from 
                    BOOK_STORE tb_2_
                where
                        tb_1_.STORE_ID = tb_2_.ID
                    and
                        tb_2_.NAME = $2
            `,
            args: [10, "MANNING"],
            purpose: "update"
        });
        expect(result).toEqual(3);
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
                .createUpdate(BOOK, oldModel, (u, book, old) => {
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
                set
                    PRICE = tb_1_.PRICE + $1
                from 
                    (
                        select 
                            tb_3_.NAME c1,
                            tb_3_.PRICE c2
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = $2
                    ) tb_2_
                where
                        tb_1_.EDITION = $3
                    and
                        tb_1_.NAME = tb_2_.c1
                    and
                        tb_2_.c2 < $4
            `,
            args: [10, 2, 3, 60],
            purpose: "update"
        });
        expect(result).toEqual(2);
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
                .createUpdate(BOOK, oldModel, (u, book, old) => {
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
                            tb_3_.EDITION = $1
                    )
                update BOOK tb_1_
                set
                    PRICE = tb_1_.PRICE + $2
                from 
                    tb_2_
                where
                        tb_1_.EDITION = $3
                    and
                        tb_1_.NAME = tb_2_.c1
                    and
                        tb_2_.c2 < $4
            `,
            args: [2, 10, 3, 60],
            purpose: "update"
        });
        expect(result).toEqual(2);
    });
});