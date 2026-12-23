import { describe, it, expect } from "vitest";
import { newSqlRecord, UNKNOWN_ARG } from "../utils";
import { useSqliteClientWithData } from "../data_utils";
import { AUTHOR, BOOK, BOOK_STORE, COMMENT, ORDER, PDF_ELECTRONIC_BOOK, TREE_NODE } from "../model/model";
import { dsl, err, spi } from "@ts-grm/core";
import { deletionResultJSON, setRollbackOnly } from "./utils";
import { newSqlClient } from "@/sql_client";

describe("DeleteSqliteTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useSqliteClientWithData(sqlRecord);

    it("deleteBySelf", async () => {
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
                    book_author_mapping 
                where 
                    book_author_mapping.author_id = ?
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

    it("deleteByParentFailed1", () => {
        expect(() => {
            sqlClient.createDelete(BOOK, BOOK_STORE, (_1, _2) => undefined)
        }).toThrow(
            new err.ArgumentError(
                "\"createDelete\" does not accept multiple models. The current database (sqlite) does not support multi-table DELETE statements."
            )
        );
    });

    it("deleteByParentFailed2", () => {
        expect(() => {
            sqlClient.createDelete(BOOK, book => book.store().name.eq("MANNING"))
        }).toThrow(
            new err.StateError(
                "Cannot create joined tables from the current table: the DELETE statement of the current database (sqlite) does not support multi-table operations."
            )
        );
    });

    it("deleteLogically", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(COMMENT, c => c.name.ilike("%y%"))
                .returning("id", "name")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update "COMMENT" 
                set
                    DELETED_AT = ?
                where 
                    lower("COMMENT".NAME) like ?
                returning 
                    ID,
                    NAME
            `,
            args: [UNKNOWN_ARG, "%y%"],
            purpose: "delete(AUTO)"
        });
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 1, 
            rows: [ [ 1, 'Delayed' ] ],
            dissociatedMap: {}
        });
    });

    it("deleteLogicallyFailed", async () => {
        await expect(async () => {
            await sqlClient.createDelete(BOOK, _ => undefined).execute({
                mode: "LOGICAL"
            });
        }).rejects.toThrow(
            new err.ArgumentError("The entity \"Book\" does not support logical delete")
        );
    });

    it("dissociate", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(AUTHOR, c => c.name().firstName.eq("Alex"))
                .returning("id", "name.firstName", "name.lastName", "gender")
                .execute({
                    dissociateAction: "DELETE"
                });
        });
        sqlRecord.assert(
            {
                sql: `
                    delete 
                    from 
                        book_author_mapping 
                    where 
                        exists(
                            select 
                                1
                            from AUTHOR tb_1_
                            where 
                                    tb_1_.ID = book_author_mapping.author_id
                                and
                                    tb_1_.FIRST_NAME = ?
                        )
                `,
                args: ["Alex"],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        AUTHOR 
                    where 
                        AUTHOR.FIRST_NAME = ?
                    returning 
                        ID,
                        FIRST_NAME,
                        LAST_NAME,
                        GENDER
                `,
                args: ["Alex"],
                purpose: "delete(AUTO)"
            }
        );
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 1, 
            rows: [ 
                [ 2, 'Alex', 'Banks', 'MALE' ] 
            ],
            dissociatedMap: {
                "←MiddleTable(Author.books).sourceId": {
                    affectedRowCount: 3,
                    dissociatedMap: {},
                    path: "←MiddleTable(Author.books).sourceId"
                },
            },
        });
    });

    it("dissociateByBackRef", async () => {
        expect(spi.Entity.of(ORDER).prop("comments").oppositeProp).toBe(undefined);
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(COMMENT, c => c.name.eq("Delayed"))
                .returning("id", "name")
                .execute({
                    mode: "PHYSICAL",
                    dissociateAction: "DELETE"
                });
        });
        sqlRecord.assert(
            {
                sql: `
                    delete 
                    from 
                        ORDER_COMMENT_MAPPING 
                    where 
                        exists(
                            select 
                                1
                            from "COMMENT" tb_1_
                            where 
                                    tb_1_.ID = ORDER_COMMENT_MAPPING.COMMENT_ID
                                and
                                    tb_1_.NAME = ?
                                and
                                    tb_1_.DELETED_AT is null
                        )
                `,
                args: ['Delayed'],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        "COMMENT" 
                    where 
                        "COMMENT".NAME = ?
                    returning 
                        ID,
                        NAME
                `,
                args: ['Delayed'],
                purpose: "delete(PHYSICAL)"
            },
        );
        expect(deletionResultJSON(result)).toEqual({ 
            affectedRowCount: 1, 
            rows: [ [ 1, 'Delayed' ] ],
            dissociatedMap: {
                "←MiddleTable(←Order.comments).sourceId": {
                    affectedRowCount: 2,
                    dissociatedMap: {},
                    path: "←MiddleTable(←Order.comments).sourceId"
                },
            },
        });
    });

    it("deleteDerived", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(BOOK, book => book.edition.eq(1))
                .returning("id", "name")
                .execute({
                    dissociateAction: "DELETE"
                });
        });
        sqlRecord.assert(
            {
                sql: `
                    delete 
                    from 
                        PAPER_BOOK 
                    where 
                        exists(
                            select 
                                1
                            from BOOK tb_1_
                            where 
                                    tb_1_.ID = PAPER_BOOK.PB_ID
                                and
                                    tb_1_.EDITION = ?
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        PDF_ELECTRONIC_BOOK 
                    where 
                        exists(
                            select 
                                1
                            from BOOK tb_1_
                            where 
                                    tb_1_.ID = PDF_ELECTRONIC_BOOK.PEB_ID
                                and
                                    tb_1_.EDITION = ?
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        ELECTRONIC_BOOK 
                    where 
                        exists(
                            select 
                                1
                            from BOOK tb_1_
                            where 
                                    tb_1_.ID = ELECTRONIC_BOOK.EB_ID
                                and
                                    tb_1_.EDITION = ?
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        book_author_mapping 
                    where 
                        exists(
                            select 
                                1
                            from BOOK tb_1_
                            where 
                                    tb_1_.ID = book_author_mapping.book_id
                                and
                                    tb_1_.EDITION = ?
                        )
                `,
                args: [1],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        BOOK 
                    where 
                        BOOK.EDITION = ?
                    returning 
                        ID,
                        NAME
                `,
                args: [1],
                purpose: "delete(AUTO)"
            },
        );
        expect(deletionResultJSON(result)).toEqual({
            affectedRowCount: 4,
            rows: [
                [ 1, 'Learning GraphQL' ],
                [ 4, 'Effective TypeScript' ],
                [ 7, 'YugabyteDB: The Definitive Guide' ],
                [ 10, 'GraphQL in Action' ]
            ],
            "dissociatedMap": {
                "derived:PaperBook": {
                    "affectedRowCount": 2,
                    path: "derived:PaperBook",
                    "dissociatedMap": {}
                },
                "derived:PdfElectronicBook": {
                    "affectedRowCount": 1,
                    path: "derived:PdfElectronicBook",
                    "dissociatedMap": {}
                },
                "derived:ElectronicBook": {
                    "affectedRowCount": 2,
                    path: "derived:ElectronicBook",
                    "dissociatedMap": {}
                },
                "←MiddleTable(Book.authors).sourceId": {
                    "affectedRowCount": 7,
                    path: "←MiddleTable(Book.authors).sourceId",
                    "dissociatedMap": {}
                }
            }
        });
    });

    it("deleteSuper", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(PDF_ELECTRONIC_BOOK, book => book.pdfVersion.eq("2.0"))
                .returning("id", "pdfVersion")
                .execute({
                    dissociateAction: "DELETE"
                });
        });
        sqlRecord.assert(
            {
                sql: `
                    select 
                        tb_1_.PEB_ID
                    from PDF_ELECTRONIC_BOOK tb_1_
                    where 
                        tb_1_.PDF_VERSION = ?
                `,
                args: ["2.0"],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        PDF_ELECTRONIC_BOOK 
                    where 
                        PDF_ELECTRONIC_BOOK.PEB_ID in(?, ?, ?)
                    returning 
                        PEB_ID,
                        PDF_VERSION
                `,
                args: [10, 11, 12],
                purpose: "delete(AUTO)"
            }, {
                sql: `
                    delete 
                    from 
                        ELECTRONIC_BOOK 
                    where 
                        ELECTRONIC_BOOK.EB_ID in(?, ?, ?)
                `,
                args: [10, 11, 12],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete 
                    from 
                        book_author_mapping 
                    where 
                        book_author_mapping.book_id in(?, ?, ?)
                `,
                args: [10, 11, 12],
                purpose: "delete(PHYSICAL)"
            }, {
                sql: `
                    delete 
                    from 
                        BOOK 
                    where 
                        BOOK.ID in(?, ?, ?)
                `,
                args: [10, 11, 12],
                purpose: "delete(PHYSICAL)"
            }
        );
        expect(deletionResultJSON(result)).toEqual({
            affectedRowCount: 3,
            rows: [ [ 10, '2.0' ], [ 11, '2.0' ], [ 12, '2.0' ] ],
            "dissociatedMap": {
                "super:ElectronicBook": {
                    "affectedRowCount": 3,
                    path: "super:ElectronicBook",
                    "dissociatedMap": {}
                },
                "super:Book": {
                    "affectedRowCount": 3,
                    path: "super:Book",
                    "dissociatedMap": {
                        "←MiddleTable(Book.authors).sourceId": {
                            "affectedRowCount": 3,
                            path: "←MiddleTable(Book.authors).sourceId",
                            "dissociatedMap": {}
                        }
                    }
                }
            }
        });
    });

    it("deleteAuthorWithoutSubQuery", async () => {
        const sc = newSqlClient(sqlClient, { maxDissociateSubQueryDepth: 0 });
        const result = await sc.execute(async () => {
            setRollbackOnly(sc);
            return await sc
                .createDelete(AUTHOR, author => {
                    return author.name().firstName.eq("Alex");
                })
                .returning("id", "gender")
                .execute();
        });
        sqlRecord.assert(
            {
                sql: `
                    select 
                        tb_1_.ID
                    from AUTHOR tb_1_
                    where 
                        tb_1_.FIRST_NAME = ?
                `,
                args: ["Alex"],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        book_author_mapping 
                    where 
                        book_author_mapping.author_id = ?
                `,
                args: [2],
                purpose: "delete(PHYSICAL)"
            },
            {
                sql: `
                    delete 
                    from 
                        AUTHOR 
                    where 
                        AUTHOR.ID = ?
                    returning 
                        ID,
                        GENDER
                `,
                args: [2],
                purpose: "delete(AUTO)"
            }
        );
        expect(deletionResultJSON(result)).toEqual({
            "affectedRowCount": 1,
            "rows": [
                [
                    2,
                    "MALE"
                ]
            ],
            "dissociatedMap": {
                "←MiddleTable(Author.books).sourceId": {
                    "affectedRowCount": 3,
                    "dissociatedMap": {},
                    "path": "←MiddleTable(Author.books).sourceId"
                }
            }
        });
    });

    it("deleteTree", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(TREE_NODE, treeNode => treeNode.parentNodeId.isNull())
                .returning("id", "name")
                .execute({
                    dissociateAction: "DELETE"
                });
        });
        sqlRecord.log();
        console.log(JSON.stringify(result, null, 4));
    });
});