import { describe, it, expect } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { usePostgresClientWithData } from "../../data_utils";
import { deletionResultJSON, setRollbackOnly } from "../utils";
import { dsl, err } from "@ts-grm/core";
import { AUTHOR, BOOK, ORDER } from "../../model/model";

describe.runIf(isExternalDbTestEnabled)("DeletePostgresTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = usePostgresClientWithData(sqlRecord);
    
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
        sqlRecord.assert({
            sql: `
                delete 
                from 
                    book_author_mapping tb_1_
                where 
                    tb_1_.author_id = $1
                returning 
                    book_id,
                    author_id
            `,
            args: [2],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3, 
            rows: [ [ 1, 2 ], [ 2, 2 ], [ 3, 2 ] ],
            dissociatedMap: {}
        });
    });

    it("deleteByParentFailed", () => {
        expect(() => {
            sqlClient.createDelete(BOOK, book => book.store().name.eq("MANNING"))
        }).toThrow(
            new err.StateError(
                "Cannot create joined tables from the current table. " +
                "Please pass multiple models to \"createDelete\": in the current database (postgres), " +
                "this is the only way to associate the primary table (the first table) of the DELETE statement with other tables."
            )
        );
    });

    it("deleteByParent", async () => {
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
        sqlRecord.assert({
            sql: `
                delete 
                from 
                    book_author_mapping tb_1_
                using 
                    AUTHOR tb_2_
                where 
                        tb_1_.author_id = tb_2_.ID
                    and
                        tb_2_.FIRST_NAME = $1
                returning 
                    book_id,
                    author_id
            `,
            args: ["Alex"],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3, 
            rows: [ [ 1, 2 ], [ 2, 2 ], [ 3, 2 ] ],
            dissociatedMap: {}
        });
    });

    it("deleteByDerivedTable", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            const baseModel = dsl.derivedModel(
                dsl.baseQuery(BOOK, (q, book) => {
                    q.where(book.edition.eq(1))
                    return q.select({
                        book
                    })
                })
            )
            const assocaitonModel = dsl.associationModel(AUTHOR, "books");
            return sqlClient
                .createDelete(assocaitonModel, baseModel, (association, base) => {
                    return dsl.and(
                        association.targetId.eq(base.book.id),
                        base.book.name.ilike('graphql')
                    )
                })
                .returning("sourceId", "targetId")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                delete 
                from 
                    book_author_mapping tb_1_
                using 
                    (
                        select 
                            tb_3_.ID c1,
                            tb_3_.NAME c2
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = $1
                    ) tb_2_
                where 
                        tb_1_.book_id = tb_2_.c1
                    and
                        lower(tb_2_.c2) like $2
                returning 
                    author_id,
                    book_id
            `,
            args: [1, "%graphql%"],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3, 
            rows: [ [ 1, 1 ], [ 2, 1 ], [ 7, 10 ] ],
            dissociatedMap: {}
        });
    });

    it("deleteByCteTable", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            const baseModel = dsl.cteModel(
                dsl.baseQuery(BOOK, (q, book) => {
                    q.where(book.edition.eq(1))
                    return q.select({
                        book
                    })
                })
            )
            const assocaitonModel = dsl.associationModel(AUTHOR, "books");
            return sqlClient
                .createDelete(assocaitonModel, baseModel, (association, base) => {
                    return dsl.and(
                        association.targetId.eq(base.book.id),
                        base.book.name.ilike('graphql')
                    )
                })
                .returning("sourceId", "targetId")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                with 
                    tb_2_(c1, c2) as (
                        select 
                            tb_3_.ID,
                            tb_3_.NAME
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = $1
                    )
                delete 
                from 
                    book_author_mapping tb_1_
                using 
                    tb_2_
                where 
                        tb_1_.book_id = tb_2_.c1
                    and
                        lower(tb_2_.c2) like $2
                returning 
                    author_id,
                    book_id
            `,
            args: [1, "%graphql%"],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3, 
            rows: [ [ 1, 1 ], [ 2, 1 ], [ 7, 10 ] ],
            dissociatedMap: {}
        });
    });

    it("dissociateByEmbeddedKey", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(ORDER, order => order.id().x.eq(1))
                .execute({
                    dissociateAction: "DELETE"
                });
        });
        sqlRecord.assert(
            {
                sql: `
                    delete 
                    from 
                        ORDER_ITEM 
                    where 
                        exists(
                            select 
                                1
                            from "ORDER" tb_1_
                            where 
                                    tb_1_.X = ORDER_ITEM.order_x
                                and
                                    tb_1_.A = ORDER_ITEM.order_y_a
                                and
                                    tb_1_.B = ORDER_ITEM.order_y_b
                                and
                                    tb_1_.X = $1
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete 
                    from 
                        ORDER_TAG_MAPPING 
                    where 
                        exists(
                            select 
                                1
                            from "ORDER" tb_1_
                            where 
                                    tb_1_.X = ORDER_TAG_MAPPING.order_x
                                and
                                    tb_1_.A = ORDER_TAG_MAPPING.order_y_a
                                and
                                    tb_1_.B = ORDER_TAG_MAPPING.order_y_b
                                and
                                    tb_1_.X = $1
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete 
                    from 
                        ORDER_COMMENT_MAPPING 
                    where 
                        exists(
                            select 
                                1
                            from "ORDER" tb_1_
                            where 
                                    tb_1_.X = ORDER_COMMENT_MAPPING.order_x
                                and
                                    tb_1_.A = ORDER_COMMENT_MAPPING.order_y_a
                                and
                                    tb_1_.B = ORDER_COMMENT_MAPPING.order_y_b
                                and
                                    tb_1_.X = $1
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete 
                    from 
                        "ORDER" tb_1_
                    where 
                        tb_1_.X = $1
                `,
                args: [1],
                purpose: "delete(AUTO)"
            }
        );
        expect(deletionResultJSON(result)).toEqual({
            affectedRowCount: 2,
            dissociatedMap: {
                '←OrderItem.orderId': {
                    affectedRowCount: 4,
                    path: '←OrderItem.orderId',
                    dissociatedMap: {}
                },
                '←MiddleTable(Order.tags).sourceId': {
                    affectedRowCount: 4,
                    path: '←MiddleTable(Order.tags).sourceId',
                    dissociatedMap: {}
                },
                '←MiddleTable(Order.comments).sourceId': {
                    affectedRowCount: 2,
                    path: '←MiddleTable(Order.comments).sourceId',
                    dissociatedMap: {}
                }
            }
        });
    });
});