import { describe, expect, it } from "vitest";
import { isExternalDbTestEnabled, newSqlRecord } from "../../utils";
import { useMySqlClientWithData } from "../../data_utils";
import { deletionResultJSON, setRollbackOnly } from "../utils";
import { dsl, err } from "@ts-grm/core";
import { AUTHOR, BOOK, BOOK_STORE, ORDER } from "../../model/model";

describe.runIf(isExternalDbTestEnabled)("DeleteMySqlTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useMySqlClientWithData(sqlRecord);

    it("deleteBySelfFailed", () => {
        expect(() => {
            sqlClient.createDelete(BOOK, _ => undefined).returning("id");
        }).toThrow(
            new err.StateError(
                "The current database (MySql) does not support the RETURNING clause in DELETE statements."
            )
        );
    });

    it("deleteBySelf", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createDelete(dsl.associationModel(BOOK, "authors"), association => {
                    return association.targetId.eq(2)
                })
                .execute();
        });
        sqlRecord.assert({
            sql: `
                delete tb_1_
                from 
                    book_author_mapping tb_1_
                where 
                    tb_1_.author_id = ?
            `,
            args: [2],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3,
            dissociatedMap: {}
        });
    });

    it("deleteByParentFailed", () => {
        expect(() => {
            sqlClient.createDelete(BOOK, BOOK_STORE, (_1, _2) => undefined);
        }).toThrow(
            new err.ArgumentError(
                "\"createUpdate\" does not accept multiple models. " +
                "The current database (MySql) uses the JOIN strategy for DELETE statements, " +
                "so please pass only the primary model as the argument and build the joined tables from the primary table."
            )
        );
    });

    it("deleteByParent", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createDelete(dsl.associationModel(BOOK, "authors"), (association) => {
                    return dsl.and(
                        association.target().name().firstName.eq("Alex"),
                    )
                })
                .execute();
        });
        sqlRecord.assert({
            sql: `
                delete tb_1_
                from 
                    book_author_mapping tb_1_
                    inner join AUTHOR tb_2_ on 
                        tb_1_.author_id = tb_2_.ID
                where 
                    tb_2_.FIRST_NAME = ?
            `,
            args: ["Alex"],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({
            affectedRowCount: 3,
            dissociatedMap: {}
        });
    });

    it("deleteByDerivedTable", async () => {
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
                .createDelete(assocaitonModel, association => {
                    return association.join(baseModel, ctx => ctx.source.targetId.eq(ctx.target.book.id)).$acceptMulti().book.name.ilike("graphql")
                })
                .execute();
        });
        sqlRecord.assert({
            sql: `
                delete tb_1_
                from 
                    book_author_mapping tb_1_
                    inner join (
                        select 
                            tb_3_.NAME c1,
                            tb_3_.ID c2
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = ?
                    ) tb_2_ on 
                        tb_1_.book_id = tb_2_.c2
                where 
                    lower(tb_2_.c1) like ?
            `,
            args: [ 1, '%graphql%' ],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3,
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
                .createDelete(assocaitonModel, association => {
                    return association.join(baseModel, ctx => ctx.source.targetId.eq(ctx.target.book.id)).$acceptMulti().book.name.ilike("graphql")
                })
                .execute();
        });
        sqlRecord.assert({
            sql: `
                with 
                    tb_2_(c1, c2) as (
                        select 
                            tb_3_.NAME,
                            tb_3_.ID
                        from BOOK tb_3_
                        where 
                            tb_3_.EDITION = ?
                    )
                delete tb_1_
                from 
                    book_author_mapping tb_1_
                    inner join tb_2_ on 
                        tb_1_.book_id = tb_2_.c2
                where 
                    lower(tb_2_.c1) like ?
            `,
            args: [ 1, '%graphql%' ],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 3,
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
                            from \`ORDER\` tb_2_
                            where 
                                    tb_2_.X = tb_1_.order_x
                                and
                                    tb_2_.A = tb_1_.order_y_a
                                and
                                    tb_2_.B = tb_1_.order_y_b
                                and
                                    tb_2_.X = ?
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
                            from \`ORDER\` tb_2_
                            where 
                                    tb_2_.X = tb_1_.order_x
                                and
                                    tb_2_.A = tb_1_.order_y_a
                                and
                                    tb_2_.B = tb_1_.order_y_b
                                and
                                    tb_2_.X = ?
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
                            from \`ORDER\` tb_2_
                            where 
                                    tb_2_.X = tb_1_.order_x
                                and
                                    tb_2_.A = tb_1_.order_y_a
                                and
                                    tb_2_.B = tb_1_.order_y_b
                                and
                                    tb_2_.X = ?
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete tb_1_
                    from 
                        \`ORDER\` tb_1_
                    where 
                        tb_1_.X = ?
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