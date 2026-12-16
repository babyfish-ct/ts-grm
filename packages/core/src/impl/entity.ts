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

import { ModelError, PropError } from "@/error/metadata_error";
import { DISCRIMINATOR_VALUE_MODEL_NAME, AnyModel, UserIdGenerator } from "@/schema/model";
import { EntityProp } from "./entity_prop";
import { AnyModelImpl, ModelImpl, ModelOptions } from "@/impl/model_impl";
import { dedent, makeErr } from "@/error/util";
import { capitalize } from "./util";
import { AbstractEntityTable, createEntityTableClass, EntityTableCtor, JoinOperation } from "./entity_table";
import { ArgumentError, StateError } from "@/error/common";
import { ShadowAnchor } from "./shadow_anchor";
import { __Mutable } from "@/auxiliary_types";
import { AssociationEntity } from "./association_entity";
import { DatabaseStrategy } from "./strategy";
import { __Ctor, __TableOptions } from "@/schema/model_internal_types";
import { __EMPTY_PROP_DEFINITION_DATA, __IdGenerator, __ModifierType, __PropData } from "@/index_internal";
import { ExplicitDataType } from "./explicit";
import { Filter } from "./dto_mapping";
import { ScalarType } from "@/schema/scalar";

export class Entity {

    readonly modifier: __ModifierType;

    readonly superEntity: Entity | undefined;

    readonly idGeneratorSettings: IdGeneratorSettings | undefined;

    private _phase = 0;

    private _idProp: EntityProp | undefined = undefined;

    private _declaredPropMap: ReadonlyMap<string, EntityProp> | undefined = undefined;

    private _allPropMap: ReadonlyMap<string, EntityProp> | undefined = undefined;

    private _expandedPropMap: ReadonlyMap<string, EntityProp> | undefined = undefined;

    private _uniqueConstraintArr: ReadonlyArray<ReadonlyArray<EntityProp>> | undefined = undefined;

    private _associationMap: Map<string, AssociationEntity> | undefined = undefined;

    private _inverseAssociationMap: Map<string, AssociationEntity> | undefined = undefined;

    readonly tableSettings: TableSettings;

    private _tableCtor: EntityTableCtor | undefined;

    readonly ancestors: ReadonlySet<Entity>;

    private _derivedEntities: ReadonlyArray<Entity> | undefined = undefined;

    private _descendants: Set<Entity> | undefined = undefined;

    private _discriminatorValues: ReadonlyArray<string | number> | undefined = undefined;

    private _deletedProps: ReadonlyArray<EntityProp> | undefined = undefined;

    private _deletedFilters: ReadonlyArray<Filter> | undefined = undefined;

    private static _nextIdentity = 0;

    readonly identity : number;

    readonly tableEntity: Entity;

    private _typeMapByDiscriminatorValue: Map<any, Entity> | undefined = undefined;

    private _typeMapByTypeName: Map<string, Entity> | undefined = undefined;

    static of(model: AnyModel): Entity {
        return (model as ModelImpl<any, any, any, any, any, any, any>).toEntity()
    }

