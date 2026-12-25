import { describe, it, expect } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useSqlServerClientWithData } from "../../data_utils";
import { setRollbackOnly } from "../utils";
import { BOOK, BOOK_STORE } from "../../model/model";
import { dsl, err } from "@ts-grm/core";

describe.runIf(isExternalDbTestEnabled)("UpdateSqlServerTest", () => {

    const sqlRecord = newSqlRecord();
    
    const sqlClient = useSqlServerClientWithData(sqlRecord);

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
                .returning("id", "__discriminator")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update tb_1_
                set 
                    PRICE = tb_1_.PRICE + @p1
                output 
                    inserted.ID,
                    inserted.TYPE
                from 
                    BOOK tb_1_
                where 
                            tb_1_.NAME = @p2
                        and
                            tb_1_.EDITION = @p3
                    or
                            tb_1_.NAME = @p4
                        and
                            tb_1_.EDITION = @p5
            `,
            args: [10, "GraphQL in Action", 2, "GraphQL in Action", 3],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [
                [ 11, 'PdfElectronicBook' ], 
                [ 12, 'PdfElectronicBook' ]
            ]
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
                "in the current database (SqlServer), this is the only way to associate the primary table (the first table) " +
                "of the UPDATE statement with other tables."
            )
        );
    });

    it("updateByParent", async () => {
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
                update tb_1_
                set 
                    PRICE = tb_1_.PRICE + @p1
                output 
                    inserted.ID,
                    inserted.TYPE
                from 
                    BOOK tb_1_,
                    BOOK_STORE tb_2_
                where 
                        tb_1_.STORE_ID = tb_2_.ID
                    and
                        tb_2_.NAME = @p2
            `,
            args: [10, "MANNING"],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 3,
            rows: [
                [ 10, 'PdfElectronicBook' ],
                [ 11, 'PdfElectronicBook' ],
                [ 12, 'PdfElectronicBook' ]
            ]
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
                update tb_1_
                set 
                    PRICE = tb_1_.PRICE + @p1
                output 
                    inserted.ID,
                    inserted.NAME
                from 
                    BOOK tb_1_,
                    (
                        select 
                            tb_3_.NAME c1,
                            tb_3_.PRICE c2
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = @p2
                    ) tb_2_
                where 
                        tb_1_.EDITION = @p3
                    and
                        tb_1_.NAME = tb_2_.c1
                    and
                        tb_2_.c2 < @p4
            `,
            args: [10, 2, 3, 60],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [ 
                [ 3, 'Learning GraphQL' ], 
                [ 6, 'Effective TypeScript' ] 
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
                    tb_2_(c1, c2) as (
                        select 
                            tb_3_.NAME,
                            tb_3_.PRICE
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = @p1
                    )
                update tb_1_
                set 
                    PRICE = tb_1_.PRICE + @p2
                output 
                    inserted.ID,
                    inserted.NAME
                from 
                    BOOK tb_1_,
                    tb_2_
                where 
                        tb_1_.EDITION = @p3
                    and
                        tb_1_.NAME = tb_2_.c1
                    and
                        tb_2_.c2 < @p4
            `,
            args: [2, 10, 3, 60],
            purpose: "update"
        });
        expect(result).toEqual({
            affectedRowCount: 2,
            rows: [ 
                [ 3, 'Learning GraphQL' ], 
                [ 6, 'Effective TypeScript' ] 
            ]
        });
    });
});