import { DeletePath, INSERTED_FLAG, spi, TransactionOptions } from "@ts-grm/core";
import { DataRow, DataRows } from "../data_row_reader";
import { convertData } from "../data_converter";

export function processMutationRows(
    rows: DataRows,
    returningOptions: spi.ReturningOptions | ReadonlyArray<spi.EntityProp | spi.AssociationProp | typeof INSERTED_FLAG>,
    nullAsUndefined: boolean,
    dataGetter: DataGetter | undefined
): ReadonlyArray<any> {
    const size = rows.length;
    if (size === 0) {
        return rows;
    }
    const options: spi.ReturningOptions = Array.isArray(returningOptions)
        ? { props: returningOptions, aligned: false, alignedRowCount: undefined, alignedMappings: undefined }
        : returningOptions as spi.ReturningOptions;
    const returnedProps = options.props;
    const finalRows = options.aligned ? 
        Array(options.alignedRowCount).fill(nullAsUndefined ? undefined : null) : 
        rows as Array<any>;
    const nullValue = nullAsUndefined ? undefined : null;
    const finalGetter: DataGetter = dataGetter ?? ((row, i, _) => row[i]);
    const rowIndexTranslator = createReturnedIndexTranslator(rows, options);
    if (returnedProps.length === 1) {
        for (let i = 0; i < size; i++) {
            finalRows[rowIndexTranslator(i)] = processMutationData(finalGetter(rows[i]!, 0, returnedProps[0]!), returnedProps[0]!, nullValue);
        }
    } else {
        for (let i = 0; i < size; i++) {
            finalRows[rowIndexTranslator(i)] = processMutationRow(rows[i]!, returnedProps, nullValue, finalGetter);
        }
    }
    return finalRows;
}

function processMutationRow(
    row: DataRow,
    returnedProps: ReadonlyArray<spi.EntityProp | spi.AssociationProp | typeof INSERTED_FLAG>,
    nullValue: null | undefined,
    dataGetter: DataGetter
): DataRow {
    const span = returnedProps.length;
    const arr = [];
    for (let i = 0; i < span; i++) {
        arr[i] = processMutationData(dataGetter(row, i, returnedProps[i]!), returnedProps[i]!, nullValue);
    }
    return arr;
}

function processMutationData(
    data: any,
    prop: spi.EntityProp | spi.AssociationProp | typeof INSERTED_FLAG,
    nullValue: null | undefined
): any {
    if (data != null) {
        if (prop === INSERTED_FLAG) {
            data = convertData(data, spi.ExplicitDataType.BOOL);
        } else if (prop instanceof spi.EntityProp) {
            data = convertData(data, prop.explicitDataType);
            const fn = prop.outputFn;
            if (fn != null) {
                data = fn(data);
            }
        } else {
            data = convertData(data, prop.explicitDataType);
        }
    }
    return data ?? nullValue;
}

export type DataGetter = (
    row: DataRow, 
    index: number, 
    prop: spi.EntityProp | spi.AssociationProp | typeof INSERTED_FLAG
) => any;

export const DEFAULT_TRANSACTION_OPTIONS: TransactionOptions = {
    propagation: "MANDATORY",
    isolation: "READ_COMMITTED",
    timeout: 0
};

export interface MutationResult {
    readonly affectedRowCount: number;
    readonly rows?: ReadonlyArray<any> | undefined;
}

export interface DeletionResult extends MutationResult {
    readonly dissociatedMap: {
        readonly [key: string]: DissociationResult;
    }
}

export interface DissociationResult extends MutationResult {
    readonly path: DeletePath;
    readonly dissociatedMap: {
        readonly [key: string]: DissociationResult;
    }
}

export function fakeUpdatedProp(
    conflictProps: ReadonlyArray<spi.EntityProp | spi.AssociationProp>
): spi.EntityProp | spi.AssociationProp {
    let result: { prop: spi.EntityProp | spi.AssociationProp, len: number} | undefined = undefined;
    for (const conflictProp of conflictProps) {
        if (conflictProp.scalarType?.isNumeric) {
            return conflictProp;
        }
        const len = conflictProp.scalarType!.length;
        if (len != null && (result == null || result.len > len)) {
            result = { prop: conflictProp, len };
        }
    }
    return result?.prop ?? conflictProps[0]!;
}

type ReturnedIndexTranslator = (dbRowIndex: number) => number;

function createReturnedIndexTranslator(
    rows: DataRows,
    options: spi.ReturningOptions
): ReturnedIndexTranslator {
    if (options.alignedRowCount != null) {
        const offset = options.props.length;
        return i => rows[i]![offset];
    }
    return i => i; 
}

export const FAKE_UPDATE_COMMENT = " /* fake update */ ";

export const MERGED_SOURCE = "merged_source__";

export const SOURCE_ROW_INDEX = "source_row_index__";