    constructor(
        readonly name: string, 
        private readonly _idKey: string | undefined, 
        private readonly _ctor: __Ctor, 
        readonly model: AnyModel,
        private readonly _options: ModelOptions
    ) {
        if (Entity._nextIdentity >= Number.MAX_SAFE_INTEGER) {
            throw new StateError(`The application has run so long`);
        }
        if (!isValidModelName(name)) {
            throw new ModelError(
                name,
                dedent `Must follow PascalCase naming convention:
                "${CAMEL_CASE_REGEX.source}"`
            )
        }
        this.modifier = (model as ModelImpl<any, any, any, any, any, any, any>).modifier;
        const superModel = (model as ModelImpl<any, any, any, any, any, any, any>).superModel;
        if (superModel != null) {
            const superModifier = (superModel as AnyModelImpl).modifier;
            if (superModifier !== "OPEN" && superModifier !== "ABSTRACT" 
                && superModifier !== "OPEN_BY_NUM" && superModifier !== "ABSTRACT_BY_NUM") {
                throw new ModelError(
                    name,
                    dedent `Illegal super model "${
                        (superModel as AnyModelImpl).name
                    }", the super model is nether abstract nor open, 
                    it must be created by "model.abstract" or "model.open"`
                );
            }
        }
        this.superEntity = superModel !== undefined
            ? (superModel as AnyModelImpl).toUnresolvedEntity().resolve(1)
            : undefined;
        this.idGeneratorSettings = 
            this._options.idGenerator == null
                ? undefined
            : this._options.idGenerator === "IDENTITY"
                ? {
                    kind: "IDENTITY",
                    startWith: 1,
                    incrementBy: 1
                }
            : typeof this._options.idGenerator === "function"
                ? {
                    kind: "USER",
                    generator: this._options.idGenerator
                }
            : this._options.idGenerator.kind === "IDENTITY"
                ? {
                    kind: "IDENTITY",
                    startWith: this._options.idGenerator.startWith ?? 1,
                    incrementBy: this._options.idGenerator.incrmentBy ?? 1
                }
            : this._options.idGenerator;
        this.tableSettings = this._createTableSettings(_options);
        this.identity = ++Entity._nextIdentity;
        this.tableEntity = this.tableSettings.sharedTable
            ? this.superEntity!.tableEntity
            : this;
        if (this.superEntity == null) {
            this.ancestors = new Set();
        } else {
            const ancestors = new Set<Entity>();
            ancestors.add(this.superEntity);
            for (const ancestor of this.superEntity.ancestors) {
                ancestors.add(ancestor);
            }
            this.ancestors = ancestors;
        }
    }

    get idKey(): string {
        return this.superEntity?.idKey ?? this._idKey ?? 
            makeErr("Internal bug: cannot get idKey");
    }

    get idProp(): EntityProp {
        this.resolve(1);
        return this._idProp!;
    }

    get declaredPropMap(): ReadonlyMap<string, EntityProp> {
        this.resolve(1)
        return this._declaredPropMap ?? 
            makeErr(`The declaredPropMap of ${this.name} is not initialized`);
    }

    get allPropMap(): ReadonlyMap<string, EntityProp> {
        this.resolve(1);
        return this._allPropMap ?? 
            makeErr(`The allPropMap of ${this.name} is not initialized`);
    }

    get expandedPropMap(): ReadonlyMap<string, EntityProp> {
        this.resolve(2);
        return this._expandedPropMap ?? 
            makeErr(`The expandedPropMap of ${this.name} is not initialized`);
    }

    get uniqueConstraints(): ReadonlyArray<ReadonlyArray<EntityProp>> {
        this.resolve(2);
        return this._uniqueConstraintArr ?? 
            makeErr(`The uniqueConstraintArr of ${this.name} is not initialized`);
    }

    get deletedProps(): ReadonlyArray<EntityProp> {
        let deletedProps = this._deletedProps;
        if (deletedProps == null) {
            const superArr = this.superEntity?.deletedProps;
            let arr: Array<EntityProp> | undefined = undefined;
            for (const prop of this.declaredPropMap.values()) {
                if (prop.scalarBehavior === "DELETED_FLAG") {
                    if (superArr != null && superArr.length !== 0) {
                        throw new PropError(
                            this.name,
                            prop.name,
                            dedent `The property "${
                                prop.name
                            }" cannot be deleted flags because the super entity ${
                                this.superEntity?.name
                            } has defined some properties with deleted flag`
                        );
                    }
                    if (arr == null) {
                        arr = [];
                    }
                    arr.push(prop);
                }
            }
            this._deletedProps = deletedProps = arr ?? [];
        }
        return deletedProps;
    }

    get deletedFilters(): ReadonlyArray<Filter> {
        let deletedFilters = this._deletedFilters;
        if (deletedFilters == null) {
            this._deletedFilters = deletedFilters = this.deletedProps.map(prop => {
                const filter: Filter = (table) => {
                    const expr = table.__expression(prop);
                    return prop.deletedOptions!.undeletedFilter(expr) ?? undefined;
                }
                return filter;
            });
        }
        return deletedFilters;
    }

