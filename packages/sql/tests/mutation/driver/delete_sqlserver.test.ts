import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useSqlServerClientWithData } from "../../data_utils";
import { deletionResultJSON, setRollbackOnly } from "../utils";
import { dsl } from "@ts-grm/core";
import { AUTHOR, BOOK, ORDER } from "../../model/model";

describe.runIf(isExternalDbTestEnabled)("DeleteSqlServerTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useSqlServerClientWithData(sqlRecord);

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
                delete tb_1_
                output 
                    deleted.book_id,
                    deleted.author_id
                from 
                    book_author_mapping tb_1_
                where 
                    tb_1_.author_id = @p1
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

    it("deleteByParent1", async() => {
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
                delete tb_1_
                output 
                    deleted.book_id,
                    deleted.author_id
                from 
                    book_author_mapping tb_1_,
                    AUTHOR tb_2_
                where 
                        tb_1_.author_id = tb_2_.ID
                    and
                        tb_2_.FIRST_NAME = @p1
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

    it("deleteByParent2", async() => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createDelete(dsl.associationModel(BOOK, "authors"), (association) => {
                    return dsl.and(
                        association.target().name().firstName.eq("Alex"),
                    )
                })
                .returning("sourceId", "targetId")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                delete tb_1_
                output 
                    deleted.book_id,
                    deleted.author_id
                from 
                    book_author_mapping tb_1_
                    inner join AUTHOR tb_2_ on 
                        tb_1_.author_id = tb_2_.ID
                where 
                    tb_2_.FIRST_NAME = @p1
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

    it("deleteByDerivedModel", async () => {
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
                delete tb_1_
                output 
                    deleted.author_id,
                    deleted.book_id
                from 
                    book_author_mapping tb_1_,
                    (
                        select 
                            tb_3_.ID c1,
                            tb_3_.NAME c2
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = @p1
                    ) tb_2_
                where 
                        tb_1_.book_id = tb_2_.c1
                    and
                        lower(tb_2_.c2) like @p2
            `,
            args: [1, "%graphql%"],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3, 
            rows: [ [ 7, 10 ], [ 1, 1 ], [ 2, 1 ] ],
            dissociatedMap: {}
        });
    });

    it("deleteByCteModel", async () => {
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
                            tb_3_.EDITION = @p1
                    )
                delete tb_1_
                output 
                    deleted.author_id,
                    deleted.book_id
                from 
                    book_author_mapping tb_1_,
                    tb_2_
                where 
                        tb_1_.book_id = tb_2_.c1
                    and
                        lower(tb_2_.c2) like @p2
            `,
            args: [1, "%graphql%"],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3, 
            rows: [ [ 7, 10 ], [ 1, 1 ], [ 2, 1 ] ],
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
                    delete tb_1_
                    from 
                        ORDER_ITEM tb_1_
                    where 
                        exists(
                            select 
                                1
                            from [ORDER] tb_2_
                            where 
                                    tb_2_.X = tb_1_.order_x
                                and
                                    tb_2_.A = tb_1_.order_y_a
                                and
                                    tb_2_.B = tb_1_.order_y_b
                                and
                                    tb_2_.X = @p1
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete tb_1_
                    from 
                        ORDER_TAG_MAPPING tb_1_
                    where 
                        exists(
                            select 
                                1
                            from [ORDER] tb_2_
                            where 
                                    tb_2_.X = tb_1_.order_x
                                and
                                    tb_2_.A = tb_1_.order_y_a
                                and
                                    tb_2_.B = tb_1_.order_y_b
                                and
                                    tb_2_.X = @p1
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete tb_1_
                    from 
                        ORDER_COMMENT_MAPPING tb_1_
                    where 
                        exists(
                            select 
                                1
                            from [ORDER] tb_2_
                            where 
                                    tb_2_.X = tb_1_.order_x
                                and
                                    tb_2_.A = tb_1_.order_y_a
                                and
                                    tb_2_.B = tb_1_.order_y_b
                                and
                                    tb_2_.X = @p1
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete tb_1_
                    from 
                        [ORDER] tb_1_
                    where 
                        tb_1_.X = @p1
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