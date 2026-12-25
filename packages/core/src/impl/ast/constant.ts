/*
 * ts-grm is a pure TypeScript database ORM built on type-level programming.
 * 
 * Design principles:
 * - Zero code generation, pure TypeScript type inference
 * - No entity object instantiation — maps database rows directly to DTOs
 * - No runtime reflection — performance on par with handwritten SQL
 * - Full type safety, full SQL features
 * - Like GraphQL, clients can query exact shape of data they need
 * - Like the inversed GraphQL, clients can save exact shape of data they need
 * 
 * @author 陈涛 (Chen Tao)
 */

import { ExplicitDataType } from "../explicit";
import { AbstractExpr } from "./expr";
import { ValueExprContract } from "./literal";
import { AbstractNumExpr } from "./num_expr";
import { Visitor } from "./visitor";
import { ArgumentError } from "@/error/common";
import { EntityProp } from "../entity_prop";
import { AssociationProp } from "../association_entity";

export class ConstantExpr extends AbstractNumExpr<number> implements ValueExprContract {

    constructor(
        readonly value: number
    ) {
        super();
    }

    get isConstant(): true {
        return true;
    }

    override get isValueExpr(): true {
        return true;
    }

    accept(visitor: Visitor): void {
        visitor.visitConstant(this.value);
    }

    get explicitDataType(): ExplicitDataType {
        return ExplicitDataType.INTEGER;
    }
}

export class NullConstantExpr extends AbstractExpr<any> implements ValueExprContract {

    private readonly _explicitDataType: ExplicitDataType;

    constructor(
        metadta: "BOOL" | "INTEGER" | "FLOAT" | "DATETIME" | "STRING" | EntityProp | AssociationProp
    ) {
        super();
        switch (metadta) {
            case "BOOL":
                this._explicitDataType = ExplicitDataType.BOOL;
                break;
            case "STRING":
                this._explicitDataType = ExplicitDataType.STRING;
                break;
            case "INTEGER":
                this._explicitDataType = ExplicitDataType.INTEGER;
                break;
            case "FLOAT":
                this._explicitDataType = ExplicitDataType.FLOAT;
                break;
            case "DATETIME":
                this._explicitDataType = ExplicitDataType.DATETIME;
                break;
            default:
                const type = metadta.explicitDataType;
                if (type === null) {
                    throw new ArgumentError(`"${metadta.toString()}" is not scalar property`);
                }
                this._explicitDataType = type;
                break;
        }
    }

    get value(): any {
        return null;
    }

    get isConstant(): true {
        return true;
    }

    override get isValueExpr(): true {
        return true;
    }

    accept(visitor: Visitor): void {
        visitor.visitNull();
    }

    get explicitDataType(): ExplicitDataType {
        return this._explicitDataType;
    }
}