    association(
        prop: string
    ): AssociationEntity {
        const entityProp = this.prop(prop);
        const mappedByProp = entityProp.mappedByProp;
        if (mappedByProp != null) {
            return entityProp.declaringEntity!.inverseAssociation(entityProp.targetEntity!, mappedByProp.name);
        }
        let associationMap = this._associationMap;
        let associationEntity = associationMap?.get(prop);
        if (associationEntity == null) {
            if (entityProp.storageType !== "MIDDLE_TABLE") {
                throw new ArgumentError(
                    `The prop "${
                        prop.toString()
                    }" must be property based on MiddleTable
                `);
            }
            associationEntity = new AssociationEntity(entityProp, false, ++Entity._nextIdentity);
            if (associationMap == null) {
                this._associationMap = associationMap = new Map<string, AssociationEntity>();
            }
            associationMap.set(prop, associationEntity);
        }
        return associationEntity;
    }

    inverseAssociation(
        parentEntity: Entity,
        toThisProp: string
    ): AssociationEntity {
        const prop = parentEntity.prop(toThisProp);
        const mappedByProp = prop.mappedByProp;
        if (mappedByProp != null) {
            return this.association(mappedByProp.name);
        }
        const key = `${parentEntity.identity}.${toThisProp}`
        let inverseAssociationMap = this._inverseAssociationMap;
        let inverseAssociation = inverseAssociationMap?.get(key);
        if (inverseAssociation != null) {
            return inverseAssociation;
        }
        if (inverseAssociationMap == null) {
            this._inverseAssociationMap = inverseAssociationMap = new Map();
        }
        inverseAssociation = new AssociationEntity(prop, true, ++Entity._nextIdentity);
        inverseAssociationMap.set(key, inverseAssociation);
        return inverseAssociation;
    }

    prop(name: string): EntityProp {
        return this.expandedPropMap.get(name) ?? 
            makeErr(`There is no property "${name}" in the model "${this.name}"`);
    }

    toTableName(strategy: DatabaseStrategy): string {
        return this.tableSettings.explicitName ?? (
            this.tableSettings.sharedTable 
                ? this.superEntity!.toTableName(strategy)
                : strategy.keywordStrategy.quoteIdentifier(
                    strategy.namingStrategy.tableName(this)
                )
        );
    }

    resolve(phase: number): this {
        const max = Math.min(Math.max(0, phase), 2);
        for (let i = this._phase + 1; i <= max; i++) {
            this._resolve(i);
        }
        return this;
    }

    private _resolve(phase: number) {
        this.superEntity?.resolve(phase);
        if (this._phase >= phase) {
            return;
        }

        const oldPhase = this._phase;
        this._phase = phase;
        try {
            switch (phase) {
                case 1:
                    this._declaredPropMap = this._createDeclaredProps();
                    this._idProp = this._findIdProp();
                    this._allPropMap = this._createAllProps();
                    this._expandedPropMap = this._expandProps();
                    break;
                case 2:
                    for (const prop of this.declaredPropMap.values()) {
                        prop.resolve(1);
                    }
                    for (const prop of this.declaredPropMap.values()) {
                        prop.resolve(2);
                    }
                    this._addExpandedReferencedTargetKeyProps();
                    this._uniqueConstraintArr = this._uniqueConstraints();
                    break;
            }
        } catch (err) {
            this._phase = oldPhase;
            throw err;
        }
    }

