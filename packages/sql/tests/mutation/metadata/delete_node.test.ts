import { describe, expect, it } from "vitest";
import { useSqliteClient } from "../../utils";
import { createDeleteNode, DeleteContext, InheritanceDirection } from "@/impl/mutation_executor/delete_node";
import { spi } from "@ts-grm/core";
import { AUTHOR, BOOK, BOOK_STORE, PDF_ELECTRONIC_BOOK, TREE_NODE } from "../../model/model";

describe("DeleteNodeTest", () => {

    const entityManager = useSqliteClient(true).options.entityManager;

    const ctx: DeleteContext = {
        dissociateAction: true,
        direction: InheritanceDirection.Both
    };

    it("deleteAuthorWithNoSubQuery", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(AUTHOR), entityManager, 0, ctx);
        expect(deleteNode.toJSON()).toEqual({
            "query": true,
            "restart": false,
            "entity": "Author",
            "preNodes": [
                {
                    "query": false,
                    "restart": true,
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
        const deleteNode = await createDeleteNode(spi.Entity.of(AUTHOR), entityManager, 2, ctx);
        expect(deleteNode.toJSON()).toEqual({
            "query": false,
            "restart": false,
            "entity": "Author",
            "preNodes": [
                {
                    "query": false,
                    "restart": false,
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
        const deleteNode = await createDeleteNode(spi.Entity.of(BOOK), entityManager, 2, ctx);
        expect(deleteNode.toJSON()).toEqual({
            "query": false,
            "restart": false,
            "entity": "Book",
            "preNodes": [
                {
                    "query": false,
                    "restart": false,
                    "entity": "PaperBook",
                    "path": "derived:PaperBook",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "query": false,
                    "restart": false,
                    "entity": "PdfElectronicBook",
                    "path": "derived:PdfElectronicBook",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "query": false,
                    "restart": false,
                    "entity": "ElectronicBook",
                    "path": "derived:ElectronicBook",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "query": false,
                    "restart": false,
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
        const deleteNode = await createDeleteNode(spi.Entity.of(PDF_ELECTRONIC_BOOK), entityManager, 2, ctx);
        expect(deleteNode.toJSON()).toEqual({
            "query": true,
            "restart": false,
            "entity": "PdfElectronicBook",
            "preNodes": [],
            "postNodes": [
                {
                    "query": false,
                    "restart": true,
                    "entity": "ElectronicBook",
                    "path": "super:ElectronicBook",
                    "preNodes": [],
                    "postNodes": []
                }
            ]
        });
    });

    it("deleteBookStore", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(BOOK_STORE), entityManager, 2, ctx);
        expect(deleteNode.toJSON()).toEqual({
            "query": false,
            "restart": false,
            "entity": "BookStore",
            "preNodes": [
                {
                    "query": false,
                    "restart": false,
                    "entity": "Book",
                    "path": "←Book.storeId",
                    "preNodes": [
                        {
                            "query": false,
                            "restart": false,
                            "entity": "PaperBook",
                            "path": "derived:PaperBook",
                            "preNodes": [],
                            "postNodes": []
                        },
                        {
                            "query": false,
                            "restart": false,
                            "entity": "PdfElectronicBook",
                            "path": "derived:PdfElectronicBook",
                            "preNodes": [],
                            "postNodes": []
                        },
                        {
                            "query": false,
                            "restart": false,
                            "entity": "ElectronicBook",
                            "path": "derived:ElectronicBook",
                            "preNodes": [],
                            "postNodes": []
                        },
                        {
                            "query": false,
                            "restart": false,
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
        const deleteNode = await createDeleteNode(spi.Entity.of(TREE_NODE), entityManager, 2, ctx);
        expect(deleteNode.toJSON()).toEqual({
            "query": false,
            "restart": false,
            "entity": "TreeNode",
            "preNodes": [
                {
                    "query": false,
                    "restart": false,
                    "entity": "Category",
                    "path": "derived:Category",
                    "preNodes": [],
                    "postNodes": []
                },
                {
                    "query": false,
                    "restart": false,
                    "entity": "Item",
                    "path": "derived:Item",
                    "preNodes": [
                        {
                            "query": false,
                            "restart": false,
                            "entity": "MiddleTable(Item.tags)",
                            "path": "←MiddleTable(Item.tags).sourceId",
                            "preNodes": [],
                            "postNodes": []
                        }
                    ],
                    "postNodes": []
                },
                {
                    "query": false,
                    "restart": false,
                    "entity": "TreeNode",
                    "path": "←TreeNode.parentNodeId",
                    "preNodes": [
                        {
                            "query": false,
                            "restart": false,
                            "entity": "Category",
                            "path": "derived:Category",
                            "preNodes": [],
                            "postNodes": []
                        },
                        {
                            "query": true,
                            "restart": false,
                            "entity": "Item",
                            "path": "derived:Item",
                            "preNodes": [
                                {
                                    "query": false,
                                    "restart": true,
                                    "entity": "MiddleTable(Item.tags)",
                                    "path": "←MiddleTable(Item.tags).sourceId",
                                    "preNodes": [],
                                    "postNodes": []
                                }
                            ],
                            "postNodes": []
                        },
                        {
                            "query": true,
                            "restart": false,
                            "entity": "TreeNode",
                            "path": "←TreeNode.parentNodeId",
                            "preNodes": [
                                {
                                    "query": false,
                                    "restart": true,
                                    "entity": "Category",
                                    "path": "derived:Category",
                                    "preNodes": [],
                                    "postNodes": []
                                },
                                {
                                    "query": false,
                                    "restart": true,
                                    "entity": "Item",
                                    "path": "derived:Item",
                                    "preNodes": [],
                                    "postNodes": []
                                },
                                {
                                    "query": false,
                                    "restart": true,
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