import { __AllModelMembers, __Extends, __TableMembers } from "@/schema/model_internal_types";
import { describe, it, expectTypeOf } from "vitest";
import { BOOK, ELECTRONIC_BOOK, PAPER_BOOK, PDF_ELECTRONIC_BOOK, PHYSICAL_BOOK_STORE, TREE_NODE } from "../model/model";

describe("InheritanceTest", () => {
    
    it("typeTest", () => {
        expectTypeOf<
            __Extends<typeof TREE_NODE, typeof TREE_NODE>
        >().toEqualTypeOf<true>();

        expectTypeOf<
            __Extends<typeof PAPER_BOOK, typeof BOOK>
        >().toEqualTypeOf<true>();
        expectTypeOf<
            __Extends<typeof BOOK, typeof PAPER_BOOK>
        >().toEqualTypeOf<false>();

        expectTypeOf<
            __Extends<typeof ELECTRONIC_BOOK, typeof BOOK>
        >().toEqualTypeOf<true>();
        expectTypeOf<
            __Extends<typeof BOOK, typeof ELECTRONIC_BOOK>
        >().toEqualTypeOf<false>();

        expectTypeOf<
            __Extends<typeof PDF_ELECTRONIC_BOOK, typeof ELECTRONIC_BOOK>
        >().toEqualTypeOf<true>();
        expectTypeOf<
            __Extends<typeof ELECTRONIC_BOOK, typeof PDF_ELECTRONIC_BOOK>
        >().toEqualTypeOf<false>();

        expectTypeOf<
            __Extends<typeof PDF_ELECTRONIC_BOOK, typeof BOOK>
        >().toEqualTypeOf<true>();
        expectTypeOf<
            __Extends<typeof BOOK, typeof PDF_ELECTRONIC_BOOK>
        >().toEqualTypeOf<false>();
    });

    it("sharedTableTest", () => {
        expectTypeOf<keyof __AllModelMembers<typeof PHYSICAL_BOOK_STORE>>().toEqualTypeOf<
            "id" | "name" | "version" | "books" | "bookNames" | "newestBooks" | "specifiedBooks"
            | "city" | "street" | "tags"
        >();
        expectTypeOf<keyof __TableMembers<typeof PHYSICAL_BOOK_STORE>>().toEqualTypeOf<
            "id" | "name" | "version" | "books" | "bookNames" | "newestBooks" | "specifiedBooks"
            | "city" | "street" | "tags"
        >();
    });

    it("individualTest", () => {
        expectTypeOf<keyof __AllModelMembers<typeof PAPER_BOOK>>().toEqualTypeOf<
            "id" | "name" | "edition" | "price" | "store" | "authors" | "authorCount"
            | "size" | "area"
        >();
        expectTypeOf<keyof __TableMembers<typeof PAPER_BOOK>>().toEqualTypeOf<
            "id"
            | "size" | "area"
        >();
    });
});