    private _createDeclaredProps(): ReadonlyMap<string, EntityProp> {
        const declaredPropMap = new Map<string, EntityProp>();
        if (this.modifier != "NONE") {
            let scalarType: ScalarType<any>;
            if (this.modifier === "ABSTRACT_BY_NUM" || this.modifier === "OPEN_BY_NUM") {
                scalarType = ScalarType.I32;
            } else {
                scalarType = ScalarType.str(() => {
                    let length = (this.tableSettings.discriminatorValue as string | undefined)?.length ?? 0;
                    for (const descendant of this.descendants) {
                        length = Math.max(length, (descendant.tableSettings.discriminatorValue as string | undefined)?.length ?? 0);
                    }
                    return length;
                });
            }
            const discriminatorProp = new EntityProp(
                this, 
                "__discriminator", 
                { 
                    ...__EMPTY_PROP_DEFINITION_DATA, 
                    scalarType,
                    scalarBehavior: "EXCLUSIVE",
                    columnName: this.tableSettings.discriminator!.name
                }, 
                undefined
            );
            if (this.superEntity != null) {
                (discriminatorProp as any)._override = true;
            }
            declaredPropMap.set(discriminatorProp.name, discriminatorProp);
        }
        const instance = new this._ctor();
        for (const propName in instance) {
            if (keywords.has(propName)) {
                throw new PropError(
                    this.name,
                    propName,
                    dedent `The name "${propName}" is keyword of DSL table`
                );
            }
            if (!isValidPropName(propName)) {
                throw new PropError(
                    this.name,
                    propName,
                    dedent `Must follow CamelCase naming convention:
                    "${CAMEL_CASE_REGEX.source}"`
                );
            }
            if (declaredPropMap.has(propName)) {
                throw new PropError(
                    this.name,
                    propName,
                    `Another model with the same name and declaring model already exists.`
                );
            }
            declaredPropMap.set(
                propName, 
                new EntityProp(this, propName, instance[propName].__data, undefined)
            );
        }
        this._collectReferenceKeyProps(declaredPropMap);
        if (this.superEntity != null) {
            const tableOptions = this._options.tableOptions as __TableOptions<any, any, "INDIVIDUAL_TABLE">;
            const idMapping = !this.tableSettings.sharedTable 
            && typeof tableOptions === "object"
            && typeof tableOptions.name === "object"
                ? tableOptions.name.idMapping
                : undefined;
            const newIdProp = (this.superEntity._idProp as any)._redirectAsIdProp(this, idMapping);
            declaredPropMap.set(newIdProp.name, newIdProp);
        }
        return declaredPropMap;
    }

    private _collectReferenceKeyProps(map: Map<string, EntityProp>) {
        const newProps: Array<EntityProp> = [];
        for (const prop of map.values()) {
            const referencedTargetKeyPropName = prop.referencedTargetKeyPropName;
            if (referencedTargetKeyPropName == null) {
                continue;
            }
            const newPropName = `${prop.name}${capitalize(referencedTargetKeyPropName)}`
            if (map.has(newPropName)) {
                throw new ModelError(
                    this.name,
                    dedent `The association "${prop.toString()}" has foreign key, 
                    so the associated id property "${newPropName}" 
                    will be defined automatically, you cannot define 
                    "${newPropName}" manually`
                );
            }
            const referenceKeyProp = new EntityProp(this, newPropName, {
                nullity: prop.nullable 
                    ? prop.inputNonNull
                        ? "INPUT_NONNULL"
                        : "NULLABLE"
                    : "NONNULL",
                scalarType: undefined,
                scalarBehavior: undefined,
                explicitDataType: ExplicitDataType.NONE,
                scalarProvider: undefined,
                deletedOptions: undefined,
                props: undefined,
                targetModelRef: undefined,
                associationType: undefined,
                columnName: undefined,
                joinColumns: undefined,
                joinTable: undefined,
                joinEntity: undefined,
                mappedBy: undefined,
                orders: undefined,
                reference: prop.name,
                formulaData: undefined,
                calculatorData: undefined
            }, undefined);
            (referenceKeyProp as any)._setReferenceProp(prop);
            newProps.push(referenceKeyProp);
        }
        for (const prop of newProps) {
            map.set(prop.name, prop);
        }
    }

    private _findIdProp(): EntityProp {
        const idProp = this.declaredPropMap.get(this._idKey ?? this.superEntity!.idProp.name);
        if (idProp === undefined) {
            throw new ModelError(
                this.name,
                dedent`Specify the name of the id attribute as "${this._idKey}", 
                but there is no such attribute.`
            );
        }
        if (idProp.declaringEntity === this) {
            this._validateIdProp(idProp);
        }
        return idProp;
    }

    private _validateIdProp(prop: EntityProp) {
        if (prop.props != null) {
            for (const subProp of prop.props.values()) {
                this._validateIdProp(subProp);
            }
        } else if (prop.scalarBehavior === "DELETED_FLAG") {
            throw new ModelError(
                this.name,
                dedent `The property "${prop.toString()}" cannot be id because it is deleted flags`
            );
        }
    }

