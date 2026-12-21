import { describe, expect, it } from "vitest";
import { useSqliteClient } from "../../utils";
import { createDeleteNode } from "@/impl/mutation_executor/delete_node";
import { spi } from "@ts-grm/core";
import { AUTHOR, BOOK, BOOK_STORE, PDF_ELECTRONIC_BOOK, TREE_NODE } from "../../model/model";

describe("DeleteNodeTest", () => {

    const entityManager = useSqliteClient(true).options.entityManager;

    it("deleteAuthorWithNoSubQuery", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(AUTHOR), entityManager, 0);
        expect(deleteNode.toJSON()).toEqual({
            "mode": "QUERY",
            "entity": "Author",
            "preNodes": [
                {
                    "mode": "RESTART",
                    "entity": "MiddleTable(Author.books)",
                    "path": "←MiddleTable(Author.books).sourceId",
                    "preNodes": [],
                    "postNodes": []
                }
            ],
            "postNodes": []
        });
    });

    it("deleteAuthor", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(AUTHOR), entityManager, 2);
        expect(deleteNode.toJSON()).toEqual({
            "mode": "NORMAL",
            "entity": "Author",
            "preNodes": [
                {
                    "mode": "NORMAL",
                    "entity": "MiddleTable(Author.books)",
                    "path": "←MiddleTable(Author.books).sourceId",
                    "preNodes": [],
                    "postNodes": []
                }
            ],
            "postNodes": []
        });
    });

    it("deleteBook", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(BOOK), entityManager, 2);
        expect(deleteNode.toJSON()).toEqual({
            "mode": "NORMAL",
            "entity": "Book",
            "preNodes": [
                {
                    "mode": "NORMAL",
                    "entity": "PaperBook",
                    "path": "derived:PaperBook",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "mode": "NORMAL",
                    "entity": "PdfElectronicBook",
                    "path": "derived:PdfElectronicBook",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "mode": "NORMAL",
                    "entity": "ElectronicBook",
                    "path": "derived:ElectronicBook",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "mode": "NORMAL",
                    "entity": "MiddleTable(Book.authors)",
                    "path": "←MiddleTable(Book.authors).sourceId",
                    "preNodes": [],
                    "postNodes": []
                }
            ],
            "postNodes": []
        });
    });

    it("deletePdfElectronicBook", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(PDF_ELECTRONIC_BOOK), entityManager, 2);
        expect(deleteNode.toJSON()).toEqual({
            "mode": "QUERY",
            "entity": "PdfElectronicBook",
            "preNodes": [],
            "postNodes": [
                {
                    "mode": "RESTART",
                    "entity": "ElectronicBook",
                    "path": "super:ElectronicBook",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "mode": "RESTART",
                    "entity": "Book",
                    "path": "super:Book",
                    "preNodes": [
                        {
                            "mode": "NORMAL",
                            "entity": "MiddleTable(Book.authors)",
                            "path": "←MiddleTable(Book.authors).sourceId",
                            "preNodes": [],
                            "postNodes": []
                        }
                    ],
                    "postNodes": []
                }
            ]
        });
    });

    it("deleteBookStore", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(BOOK_STORE), entityManager, 2);
        expect(deleteNode.toJSON()).toEqual({
            "mode": "NORMAL",
            "entity": "BookStore",
            "preNodes": [
                {
                    "mode": "NORMAL",
                    "entity": "Book",
                    "path": "←Book.storeId",
                    "preNodes": [
                        {
                            "mode": "NORMAL",
                            "entity": "PaperBook",
                            "path": "derived:PaperBook",
                            "preNodes": [],
                            "postNodes": []
                        },
                        {
                            "mode": "NORMAL",
                            "entity": "PdfElectronicBook",
                            "path": "derived:PdfElectronicBook",
                            "preNodes": [],
                            "postNodes": []
                        },
                        {
                            "mode": "NORMAL",
                            "entity": "ElectronicBook",
                            "path": "derived:ElectronicBook",
                            "preNodes": [],
                            "postNodes": []
                        },
                        {
                            "mode": "NORMAL",
                            "entity": "MiddleTable(Book.authors)",
                            "path": "←MiddleTable(Book.authors).sourceId",
                            "preNodes": [],
                            "postNodes": []
                        }
                    ],
                    "postNodes": []
                }
            ],
            "postNodes": []
        });
    });

    it("deleteTreeNode", async() => {
        const deleteNode = await createDeleteNode(spi.Entity.of(TREE_NODE), entityManager, 2);
        expect(deleteNode.toJSON()).toEqual({
            "mode": "NORMAL",
            "entity": "TreeNode",
            "preNodes": [
                {
                    "mode": "NORMAL",
                    "entity": "Category",
                    "path": "derived:Category",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "mode": "NORMAL",
                    "entity": "Item",
                    "path": "derived:Item",
                    "preNodes": [
                        {
                            "mode": "NORMAL",
                            "entity": "MiddleTable(Item.tags)",
                            "path": "←MiddleTable(Item.tags).sourceId",
                            "preNodes": [],
                            "postNodes": []
                        }
                    ],
                    "postNodes": []
                },
                {
                    "mode": "NORMAL",
                    "entity": "TreeNode",
                    "path": "←TreeNode.parentNodeId",
                    "preNodes": [
                        {
                            "mode": "NORMAL",
                            "entity": "Category",
                            "path": "derived:Category",
                            "preNodes": [],
                            "postNodes": []
                        },
                        {
                            "mode": "QUERY",
                            "entity": "Item",
                            "path": "derived:Item",
                            "preNodes": [
                                {
                                    "mode": "RESTART",
                                    "entity": "MiddleTable(Item.tags)",
                                    "path": "←MiddleTable(Item.tags).sourceId",
                                    "preNodes": [],
                                    "postNodes": []
                                }
                            ],
                            "postNodes": []
                        },
                        {
                            "mode": "QUERY",
                            "entity": "TreeNode",
                            "path": "←TreeNode.parentNodeId",
                            "preNodes": [
                                {
                                    "mode": "RESTART",
                                    "entity": "Category",
                                    "path": "derived:Category",
                                    "preNodes": [],
                                    "postNodes": []
                                },
                                {
                                    "mode": "RESTART",
                                    "entity": "Item",
                                    "path": "derived:Item",
                                    "preNodes": [],
                                    "postNodes": []
                                },
                                {
                                    "mode": "RESTART",
                                    "entity": "TreeNode",
                                    "path": "←TreeNode.parentNodeId",
                                    "preNodes": [],
                                    "postNodes": []
                                }
                            ],
                            "postNodes": []
                        }
                    ],
                    "postNodes": []
                }
            ],
            "postNodes": []
        });
    });
});