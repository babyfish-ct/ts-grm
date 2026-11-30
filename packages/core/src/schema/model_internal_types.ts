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

import { __FlattenMembers, __NormalizeOptions } from "@/auxiliary_types";
import { DatabaseIdentifier } from "./database_identifier";
import { __AssociatedPropContract, __AssociationType, __EmbeddedPropContract, __I64PropContract, __ManyToManyPropContract, __ManyToOnePropContract, __OneToOnePropContract, __ScalarPropContract } from "./prop_internal_types";
import { AnyModel, DISCRIMINATOR_VALUE_MODEL_NAME, Model, UserIdGenerator } from "./model";

export interface __SimplestModelCreator<TModifier extends __ModifierType> {

    <
        TName extends string, 
        TIdKey extends keyof __CtorMembers<TCtor> & string,
        TCtor extends __Ctor
    >(
        name: TName,
        idKey: TIdKey,
        ctor: TCtor,
        configurator?: (ctx: __RootModelContext<TIdKey, TCtor, TModifier>) => void
    ): Model<
        TName, 
        TIdKey, 
        TCtor, 
        __Decl<TName, TCtor, never>, 
        __Decl<TName, TCtor, never>, 
        never, 
        TModifier
    >;
}

export interface __ModelCreator
extends __SimplestModelCreator<"NONE">, __ExtendableModelCreator<"NONE"> {

    readonly abstract: __AbstractModelCreator<"ABSTRACT">;

    readonly open: __OpenModelCreator<"OPEN">;
};

export interface __AbstractModelCreator<
    TModifier extends "ABSTRACT" | "ABSTRACT_BY_NUM"
> extends __SimplestModelCreator<TModifier>, __ExtendableModelCreator<TModifier> {

    discriminatedBy<TBy extends "STRING" | "NUMBER">(
        by: TBy
    ): __SimplestModelCreator<
        TBy extends "NUMBER" ? "ABSTRACT_BY_NUM" : "ABSTRACT"
    >;
}

export interface __OpenModelCreator<
    TModifier extends "OPEN" | "OPEN_BY_NUM"
> extends __SimplestModelCreator<TModifier>, __ExtendableModelCreator<TModifier> {

    discriminatedBy<TBy extends "STRING" | "NUMBER">(
        by: TBy
    ): __SimplestModelCreator<
        TBy extends "NUMBER" ? "OPEN_BY_NUM" : "OPEN"
    >;
}

export interface __ExtendableModelCreator<
    TModifier extends __ModifierType
>extends __SimplestModelCreator<TModifier> {
    
    extends<
        TSuperModel extends Model<any, any, any, any, any, any, "OPEN" | "ABSTRACT_BY_NUM" | "OPEN_BY_NUM" | "ABSTRACT">,
        TInheritanceType extends __InheritanceType = "INDIVIDUAL_TABLE"
    >(
        superModel: TSuperModel,
        ineritanceType?: TInheritanceType
    ): __InheritedModelCreator<
        TSuperModel, 
        TSuperModel extends Model<any, any, any, any, any, any, infer SuperModifier>
            ? TModifier extends "ABSTRACT" | "ABSTRACT_BY_NUM"
                ? SuperModifier extends "OPEN_BY_NUM" | "ABSTRACT_BY_NUM"
                    ? "ABSTRACT_BY_NUM"
                    : "ABSTRACT"
            : TModifier extends "OPEN" | "OPEN_BY_NUM"
                ? SuperModifier extends "OPEN_BY_NUM" | "ABSTRACT_BY_NUM"
                    ? "OPEN_BY_NUM"
                    : "OPEN"
            : TModifier
        : TModifier,
        TInheritanceType
    >;
}

export interface __InheritedModelCreator<
    TSuperModel extends AnyModel,
    TModifier extends __ModifierType,
    TInheritanceType extends __InheritanceType