    private _createAllProps(): ReadonlyMap<string, EntityProp> {
        if (this.superEntity === undefined) {
            return this.declaredPropMap;
        }
        const allPropMap = new Map<string, EntityProp>(this.superEntity.allPropMap);
        for (const prop of this.declaredPropMap.values()) {
            if (!prop.isOverride) {
                const superProp = this.superEntity.allPropMap.get(prop.name);
                if (superProp !== undefined) {
                    throw new PropError(
                        this.name,
                        prop.name,
                        dedent`A property with the same name has 
                        already been defined in super-entity "${this.superEntity.name}"`
                    );
                }
            }
            allPropMap.set(prop.name, prop);
        }
        return allPropMap;
    }

    private _expandProps(): ReadonlyMap<string, EntityProp> {
        let expendedPropMap: Map<string, EntityProp> | undefined = undefined;
        for (const prop of this.allPropMap.values()) {
            if (prop.props !== undefined) {
                if (expendedPropMap == null) {
                    expendedPropMap = new Map<string, EntityProp>(this.allPropMap);
                }
                for (const [key, value] of prop.flattenScalarProps.entries()) {
                    expendedPropMap.set(`${prop.name}.${key}`, value);
                }
            }
        }
        return expendedPropMap !== undefined ? expendedPropMap : new Map(this.allPropMap);
    }

    private _addExpandedReferencedTargetKeyProps() {
        for (const prop of this.allPropMap.values()) {
            if (prop.associationType != null || prop.referenceProp == null) {
                continue;
            }
            if (prop.props !== undefined) {
                for (const [key, value] of prop.flattenProps.entries()) {
                    const newKey = key === "" ? prop.name : `${prop.name}.${key}`;
                    (this._expandedPropMap as Map<string, EntityProp>).set(newKey, value);
                }
            }
        }
    }

    private _uniqueConstraints(): ReadonlyArray<ReadonlyArray<EntityProp>> {
        const constraints: Array<ReadonlyArray<EntityProp>> = [];
        for (const constraint of this._options.uniqueConstraints) {
            const props: Array<EntityProp> = [];
            for (const propPath of constraint) {
                const prop = this._expandedPropMap?.get(propPath);
                if (prop == null) {
                    throw new ModelError(
                        this.name, 
                        `Illegal property path "${
                            propPath
                        }" in unique constraint, it does not exists`
                    );
                }
                if (prop.referenceProp != null) {
                    throw new ModelError(
                        this.name, 
                        `Illegal property path "${
                            propPath
                        }" in unique constraint, it cannot be associated key, please use "${
                            prop.referenceProp.name
                        }"`
                    );
                }
                if (prop.scalarType == null && prop.referenceKeyProp == null) {
                    throw new ModelError(
                        this.name, 
                        `Illegal property path "${
                            propPath
                        }" in unique constraint, it is neither scalar nor reference based on foreign key`
                    );
                }
                props.push(prop);
            }
            constraints.push(props);
        }
        return constraints;
    }

    get derivedEntities(): ReadonlyArray<Entity> {
        let derivedEntities = this._derivedEntities;
        if (derivedEntities == null) {
            const derivedModels = (this.model as AnyModelImpl).derivedModels;
            if (derivedModels == null) {
                derivedEntities = [];
            } else {
                const arr: Array<Entity> = [];
                for (const derivedModel of derivedModels) {
                    arr.push(Entity.of(derivedModel));
                }
                derivedEntities = arr;
            }
            this._derivedEntities = derivedEntities;
        }
        return derivedEntities;
    }

    get descendants(): ReadonlySet<Entity> {
        let descendants = this._descendants;
        if (descendants == null) {
            descendants = new Set();
            const derivedModels = (this.model as AnyModelImpl).derivedModels;
            if (derivedModels != null) {
                for (const derivedModel of derivedModels) {
                    const derivedEntity = Entity.of(derivedModel);
                    descendants.add(derivedEntity);
                    for (const deeperDerivedEntity of derivedEntity.descendants) {
                        descendants.add(deeperDerivedEntity);
                    }
                }
            }
            this._descendants = descendants;
        }
        return descendants;
    }

