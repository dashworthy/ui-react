import { FilterOperator } from '../../headless';
import type { ColumnType } from './types';

/** Operators offered per column type. Types absent here are treated as non-filterable. */
export const OPERATORS_BY_TYPE: Partial<Record<ColumnType, FilterOperator[]>> =
    {
        text: [
            FilterOperator.Contains,
            FilterOperator.StartsWith,
            FilterOperator.EndsWith,
            FilterOperator.Equals,
            FilterOperator.DoesNotContain,
        ],
        number: [
            FilterOperator.Equals,
            FilterOperator.GreaterThan,
            FilterOperator.GreaterThanOrEqualTo,
            FilterOperator.LessThan,
            FilterOperator.LessThanOrEqualTo,
        ],
        date: [
            FilterOperator.Equals,
            FilterOperator.GreaterThan,
            FilterOperator.LessThan,
        ],
        datetime: [
            FilterOperator.Equals,
            FilterOperator.GreaterThan,
            FilterOperator.LessThan,
        ],
        boolean: [FilterOperator.Equals],
        chip: [FilterOperator.In, FilterOperator.Equals],
    };

export function isFilterableType(type: ColumnType): boolean {
    return OPERATORS_BY_TYPE[type] !== undefined;
}

export function defaultOperatorFor(type: ColumnType): FilterOperator {
    const ops = OPERATORS_BY_TYPE[type];

    if (!ops) {
        throw new Error(`Column type "${type}" is not filterable`);
    }

    return ops[0];
}

/**
 * The operators an editor lists for a condition: its field's, and the
 * condition's own when the field's type does not offer it (as a quick
 * filter's `notIn` on a chip column), so the condition never shows blank.
 */
export function operatorsFor(
    offered: readonly FilterOperator[],
    current: FilterOperator | null | undefined,
): FilterOperator[] {
    return current && !offered.includes(current) ? [...offered, current] : [...offered];
}