> {
    
    <
        TName extends string, 
        TCtor extends __Ctor
    >(
        name: __OtherString<TName, __ModelName<TSuperModel> | __ModelSuperNames<TSuperModel>>,
        ctor: TCtor,
        configurator?: (ctx: __ModelContext<__ModelIdKey<TSuperModel>, TCtor, TSuperModel, TModifier, TInheritanceType>) => void
    ): Model<
        TName, 
        __ModelIdKey<TSuperModel>, 
        TCtor, 
        __MakeAllModelMembers<TName, TCtor, TSuperModel>,
        __MakeTableMembers<TName, TCtor, TSuperModel, TInheritanceType>,
        __ModelName<TSuperModel> | __ModelSuperNames<TSuperModel>,
        TModifier
    >;
};

export type __OtherString<T extends string, X extends string> =
    T extends X
        ? never
        : T;

export interface __ModelContext<
    TIdKey extends string, 
    TCtor extends __Ctor, 
    TSuperModel extends AnyModel | never,
    TModifier extends __ModifierType,
    TInheritanceType extends __InheritanceType
> {
    
    __type(): { modelContext: TCtor | true };

    table(options: __TableOptions<TSuperModel, TModifier, TInheritanceType>): this;

    unique(...paths : __UniqueKeys<TIdKey, __CtorMembers<TCtor>>[]): this;
}

export interface __RootModelContext<
    TIdKey extends string, 
    TCtor extends __Ctor,
    TModifier extends __ModifierType
> extends __ModelContext<TIdKey, TCtor, never, TModifier, "INDIVIDUAL_TABLE"> {

    __type(): { modelContext: TCtor | true; rootModelContext: true };

    id(idGenerator: __IdGenerator<__CtorMembers<TCtor>[TIdKey]>): this;
}

export interface __Ctor {
    new (): any;
    readonly prototype: {
        readonly [key: string]: any 
    };
}

export type __ModelName<TModel extends AnyModel> =
    TModel extends Model<infer TName, any, any, any, any, any, any>
        ? TName
        : never;

export type __ModelIdKey<TModel extends AnyModel> =
    TModel extends Model<any, infer IdKey, any, any, any, any, any>
        ? IdKey
        : never;

export type __ModelSuperNames<TModel extends AnyModel> =
    TModel extends Model<any, any, any, any, any, infer TSuperNames, any>
        ? TSuperNames
        : never;

export type __ModelCtor<TModel extends AnyModel> =
    TModel extends Model<any, any, infer Ctor, any, any, any, any>
        ? Ctor
        : never;

export type __DeclaredModelMembers<TModel extends AnyModel> =
    TModel extends Model<any, any, infer Ctor, any, any, any, any>
        ? __CtorMembers<Ctor>
        : never;

export type __AllModelMembers<TModel extends AnyModel> =
    TModel extends Model<any, any, any, infer AllMembers, any, any, any>
        ? AllMembers
        : never;

export type __TableMembers<TModel extends AnyModel> =
    TModel extends Model<any, any, any, any, infer TableMembers, any, any>
        ? TableMembers
        : never;

export type __DeclaringModelName<TProp> =
    TProp extends __DeclaringArware<infer DeclaringModelName, any>
        ? DeclaringModelName
        : never;

export type __SuperDeclaringModelNames<TProp> =
    TProp extends __DeclaringArware<any, infer SuperDeclaringModelNames>
        ? SuperDeclaringModelNames
        : never;

export type __MakeAllModelMembers<TName extends string, TCtor extends __Ctor, TSuperModel extends AnyModel | never> =
    TSuperModel extends Model<any, any, any, infer SuperMembers, any, infer SuperNames, any>
        ? __All<
            SuperMembers, 
            __Decl<TName, TCtor, SuperNames>
        >
        : __Decl<TName, TCtor, never>;