    get discriminatorValues(): ReadonlyArray<string | number> {
        let discriminatorValues = this._discriminatorValues;
        if (discriminatorValues != null) {
            return discriminatorValues;
        }
        const arr: Array<string | number> = [];
        if (this.tableSettings.discriminatorValue != null) {
            arr.push(this.tableSettings.discriminatorValue);
        }
        for (const descendant of this.descendants) {
            if (descendant.tableSettings.discriminatorValue != null) {
                arr.push(descendant.tableSettings.discriminatorValue);
            }
        }
        this._discriminatorValues = discriminatorValues = arr;
        return discriminatorValues;
    }

    table(options: JoinOperation | ShadowAnchor | AbstractEntityTable | undefined): AbstractEntityTable {
        return new (this.tableClass())(this, options);
    }

    tableClass(): EntityTableCtor {
        let ctor = this._tableCtor;
        if (ctor == null) {
            this._tableCtor = ctor = createEntityTableClass(this);
        }
        return ctor;
    }

    toString(): string {
        return this.name;
    }

    toJSON(): any {
        return {
            entity: true,
            name: this.name
        }
    }

    private _createTableSettings(
        options: ModelOptions
    ): TableSettings {
        const tableOptions = options.tableOptions;
        if (this.superEntity != null) {
            if (this.superEntity.tableSettings.discriminator == null) {
                throw new ModelError(
                    this.superEntity.name,
                    dedent `the "discriminator" of table options must be specified 
                    because there is a derived model "${this.name}"`  
                );
            }
            if (typeof tableOptions !== "object") {
                throw new ModelError(
                    this.name,
                    dedent `the table options must be specified as object
                    because there is a super model "${this.superEntity.name}"`  
                );
            }
        }
        
        const settings: __Mutable<TableSettings> = {
            superSettings: this.superEntity?.tableSettings,
            explicitName: undefined,
            sharedTable: false,
            discriminatorValue: undefined,
            discriminator: undefined
        };
        if (tableOptions == null) {
            return settings;
        }
        if (typeof tableOptions === "string") {
            settings.explicitName = tableOptions != "" ? tableOptions : undefined;
            return settings;
        }

        if (options.sharedTable) {
            settings.sharedTable = true;
        } else if (tableOptions != null) {
            const tops = tableOptions as __TableOptions<any, any, "INDIVIDUAL_TABLE">;
            if (tops.name != null) {
                settings.explicitName = 
                    typeof tops.name === "string"
                        ? tops.name != "" ? tops.name : undefined
                        : tops.name!.value != "" ? tops.name!.value : undefined;
            }
        }
        const moreInfoOptions = tableOptions as __TableOptions<AnyModel | never, "OPEN", any>;
        if (typeof moreInfoOptions !== "string" && moreInfoOptions.discriminator != null) {
            const type = this.modifier === "OPEN_BY_NUM" || this.modifier === "ABSTRACT_BY_NUM"
                ? "number"
                : "string";
            if (this.superEntity != null && type !== this.superEntity.tableSettings.discriminator!.type) {
                throw new ModelError(
                    this.name,
                    dedent `the "discriminator.type" of table options must be specified 
                    as "${type}" but the "discriminator.type" of the super model 
                    "${this.superEntity.name}" is 
                    "${this.superEntity.tableSettings.discriminator?.type}".`  
                );
            }
            let name = moreInfoOptions.discriminator;
            if (name == null || name === "") {
                if (this.superEntity == null) {
                    throw new ModelError(
                        this.name,
                        dedent `the "discriminator.name" of table options must be specified 
                        as non-empty text because there is super model".`  
                    );
                }
                name = this.superEntity.tableSettings.discriminator!.name;
            }
            settings.discriminator = { name, type };
        }

        let discriminatorValue = typeof tableOptions === "string"
            ? null
            : moreInfoOptions.discriminatorValue;
        if (this.modifier === "ABSTRACT") {
            if (discriminatorValue != null) {
                throw new ModelError(
                    this.name,
                    dedent `the "discriminatorValue" of table options cannot be specified 
                    because the current model is abstract"` 
                );    
            }
        } else {
            if (discriminatorValue == null || discriminatorValue === "") {
                throw new ModelError(
                    this.name,
                    dedent `the "discriminatorValue" of table options must be specified 
                    because the current model requires polymorphism and ist not abstract"` 
                );
            }
            if (discriminatorValue === DISCRIMINATOR_VALUE_MODEL_NAME) {
                discriminatorValue = this.name;
            }
            const discriminatorType = settings.discriminator?.type 
                ?? this.superEntity?._discriminiatorType()
                ?? "string"; 
            if (typeof discriminatorValue !== discriminatorType) {
                throw new ModelError(
                    this.name,
                    dedent `the "discriminatorValue" of table options is specified 
                    as ${
                        typeof discriminatorValue === "string"
                            ? `"${discriminatorValue}"`
                            : discriminatorValue
                    } but the "discriminator.type" is "${discriminatorType}"`  
                );
            }
            settings.discriminatorValue = discriminatorValue;
        }
        return settings;
    }

