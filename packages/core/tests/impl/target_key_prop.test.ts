import { AssociationEntity, Entity } from "@/impl";
import { describe, expect, it } from "vitest";
import { ORDER, ORDER_ITEM, TAG } from "../model/model";
import { dsl } from "@/dsl";

describe("TargetKeyPropTest", () => {

    it("entity", async() => {
        const orderItem = Entity.of(ORDER_ITEM);
        const order = Entity.of(ORDER);
        expect(
            orderItem.prop("orderId")?.targetKeyProp
        ).toBe(
            order.prop("id")
        );
        expect(
            orderItem.prop("orderId.x")?.targetKeyProp
        ).toBe(
            order.prop("id.x")
        );
        expect(
            orderItem.prop("orderId.y.a")?.targetKeyProp
        ).toBe(
            order.prop("id.y.a")
        );
        expect(
            orderItem.prop("orderId.y.b")?.targetKeyProp
        ).toBe(
            order.prop("id.y.b")
        );
    });

    it("association", async () => {
        const assocaition = AssociationEntity.of(
            dsl.associationModel(ORDER, "tags")
        );
        const order = Entity.of(ORDER);
        const tag = Entity.of(TAG);
        expect(
            assocaition.prop("sourceId")?.targetKeyProp
        ).toBe(
            order.prop("id")
        );
        expect(
            assocaition.prop("sourceId.x")?.targetKeyProp
        ).toBe(
            order.prop("id.x")
        );
        expect(
            assocaition.prop("sourceId.y.a")?.targetKeyProp
        ).toBe(
            order.prop("id.y.a")
        );
        expect(
            assocaition.prop("sourceId.y.b")?.targetKeyProp
        ).toBe(
            order.prop("id.y.b")
        );
        expect(
            assocaition.prop("targetId")?.targetKeyProp
        ).toBe(
            tag.prop("id")
        );
        expect(
            assocaition.prop("targetId.low")?.targetKeyProp
        ).toBe(
            tag.prop("id.low")
        );
        expect(
            assocaition.prop("targetId.high")?.targetKeyProp
        ).toBe(
            tag.prop("id.high")
        );
    });
});