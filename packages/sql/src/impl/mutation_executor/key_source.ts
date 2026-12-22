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

import { SqlClientImplementor } from "@/sql_client";
import { err, Expression, Predicate, spi } from "@ts-grm/core";
import { MutableRootQueryImpl } from "../mutable_root_query_impl";
import { AtomRootQueryImpl } from "../atom_root_query_impl";
import { DeleteNode } from "./delete_node";
import { usingExplicitPurpose } from "../query_executor/util";
import { DeletePath } from "@ts-grm/core";

export interface KeySource {

    readonly primaryProp: spi.EntityProp;

    primaryReader(): KeyReader;

    readonly isEmpty: boolean;

    reader(
        path: DeletePath
    ): KeyReader;
}

export interface KeyReader {

    readonly span: number;

    get(col: number): any;

    read(): boolean;
}

export async function createKeySource(
    sqlClient: SqlClientImplementor,
    deleteNode: DeleteNode,
    tables: ReadonlyArray<spi.AbstractTable>,
    predicate: spi.AbstractPred | undefined
): Promise<KeySource> {
    const keys = new Set<spi.EntityProp>();
    let primaryProp: spi.EntityProp | undefined = undefined;
    for (const childNode of deleteNode.preNodes) {
        const path = childNode.path!;
        if (path.kind === "BACK_REF") {
            for (const backScalarProp of path.prop.scalarProps!) {
                keys.add(backScalarProp.targetKeyProp!);
            }
            primaryProp = path.prop.targetKeyProp!;
        } else {
            primaryProp = (deleteNode.entity as spi.Entity).idProp;
            for (const scalarProp of primaryProp.scalarProps!) {
                keys.add(scalarProp);
            }
        }
    }
    if (deleteNode.postNodes.length !== 0) {
        primaryProp = (deleteNode.entity as spi.Entity).idProp;
        for (const scalarProp of primaryProp.scalarProps!) {
            keys.add(scalarProp);
        }
    }
    if (primaryProp == null) {
        throw new err.ArgumentError("Current deleteNode does not have any childNodes");
    }
    const table = (tables[0] as spi.AbstractEntityTable);
    const mutableQuery = new MutableRootQueryImpl(sqlClient, tables);
    mutableQuery.where(predicate as Predicate | undefined);
    const exprs: Array<Expression<any>> = [];
    for (const key of keys) {
        exprs.push(table.__expression(key));
    }
    const projection = (mutableQuery as any).select(...exprs);
    const query = new AtomRootQueryImpl(mutableQuery, projection, undefined);
    const rows = await usingExplicitPurpose(
        { kind: "DELETE", mode: "PHYSICAL" },
        async () => {
            table.__suspendLock();
            const result = await query.fetchList();
            table.__resumeLock();
            return result;
        }
    );
    return new KeySourceImpl(rows, Array.from(keys), primaryProp);
}

class KeySourceImpl implements KeySource {

    private readonly _keyIndexMap: ReadonlyMap<spi.EntityProp, number>;

    private readonly _primaryIndices: ReadonlyArray<number>;

    constructor(
        private readonly _rows: ReadonlyArray<any>,
        keys: ReadonlyArray<spi.EntityProp>,
        readonly primaryProp: spi.EntityProp
    ) {
        let col = 0;
        const map = new Map<spi.EntityProp, number>();
        for (const key of keys) {
            map.set(key, col++);
        }
        this._keyIndexMap = map;
        this._primaryIndices = this.primaryProp.scalarProps!.map(p => {
            const index = keys.findIndex(k => k === p);
            if (index == null) {
                throw new err.ArgumentError(`${p.toString()} does not belong to ${JSON.stringify(keys)}`);
            }
            return index;
        });
    }

    reader(
        path: DeletePath
    ): KeyReader {
        if (this._primaryIndices.length === 1) {
            return new SimpleKeyReaderImpl(this._rows);
        }
        let indices: Array<number> = [];
        if (path.kind === "BACK_REF") {
            for (const backScalarProp of path.prop.scalarProps!) {
                const targetKeyProp = backScalarProp.targetKeyProp!;
                const index = this._keyIndexMap.get(targetKeyProp);
                if (index == null) {
                    throw new err.ArgumentError(
                        `Illegal key reader column property "${targetKeyProp.toString()}"`
                    );
                }
                indices.push(index);
            }
        } else {
            for (const scalarProp of (path.entity as spi.Entity).idProp.scalarProps!) {
                const index = this._keyIndexMap.get(scalarProp);
                if (index == null) {
                    throw new err.ArgumentError(
                        `Illegal key reader column property "${scalarProp.toString()}"`
                    );
                }
                indices.push(index);
            }
        }
        return new TupleKeyReaderImpl(this._rows, indices);
    }

    primaryReader(): KeyReader {
        return this._primaryIndices.length === 1
            ? new SimpleKeyReaderImpl(this._rows)
            : new TupleKeyReaderImpl(this._rows, this._primaryIndices);
    }

    get isEmpty(): boolean {
        return this._rows.length == 0;
    }
}

abstract class AbstractKeyReader implements KeyReader {

    private _rowIndex = -1;

    constructor(
        private readonly _rows: ReadonlyArray<any>
    ) {
    }

    abstract get span(): number;

    abstract get(col: number): any;

    read(): boolean {
        const rowIndex = this._rowIndex + 1;
        if (rowIndex >= this._rows.length) {
            return false;
        }
        this._rowIndex = rowIndex;
        return true;
    }

    protected get row(): any {
        return this._rows[this._rowIndex];
    }
}

class SimpleKeyReaderImpl extends AbstractKeyReader {

    constructor(
        rows: ReadonlyArray<any>
    ) {
        super(rows);
    }

    override get span(): number {
        return 1;
    }

    override get(_: number): any {
        return this.row;
    }
}

class TupleKeyReaderImpl extends AbstractKeyReader {

    constructor(
        rows: ReadonlyArray<any>,
        private readonly _indices: ReadonlyArray<number>
    ) {
        super(rows);
    }

    override get span(): number {
        return this._indices.length;
    }

    override get(col: number): any {
        return this.row[col];
    }
}