    private _discriminiatorType(): "string" | "number" {
        return this.tableSettings.discriminator?.type 
            ?? this.superEntity?._discriminiatorType()
            ?? "string";
    }

    findByDiscriminatorValue(value: any): Entity {
        let typeMap = this._typeMapByDiscriminatorValue;
        if (typeMap == null) {
            typeMap = new Map();
            for (const ancestor of this.ancestors) {
                const discriminatorValue = ancestor.tableSettings.discriminatorValue;
                if (discriminatorValue != null) {
                    typeMap.set(discriminatorValue, ancestor);
                }
            }
            typeMap.set(this.tableSettings.discriminatorValue ?? this.name, this);
            for (const descendant of this.descendants) {
                const discriminatorValue = descendant.tableSettings.discriminatorValue;
                if (discriminatorValue != null) {
                    typeMap.set(discriminatorValue, descendant);
                }
            }
            this._typeMapByDiscriminatorValue = typeMap;
        }
        const entity = typeMap.get(value);
        if (entity == null) {
            throw new ArgumentError(`Illegal discriminator value: ${value}`);
        }
        return entity;
    }

    findByTypeName(name: string): Entity {
        let typeMap = this._typeMapByTypeName;
        if (typeMap == null) {
            typeMap = new Map();
            for (const ancestor of this.ancestors) {
                typeMap.set(ancestor.name, ancestor);
            }
            typeMap.set(this.name, this);
            for (const descendant of this.descendants) {
                typeMap.set(descendant.name, descendant);
            }
            this._typeMapByTypeName = typeMap;
        }
        const entity = typeMap.get(name)
        if (entity == null) {
            throw new ArgumentError(`Illegal type name: ${name}`);
        }
        return entity;
    }

    isAssignableFrom(derivedEntity: Entity): boolean {
        return this === derivedEntity || derivedEntity.ancestors.has(this);
    }
}

export interface TableSettings {
    readonly superSettings: TableSettings | undefined;
    readonly explicitName: string | undefined;
    readonly sharedTable: boolean;
    readonly discriminator: {
        readonly name: string;
        readonly type: "string" | "number"
    } | undefined;
    readonly discriminatorValue: string | number | undefined;
};

export type IdGeneratorSettings = 
    IdentitySettings | {
        readonly kind: "SEQUENCE";
        readonly sequenceName: string;
    } | {
        readonly kind: "USER";
        readonly generator: UserIdGenerator<any>;
    };

export interface IdentitySettings {
    readonly kind: "IDENTITY";
    readonly startWith: number;
    readonly incrementBy: number;
}

const PASCAL_CASE_REGEX = /^[A-Z][A-Za-z\d]*$/;
function isValidModelName(name: string): boolean {
  return typeof name === 'string' && 
         name.length > 0 && 
         PASCAL_CASE_REGEX.test(name);
}

const CAMEL_CASE_REGEX = /^[a-z][A-Za-z\d]*$/;
function isValidPropName(name: string): boolean {
    return typeof name === 'string' && 
         name.length > 0 && 
         CAMEL_CASE_REGEX.test(name);
}

const keywords = new Set<string>([
    "join",
    "fetch",
    "as",
    "is",
    "match",
    "none",
    "noneIf",
    "some",
    "someIf",
    "every",
    "count",
]);
