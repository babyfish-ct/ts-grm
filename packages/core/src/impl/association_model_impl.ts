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

import { AssociationModel } from "@/dsl/association";
import { __OptionalModelKey } from "@/schema/model_internal_types";
import { Entity } from "./entity";
import { EntityProp } from "./entity_prop";
import { AssociationEntity } from "./association_entity";
import { makeErr } from "@/error/util";
import { __JoinPolicyType } from "@/dsl/table_internal_types";
import { AnyModel } from "@/schema/model";

export class AssociationModelImpl<
    TSourceModel extends AnyModel,
    TSourceKey extends __OptionalModelKey<TSourceModel>,
    TTargetModel extends AnyModel,
    TTargetKey extends __OptionalModelKey<TTargetModel>,
> implements AssociationModel<TSourceModel, TSourceKey, TTargetModel, TTargetKey> {

    __type(): {
        readonly associationModel: [
            TSourceModel, 
            TSourceKey, 
            TTargetModel, 
            TTargetKey
        ] | true;
    } {
        return { associationModel: true };
    }

    readonly sourceEntity: Entity;

    readonly sourceKeyProp: EntityProp;

    readonly targetEntity: Entity;

    readonly targetKeyProp: EntityProp;

    private readonly _originalProp: EntityProp;

    private readonly _isInverse: boolean;

    private _inversedModel: AssociationModelImpl<
        TTargetModel, TTargetKey, TSourceModel, TSourceKey
    > | undefined;

    constructor(
        prop: EntityProp,
        inverse: boolean
    ) {
        if (inverse) {
            this.sourceEntity = prop.targetEntity!;
            this.targetEntity =  prop.declaringEntity;
            this.sourceKeyProp = prop.targetKeyProp!;
            this.targetKeyProp = prop.thisKeyProp ?? makeErr(
                `Cannot create association model for "${
                    prop.toString()
                }" because it is not based on middle table`
            );
            if (prop.oppositeProp != null) {
                this._originalProp = prop.oppositeProp;
                this._isInverse = false;
            } else {
                this._originalProp = prop;
                this._isInverse = true;
            }
        } else {
            this.sourceEntity = prop.declaringEntity;
            this.targetEntity =  prop.targetEntity!;
            this.sourceKeyProp = prop.thisKeyProp ?? makeErr(
                `Cannot create association model for "${
                    prop.toString()
                }" because it is not based on middle table`
            );
            this.targetKeyProp = prop.targetKeyProp!;
            this._originalProp = prop;
            this._isInverse = false;
        }
    }

    toEntity(): AssociationEntity {
        if (this._isInverse) {
            return this._originalProp.targetEntity!.inverseAssociation(
                this._originalProp.declaringEntity, 
                this._originalProp.name
            );
        }
        return this._originalProp.declaringEntity.association(this._originalProp.name);
    }

    get inversedModel(): AssociationModel<
        TTargetModel, TTargetKey, TSourceModel, TSourceKey
    > {
        let inversed = this._inversedModel;
        if (inversed == null) {
            this._inversedModel = inversed = new AssociationModelImpl(this._originalProp, !this._isInverse);
            inversed._inversedModel = this;
        }
        return inversed;
    }
}