export type __MakeTableMembers<TName extends string, TCtor extends __Ctor, TSuperModel extends AnyModel | never, TInheritanceType extends __InheritanceType> =
    TSuperModel extends Model<any, infer SuperIdKey, any, any, infer SuperMembers, infer SuperNames, any>
        ? TInheritanceType extends "SHARED_TABLE"
            ? __All<
                SuperMembers, 
                __Decl<TName, TCtor, SuperNames>
            >
            : __All<
                { readonly [K in SuperIdKey]: SuperMembers[K & keyof SuperMembers] },
                __Decl<TName, TCtor, never>
            >
        : __Decl<TName, TCtor, never>;

export type __Decl<TName extends string, TCtor extends __Ctor, TSuperModelNames extends string | never> =
    { 
        readonly [K in keyof __CtorMembers<TCtor>]: 
            __MakeDeclaringArware<
                __CtorMembers<TCtor>[K],
                TName, 
                TSuperModelNames
            >
    };

export type __MakeDeclaringArware<
    TProp, 
    TDeclaring extends string, 
    TSuperDeclaringModelNames extends string | never
> =
    TProp extends __EmbeddedPropContract<infer Props, infer Nullity, infer FlattenProps>
        ? __EmbeddedPropContract<
            {
                readonly [K in keyof Props]: __MakeDeclaringArware<
                    Props[K], 
                    TDeclaring, 
                    TSuperDeclaringModelNames
                >
            },
            Nullity,
            FlattenProps
        > & __DeclaringArware<TDeclaring, TSuperDeclaringModelNames>
        : TProp & __DeclaringArware<TDeclaring, TSuperDeclaringModelNames>;

type __All<Map1, Map2> = 
    {
        [K in keyof Map1 | keyof Map2]: K extends keyof Map1 
            ? Map1[K] 
            : K extends keyof Map2 
                ? Map2[K] 
                : never;
    };

export type __CtorMembers<TCtor extends __Ctor> =
    TCtor["prototype"];

export interface __DeclaringArware<
    TDeclaringModelName extends string,
    TSuperModelNames extends string | never
> {
    readonly declaringModelName: TDeclaringModelName;
    readonly superModelName: TSuperModelNames;
}

export type __OneToOneMappedByKeys<TModel extends AnyModel> =
    TModel extends Model<any, any, infer Ctor, any, any, any, any>
        ? __ExpectedKeysImpl<
            __CtorMembers<Ctor>, 
            __OneToOnePropContract<any, any, "COLUMNS" | "MIDDLE_TABLE", any, any, any>
        > & string :
        never;

export type __OneToManyMappedByKeys<TModel extends AnyModel> =
    TModel extends Model<any, any, infer Ctor, any, any, any, any>
        ? __ExpectedKeysImpl<
            __CtorMembers<Ctor>, 
            __ManyToOnePropContract<any, any, "COLUMNS" | "MIDDLE_TABLE", any, any, any>
        > & string :
        never;

export type __ManyToManyMappedByKeys<TModel extends AnyModel> =
    TModel extends Model<any, any, infer Ctor, any, any, any, any>
        ? __ExpectedKeysImpl<
            __CtorMembers<Ctor>, 
            __ManyToManyPropContract<any, "MIDDLE_TABLE", any, any, any>
        > & string :
        never;

export type __MiddleEntityJoinThisKeys<
    TModel extends AnyModel, 
    TAssociationType extends __AssociationType
> =
    TModel extends Model<any, any, infer TCtor, any, any, any, any>
        ? __ExpectedKeysImpl<
            __CtorMembers<TCtor>, 
            TAssociationType extends "ONE_TO_ONE"
                ? __OneToOnePropContract<any, any, "COLUMNS", any, any, any>
            : TAssociationType extends "ONE_TO_MANY"
                ? __OneToOnePropContract<any, any, "COLUMNS", any, any, any>
            : __ManyToOnePropContract<any, any, "COLUMNS", any, any, any>
        > & string :
        never;

