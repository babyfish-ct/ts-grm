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
import { DeletePath } from "./delete_node";

export interface KeySource {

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
    paths: ReadonlyArray<DeletePath>,
    tables: ReadonlyArray<spi.AbstractTable>,
    predicate: spi.AbstractPred | undefined
): Promise<KeySource> {
    const keys = new Set<spi.EntityProp>();
    for (const path of paths) {
        const backProp = path.kind === "BACK_REF"
            ? path.prop.targetKeyProp!
            : path.entity.idProp;
        for (const backScalarProp of backProp.scalarProps!) {
            keys.add(backScalarProp.targetKeyProp!);
        }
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
    const rows = await query.fetchList();
    return new KeySourceImpl(rows, Array.from(keys));
}

class KeySourceImpl implements KeySource {

    private readonly _keyIndexMap: ReadonlyMap<spi.EntityProp, number>;

    private readonly _multiple: boolean;

    constructor(
        private readonly _rows: ReadonlyArray<any>,
        keys: ReadonlyArray<spi.EntityProp>
    ) {
        let col = 0;
        const map = new Map<spi.EntityProp, number>();
        for (const key of keys) {
            map.set(key, col++);
        }
        this._keyIndexMap = map;
        this._multiple = keys.length > 1;
    }

    reader(
        path: DeletePath
    ): KeyReader {
        if (!this._multiple) {
            return new SimpleKeyReaderImpl(this._rows);
        }
        let indices: Array<number> = [];
        const backProp = path.kind === "BACK_REF"
            ? path.prop.targetKeyProp!
            : path.entity.idProp;
        for (const backScalarProp of backProp.scalarProps!) {
            const targetKeyProp = backScalarProp.targetKeyProp!;
            const index = this._keyIndexMap.get(targetKeyProp);
            if (index == null) {
                throw new err.ArgumentError(
                    `Illegal key reader column property "${targetKeyProp.toString()}"`
                );
            }
            indices.push(index);
        }
        return new TupleKeyReaderImpl(this._rows, indices);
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
