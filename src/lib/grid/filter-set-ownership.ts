import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';
import type { FloatingRangeValue } from './floating-range-format';
import {
    FLOATING_FIELD_PREFIX,
    floatingValueOf,
    operatorsByField,
    savedRangeOf,
} from './saved-state';
import type { ColumnFilterSet, GridSchema } from './types';

/**
 * A grid keeps one list of filter sets. The builder edits all of it; a column
 * popover and the floating sidebar each edit only the one set they own, found
 * by the rules below, and replace it where it stands so a set never moves.
 * A field used in any set its own editor does not own is "filtered
 * elsewhere": that editor shows it is also set in Advanced.
 */

/** The operators a floating (date) field takes, matching the backend's date comparisons. */
export const FLOATING_OPERATORS: FilterOperator[] = [
    FilterOperator.GreaterThanOrEqualTo,
    FilterOperator.LessThanOrEqualTo,
    FilterOperator.GreaterThan,
    FilterOperator.LessThan,
    FilterOperator.Equals,
];

export function isFloatingField(field: string): boolean {
    return field.startsWith(FLOATING_FIELD_PREFIX);
}

/** The first set whose filters are all on `field`: the one its column popover edits. */
function columnSetIndex(sets: FilterSetPayload[], field: string): number {
    return sets.findIndex(
        (set) =>
            set.filters.length > 0 &&
            set.filters.every((filter) => filter.field === field),
    );
}

/**
 * The first AND set holding only `field`'s `≥` and `≤` (at most one of each):
 * the one the floating sidebar edits as a date range.
 */
function floatingSetIndex(sets: FilterSetPayload[], field: string): number {
    return sets.findIndex((set) => {
        const operators = set.filters.map((filter) => filter.filter_operator);

        return (
            set.filter_set_operator === FilterSetOperator.And &&
            set.filters.length > 0 &&
            set.filters.every((filter) => filter.field === field) &&
            operators.every(
                (operator) =>
                    operator === FilterOperator.GreaterThanOrEqualTo ||
                    operator === FilterOperator.LessThanOrEqualTo,
            ) &&
            new Set(operators).size === operators.length
        );
    });
}

function ownerIndex(sets: FilterSetPayload[], field: string): number {
    return isFloatingField(field)
        ? floatingSetIndex(sets, field)
        : columnSetIndex(sets, field);
}

/** Puts `next` at `index` (appending when -1), or removes the set there when `next` is null. */
function replaceAt(
    sets: FilterSetPayload[],
    index: number,
    next: FilterSetPayload | null,
): FilterSetPayload[] {
    if (index === -1) {
        return next ? [...sets, next] : sets;
    }

    return next
        ? sets.map((set, at) => (at === index ? next : set))
        : sets.filter((_, at) => at !== index);
}

/** The column popover's value for `field`: its own set, as the popover holds it. */
export function columnFilterIn(
    sets: FilterSetPayload[],
    field: string,
): ColumnFilterSet | undefined {
    const set = sets[columnSetIndex(sets, field)];

    return set
        ? {
              setOperator: set.filter_set_operator,
              filters: set.filters.map((filter) => ({
                  operator: filter.filter_operator,
                  value: filter.value,
              })),
          }
        : undefined;
}

/** The list with `field`'s own set replaced by `value`; undefined or no filters removes it. */
export function withColumnFilter(
    sets: FilterSetPayload[],
    field: string,
    value: ColumnFilterSet | undefined,
): FilterSetPayload[] {
    const next =
        value && value.filters.length > 0
            ? {
                  filters: value.filters.map((filter) => ({
                      field,
                      value: filter.value,
                      filter_operator: filter.operator,
                  })),
                  filter_set_operator: value.setOperator,
              }
            : null;

    return replaceAt(sets, columnSetIndex(sets, field), next);
}

/** The floating sidebar's value for `field`: its own set read as a range, or null. */
export function floatingValueIn(
    sets: FilterSetPayload[],
    field: string,
): FloatingRangeValue | null {
    const set = sets[floatingSetIndex(sets, field)];

    if (!set) {
        return null;
    }

    const bound = (operator: FilterOperator) =>
        set.filters.find((filter) => filter.filter_operator === operator)
            ?.value as string | undefined;

    return floatingValueOf({
        field,
        from: bound(FilterOperator.GreaterThanOrEqualTo),
        to: bound(FilterOperator.LessThanOrEqualTo),
    });
}

/** The list with `field`'s own range set replaced by `value`; undefined or an empty range removes it. */
export function withFloatingValue(
    sets: FilterSetPayload[],
    field: string,
    value: FloatingRangeValue | undefined,
): FilterSetPayload[] {
    const range = value ? savedRangeOf(field, value) : null;
    const filters = range
        ? [
              ...(range.from
                  ? [
                        {
                            field,
                            value: range.from,
                            filter_operator:
                                FilterOperator.GreaterThanOrEqualTo,
                        },
                    ]
                  : []),
              ...(range.to
                  ? [
                        {
                            field,
                            value: range.to,
                            filter_operator: FilterOperator.LessThanOrEqualTo,
                        },
                    ]
                  : []),
          ]
        : [];

    return replaceAt(
        sets,
        floatingSetIndex(sets, field),
        filters.length > 0
            ? { filters, filter_set_operator: FilterSetOperator.And }
            : null,
    );
}

/** Whether `field` is used in any set its own editor does not own. */
export function isFilteredElsewhere(
    sets: FilterSetPayload[],
    field: string,
): boolean {
    const owned = ownerIndex(sets, field);

    return sets.some(
        (set, index) =>
            index !== owned &&
            set.filters.some((filter) => filter.field === field),
    );
}

/**
 * Saved filter sets as this grid can still run them: a filter on a field the
 * grid no longer has (or can no longer filter), or with an operator that field
 * no longer takes, would fail the data request, so it is dropped, and a set
 * left empty with it. Everything else keeps its place.
 */
export function pruneFilterSets(
    sets: FilterSetPayload[],
    schema: Pick<GridSchema, 'columns' | 'floating_filters'>,
): FilterSetPayload[] {
    const operators = operatorsByField(schema.columns);

    for (const filter of schema.floating_filters) {
        operators.set(filter.field, FLOATING_OPERATORS);
    }

    return sets.flatMap((set) => {
        const filters = set.filters.filter((filter) =>
            (operators.get(filter.field) ?? []).includes(
                filter.filter_operator,
            ),
        );

        if (filters.length === 0) {
            return [];
        }

        return [filters.length === set.filters.length ? set : { ...set, filters }];
    });
}