export type __MiddleEntityJoinTargetKeys<
    TMiddleModel extends AnyModel,
    TTargetModel extends AnyModel,
    TAssociationType extends __AssociationType
> = TMiddleModel extends Model<any, any, infer Ctor, any, any, any, any>
        ? __ExpectedKeysImpl<
            __CtorMembers<Ctor>, 
            TAssociationType extends "ONE_TO_ONE"
                ? __OneToOnePropContract<TTargetModel, any, "COLUMNS", any, any, any>
            : TAssociationType extends "MANY_TO_ONE"
                ? __OneToOnePropContract<TTargetModel, any, "COLUMNS", any, any, any>
            : __ManyToOnePropContract<TTargetModel, any, "COLUMNS", any, any, any>
        > & string :
        never;

export type __ExpectedKeysImpl<
    TModelMembers, 
    TExpectedProp extends __AssociatedPropContract<any, any, "COLUMNS" | "MIDDLE_TABLE", any, any, any>
> = 
    TModelMembers extends object 
        ? { 
            [K in keyof TModelMembers]: 
                TModelMembers[K] extends TExpectedProp
                    ? K
                    : never
        }[keyof TModelMembers] :
        never;

export type __CalculatorSourceKeys<
    TModelMembers
> =
    TModelMembers extends object 
    ? { 
        [K in keyof TModelMembers]: 
            TModelMembers[K] extends __ScalarPropContract<any, any, any, any>
                ? K
            : TModelMembers[K] extends __EmbeddedPropContract<any, any, any>
                ? K
            : never
    }[keyof TModelMembers] :
    never;

export type __TableOptions<
    TSuperModel extends AnyModel | never, 
    TModifier extends __ModifierType,
    TInheritanceType extends __InheritanceType
> = 
    [TSuperModel] extends [never]
        ? TModifier extends "NONE"
            ? DatabaseIdentifier<string>
            : __ComplexTableOptions<TSuperModel, TModifier, TInheritanceType>
        : __ComplexTableOptions<TSuperModel, TModifier, TInheritanceType>;

export type __ComplexTableOptions<
    TSuperModel extends AnyModel | never, 
    TModifier extends __ModifierType,
    TInheritanceType extends __InheritanceType
> = __NormalizeOptions<
        (
            TInheritanceType extends "SHARED_TABLE" 
                ? {}
                : [TSuperModel] extends [never]
                    ? {
                        readonly name?: DatabaseIdentifier<string>
                    }
                    : {
                        readonly name?: DatabaseIdentifier<string>
                            | __IdRemappedTable<TSuperModel>;
                    }
        ) & (
            TModifier extends "OPEN_BY_NUM"
                ? { readonly discriminatorValue: number; }
            : TModifier extends "OPEN"
                ? { readonly discriminatorValue?: typeof DISCRIMINATOR_VALUE_MODEL_NAME | string; }
            : [TSuperModel] extends [Model<any, any, any, any, any, any, infer SuperModifier>]
                ? SuperModifier extends "OPEN_BY_NUM" | "ABSTRACT_BY_NUM"
                    ? { readonly discriminatorValue: number; }
                : SuperModifier extends "OPEN" | "ABSTRACT"
                    ? { readonly discriminatorValue?: typeof DISCRIMINATOR_VALUE_MODEL_NAME | string; }
                : {}
            : {}
        ) & (
            TModifier extends "OPEN" | "ABSTRACT" | "OPEN_BY_NUM" | "ABSTRACT_BY_NUM"
                ? { readonly discriminator?: string; }
                : {}
        )
    >;

export type __IdRemappedTable<TSuperModel extends AnyModel | never> = 
    [TSuperModel] extends [never]
        ? never
        : {
            readonly value?: DatabaseIdentifier<string>;
            readonly idMapping?: __AllModelMembers<TSuperModel>[__ModelIdKey<TSuperModel>] extends __EmbeddedPropContract<any, any, infer R>
                ? { readonly [K in keyof R]: DatabaseIdentifier<string> }
                : DatabaseIdentifier<string>
        };

