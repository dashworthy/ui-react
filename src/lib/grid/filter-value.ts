import { FilterOperator } from '../../headless';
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

/** The value a condition's raw text sends: parsed by its column's type, or trimmed for a field with none (a floating one). */
export function valueOfRaw(
    raw: string,
    operator: FilterOperator,
    type: GridColumnSchema['type'] | undefined,
): unknown {
    return type ? parseValue(raw, operator, type) : raw.trim();
}

/**
 * Whether an editor's text box can show a committed value: its raw text
 * (`toRaw`) sends the same value back, compared as JSON. A list holding null,
 * as a quick filter's "No role" chip (`in [null]`) sends, or an entry holding
 * a comma cannot: an editor keeps such a value on its untouched condition.
 */
export function showsValue(
    value: ColumnFilterValue,
    type: GridColumnSchema['type'] | undefined,
): boolean {
    return (
        JSON.stringify(valueOfRaw(toRaw(value), value.operator, type)) ===
        JSON.stringify(value.value)
    );
}

/** A value in words, for a box that cannot hold it as text: a list's entries joined with commas, null as "(none)". */
export function describeValue(value: unknown): string {
    return (Array.isArray(value) ? value : [value])
        .map((entry) =>
            entry === null || entry === undefined
                ? '(none)'
                : typeof entry === 'object'
                  ? JSON.stringify(entry)
                  : String(entry),
        )
        .join(', ');
}
