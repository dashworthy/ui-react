import { FilterOperator } from '@dashworthy/visualizations-react';
import type { ColumnFilterValue, GridColumnSchema } from './types';

/** Parse a raw input string into the value type the operator expects (array for `in`/`notIn`). */
export function parseValue(
    raw: string,
    operator: FilterOperator,
    type: GridColumnSchema['type'],
): unknown {
    if (operator === FilterOperator.In || operator === FilterOperator.NotIn) {
        return raw
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
    }

    if (type === 'boolean') {
        return raw === '1';
    }

    if (type === 'number') {
        return Number(raw);
    }

    return raw;
}

/** Serialize a committed filter value back to the draft input string (inverse of `parseValue`). */
export function toRaw(value: ColumnFilterValue | undefined): string {
    if (value?.value == null) {
        return '';
    }

    if (typeof value.value === 'boolean') {
        return value.value ? '1' : '0';
    }

    return String(value.value);
}
