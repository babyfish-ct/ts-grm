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

import { __MutatedMembers, __MutatedValue, AnyAssociationModel, AnyModel, dsl, err, MutableUpdate, Predicate, spi } from "@ts-grm/core";
import { entityOf } from "./insert_impl";

export class MutableUpdateImpl<TModel extends AnyModel | AnyAssociationModel> 
implements MutableUpdate<TModel> {

    private readonly _entity: spi.Entity | spi.AssociationEntity;

    private readonly _bindings: Array<spi.Binding> = [];

    wherePred: Predicate | undefined = undefined;

    constructor(
        model: TModel
    ) {
        this._entity = entityOf(model);
    }

    set<
        TKey extends keyof __MutatedMembers<TModel>
    >(
        key: TKey,
        value: __MutatedValue<__MutatedMembers<TModel>[TKey]>
    ): this {
        const prop = this._entity.expandedPropMap.get(key as string);
        if (prop == null) {
            throw new err.ArgumentError(
                `There is not property "${key as string}" in entity "${this._entity.toString()}"`
            );
        }
        if (this._entity instanceof spi.Entity && (prop.declaringEntity as any).tableEntity !== this._entity.tableEntity) {
            throw new err.ArgumentError(
                `Illegal updatable property "${
                    prop.toString()
                }", its declaring table is does not match the table of "${
                    this._entity.name
                }"`
            );
        }
        if (prop.scalarType == null) {
            throw new err.ArgumentError(`Illegal updatable property "${prop.toString()}", it is not scalar property`);
        }
        const valueExpr = value instanceof spi.AbstractExpr
            ? value
            : value != null
                ? dsl.literal(value) as spi.AbstractExpr<any>
                : dsl.nullConstant(prop) as spi.AbstractExpr<any>;
        this._bindings.push({prop, valueExpr});
        return this;
    }

    where(
        ...predicates: ReadonlyArray<Predicate | null | undefined>
    ): this {
        if (predicates.length === 0) {
            return this;
        }
        if (this.wherePred == null) {
            this.wherePred = dsl.and(...predicates);
        } else {
            this.wherePred = dsl.and(...[this.wherePred, ...predicates]); 
        }
        return this;
    }

    get bindings(): ReadonlyArray<spi.Binding> {
        return this._bindings;
    }
}