export type __UniqueKeys<
    TIdKey extends string, 
    TMembers extends object
> =
    Exclude<
        __UniqueKeysImpl<__FlattenMembers<TMembers>>, 
        TIdKey
    >;

export type __UniqueKeysImpl<TFlattenCtorMembers> = 
    TFlattenCtorMembers extends object
        ? keyof { 
            [
                K in keyof TFlattenCtorMembers as 
                    TFlattenCtorMembers[K] extends
                        __ScalarPropContract<any, any, "NORMAL", any> 
                        | __OneToOnePropContract<any, any, "COLUMNS", never, any, any>
                        | __ManyToOnePropContract<any, any, "COLUMNS", never, any, any>
                        ? K
                        : never
            ]: never
        }
        : never;

export type __OrderedKeys<TModel extends AnyModel> =
    __OrderedKeysImpl<__FlattenMembers<__AllModelMembers<TModel>>>;

export type __OrderedKeysImpl<TFlattenCtorMembers extends object> = 
    { 
        [K in keyof TFlattenCtorMembers]: 
            TFlattenCtorMembers[K] extends __ScalarPropContract<any, any, any, any>
                ? K
                : never
    }[keyof TFlattenCtorMembers];

export type __OptionalModelKey<TModel extends AnyModel> = 
    ((keyof __AllModelMembers<TModel>) & string) | "";

export type __RequiredModelKey<
    TModel extends AnyModel, 
    TKey extends __OptionalModelKey<TModel>
> =
    TKey extends ""
        ? __ModelIdKey<TModel> & string
        : TKey;

export type __Extends<
    TModel1 extends AnyModel,
    TModel2 extends AnyModel
> =
    __ModelName<TModel1> extends __ModelName<TModel2>
        ? true
        : __IsDerivedModelOf<TModel1, TModel2>;

export type __IsDerivedModelOf<
    TModel1 extends AnyModel,
    TModel2 extends AnyModel
> = __ModelSuperNames<TModel1> extends never
            ? false
            : __ModelName<TModel2> extends __ModelSuperNames<TModel1>
                ? true
                : false;

export type __DerivedModel<
    TDerivedModel extends AnyModel,
    TSuperModel extends AnyModel
> = __IsDerivedModelOf<TDerivedModel, TSuperModel> extends true
    ? TDerivedModel :
    never;

export type __IdGenerator<
    TIdMember
> = 
    TIdMember extends __I64PropContract<infer Value, any, "NORMAL">
        ? "IDENTITY"
        | __IdentityGenerator
        | __SequenceGenerator
        | UserIdGenerator<Value>
    : TIdMember extends __ScalarPropContract<number, any, "NORMAL", any>
        ? "IDENTITY"
        | __IdentityGenerator
        | __SequenceGenerator
        | UserIdGenerator<number>
    : UserIdGenerator<__DataType<TIdMember>>;

export interface __IdentityGenerator {
    readonly kind: "IDENTITY"
    readonly startWith?: number;
    readonly incrmentBy?: number;
}

export interface __SequenceGenerator {
    readonly kind: "SEQUENCE";
    readonly sequenceName: string;
}

export type __DataType<TProp> = 
    TProp extends __ScalarPropContract<infer Value, any, any, any>
        ? Value
    : TProp extends __EmbeddedPropContract<infer Props, any, any>
        ? { readonly [K in keyof Props]: __DataType<Props[K]> }
    : never;

export type __ModifierType = "NONE" | "ABSTRACT" | "OPEN" | "ABSTRACT_BY_NUM" | "OPEN_BY_NUM";

export type __InheritanceType = "INDIVIDUAL_TABLE" | "SHARED_TABLE";