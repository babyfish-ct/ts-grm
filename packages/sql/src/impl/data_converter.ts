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

import { DataError } from "@/error/data_error";
import { spi } from "@ts-grm/core";

export function convertData(
    value: any, 
    explicitDataType: spi.ExplicitDataType | undefined
): any {
    if (explicitDataType === spi.ExplicitDataType.BOOL && value != null) {
        return toBoolean(value);
    }
    if (explicitDataType === spi.ExplicitDataType.DATETIME && value != null) {
        return toDateTime(value);
    }
    if (explicitDataType === spi.ExplicitDataType.INTEGER && typeof value === "string") {
        return parseInt(value);
    }
    if (explicitDataType === spi.ExplicitDataType.FLOAT && typeof value === "string") {
        return parseFloat(value);
    }
    if (explicitDataType === spi.ExplicitDataType.STRING && typeof value === "number") {
        return value.toString();
    }
    return value;
}

function toBoolean(value: any): boolean {
    if (typeof value === "boolean") {
        return value;
    }
    if (Buffer.isBuffer(value)) {
        return value.length === 1 ? value[0] === 1 : value.some(b => b > 0);
    }
    if (typeof value === 'number') {
        return !isNaN(value) && value !== 0;
    }
    if (typeof value === 'string') {
        const v = value.trim().toLowerCase();
        if (v === '' || v === '0' || v === 'false' || v === 'no') {
            return false;
        }
    }
    return value != '0' && value !== 'false';
}

function toDateTime(value: any): Date {
    if (value instanceof Date) {
        return value;
    }
    if (typeof value === 'number') {
        if (value.toString().length === 10) {
            return new Date(value * 1000);
        }
        return new Date(value);
    }
    if (typeof value === 'string') {
        // ISO 8601
        const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/);
        if (isoMatch) {
            const [, year, month, day, hour, minute, second, fractional] = isoMatch;
            let milliseconds = 0;
            if (fractional) {
                const padded = fractional.padEnd(3, '0').slice(0, 3);
                milliseconds = parseInt(padded, 10);
            }
            const date = new Date(Date.UTC(
                parseInt(year!, 10),
                parseInt(month!, 10) - 1,
                parseInt(day!, 10),
                parseInt(hour!, 10),
                parseInt(minute!, 10),
                parseInt(second!, 10),
                milliseconds
            ));
            if (!isNaN(date.getTime())) {
                return date;
            }
        }
        // JS standard
        const parsed = new Date(value);
        if (!isNaN(parsed.getTime())) {
            return parsed;
        }
        const numValue = Number(value);
        if (!isNaN(numValue) && value.trim() !== '') {
            return toDateTime(numValue);
        }
    }
    // Some driver returns buffer
    if (Buffer.isBuffer(value)) {
        const str = value.toString('utf-8');
        return toDateTime(str);
    }

    // Special DB drivers

    if (value && typeof value === 'object' && typeof value.getTime === 'function') {
        return new Date(value.getTime());
    }
    if (typeof value === 'bigint') {
        const numValue = Number(value);
        if (!isNaN(numValue)) {
            return toDateTime(numValue);
        }
    }
    throw new DataError(`Unable to parse datetime value: ${value} (${typeof value})`);
}