import { describe, it } from "vitest";
import { useSqliteClient } from "../../utils";
import { createDeleteNode } from "@/impl/mutation_executor/delete_node";
import { spi } from "@ts-grm/core";
import { AUTHOR, BOOK, PDF_ELECTRONIC_BOOK, TREE_NODE } from "../../model/model";

describe("DeleteNodeTest", () => {

    const entityManager = useSqliteClient(true).options.entityManager;

    it("deleteAuthor", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(AUTHOR), entityManager, 3);
        console.log(JSON.stringify(deleteNode, null, 4));
    });

    it("deleteBook", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(BOOK), entityManager, 3);
        console.log(JSON.stringify(deleteNode, null, 4));
    });

    it("deletePdfElectronicBook", async () => {
        const deleteNode = await createDeleteNode(spi.Entity.of(PDF_ELECTRONIC_BOOK), entityManager, 3);
        console.log(JSON.stringify(deleteNode, null, 4));
    });

    it("deleteTreeNode", async() => {
        const deleteNode = await createDeleteNode(spi.Entity.of(TREE_NODE), entityManager, 3);
        console.log(JSON.stringify(deleteNode, null, 4));
    });
});