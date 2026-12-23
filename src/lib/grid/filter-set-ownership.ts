import {
    FilterOperator,
    FilterSetOperator,
} from '../../headless';
import type { FilterSetPayload } from '../../headless';
import type { FloatingRangeValue } from './floating-range-format';
import {
    FLOATING_FIELD_PREFIX,
    floatingValueOf,
    operatorsByField,
    savedRangeOf,
} from './saved-state';
import type {
    ColumnFilterSet,
    ColumnFilterValue,
    GridQuickFilter,
    GridSchema,
} from './types';

/**
 * A grid keeps one list of filter sets. The builder edits all of it; a column
 * popover and the floating sidebar each edit only the one set they own, found
 * by the rules below, and replace it where it stands so a set never moves.
 * A field used in any set its own editor does not own is "filtered
 * elsewhere": that editor shows it is also set in Advanced.
 *
 * A page's quick search owns one set too (see `searchSetIndex`), and no
 * column popover takes it: the column functions take its index as `skip`.
 * A quick filter's chips edit their field's column set, the one its popover
 * edits, so the two always agree.
 */

/** The most characters of text the quick search sends: a longer paste is cut here. */
export const GRID_SEARCH_MAX_LENGTH = 200;

/** Text as the quick search sends it: trimmed, and cut to GRID_SEARCH_MAX_LENGTH. */
export function searchTextOf(text: string): string {
    return text.trim().slice(0, GRID_SEARCH_MAX_LENGTH).trim();
}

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

/**
 * The first set whose filters are all on `field`, other than the one at
 * `skip` (the quick search's): the one its column popover edits.
 */
function columnSetIndex(
    sets: FilterSetPayload[],
    field: string,
    skip = -1,
): number {
    return sets.findIndex(
        (set, index) =>
            index !== skip &&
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

function ownerIndex(
    sets: FilterSetPayload[],
    field: string,
    skip: number,
): number {
    return isFloatingField(field)
        ? floatingSetIndex(sets, field)
        : columnSetIndex(sets, field, skip);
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

/**
 * The column popover's value for `field`: its own set, as the popover holds
 * it. `skip` is the index of the quick search's set, which it never takes.
 */
export function columnFilterIn(
    sets: FilterSetPayload[],
    field: string,
    skip = -1,
): ColumnFilterSet | undefined {
    const set = sets[columnSetIndex(sets, field, skip)];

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

/**
 * The list with `field`'s own set replaced by `value`; undefined or no
 * filters removes it. The set at `skip` (the quick search's) is never taken.
 */
export function withColumnFilter(
    sets: FilterSetPayload[],
    field: string,
    value: ColumnFilterSet | undefined,
    skip = -1,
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

    return replaceAt(sets, columnSetIndex(sets, field, skip), next);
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

/**
 * Whether `field` is used in any set its own editor does not own. The set at
 * `skip` (the quick search's) has its own box, so it does not count.
 */
export function isFilteredElsewhere(
    sets: FilterSetPayload[],
    field: string,
    skip = -1,
): boolean {
    const owned = ownerIndex(sets, field, skip);

    return sets.some(
        (set, index) =>
            index !== owned &&
            index !== skip &&
            set.filters.some((filter) => filter.field === field),
    );
}

/**
 * The quick search's set: the first OR set whose filters are all `contains`
 * on exactly `fields`, each field once, with one non-empty text as every
 * value. -1 when there is none, or no fields.
 */
export function searchSetIndex(
    sets: FilterSetPayload[],
    fields: readonly string[],
): number {
    const wanted = new Set(fields);

    if (wanted.size === 0) {
        return -1;
    }

    return sets.findIndex((set) => {
        const text = set.filters[0]?.value;

        if (
            set.filter_set_operator !== FilterSetOperator.Or ||
            set.filters.length !== wanted.size ||
            typeof text !== 'string' ||
            text === ''
        ) {
            return false;
        }

        const seen = new Set<string>();

        return set.filters.every((filter) => {
            const fresh = wanted.has(filter.field) && !seen.has(filter.field);

            seen.add(filter.field);

            return (
                fresh &&
                filter.filter_operator === FilterOperator.Contains &&
                filter.value === text
            );
        });
    });
}

/** The quick search's text in the list, or '' when it has no set. */
export function searchTextIn(
    sets: FilterSetPayload[],
    fields: readonly string[],
): string {
    const set = sets[searchSetIndex(sets, fields)];

    return set ? (set.filters[0].value as string) : '';
}

/**
 * The list with the quick search's set holding `text`, trimmed and cut to
 * GRID_SEARCH_MAX_LENGTH, where the set stands (appended when there is
 * none). Blank text removes the set. With no fields, the list as it is.
 */
export function withSearchText(
    sets: FilterSetPayload[],
    fields: readonly string[],
    text: string,
): FilterSetPayload[] {
    const unique = [...new Set(fields)];

    if (unique.length === 0) {
        return sets;
    }

    const value = searchTextOf(text);

    return replaceAt(
        sets,
        searchSetIndex(sets, unique),
        value === ''
            ? null
            : {
                  filters: unique.map((field) => ({
                      field,
                      value,
                      filter_operator: FilterOperator.Contains,
                  })),
                  filter_set_operator: FilterSetOperator.Or,
              },
    );
}

/** Whether a filter value is the same as another, compared as the JSON it is sent as. */
function sameValue(one: unknown, other: unknown): boolean {
    return JSON.stringify(one) === JSON.stringify(other);
}

/**
 * The index of the quick filter's pressed option: the one whose filter is
 * the only filter of its field's column set (in either set operator), or the
 * first with no filter when the field has no set. Null when the column set
 * is one no option names, as one set in its popover can be. `skip` is the
 * index of the quick search's set, which is never the column's.
 */
export function quickFilterChoice(
    sets: FilterSetPayload[],
    quickFilter: Pick<GridQuickFilter, 'field' | 'options'>,
    skip = -1,
): number | null {
    const set = sets[columnSetIndex(sets, quickFilter.field, skip)];
    let index: number;

    if (!set) {
        index = quickFilter.options.findIndex((option) => option.filter === null);
    } else if (set.filters.length !== 1) {
        index = -1;
    } else {
        const [filter] = set.filters;

        index = quickFilter.options.findIndex(
            (option) =>
                option.filter !== null &&
                option.filter.operator === filter.filter_operator &&
                sameValue(option.filter.value, filter.value),
        );
    }

    return index === -1 ? null : index;
}

/**
 * The list with `field`'s column set replaced by one AND set of `filter`, as
 * a quick filter's chip sets it, where it stands; null removes the set.
 */
export function withQuickFilter(
    sets: FilterSetPayload[],
    field: string,
    filter: ColumnFilterValue | null,
    skip = -1,
): FilterSetPayload[] {
    return withColumnFilter(
        sets,
        field,
        filter
            ? { setOperator: FilterSetOperator.And, filters: [filter] }
            : undefined,
        skip,
    );
}

/**
 * Saved filter sets as this grid can still run them: a filter on a field the
 * grid no longer has (or can no longer filter), or with an operator that field
 * no longer takes, would fail the data request, so it is dropped, and a set
 * left empty with it. Everything else keeps its place.
 *
 * `added` gives operators the page itself sends on a field beyond its type's
 * own, as a quick filter's chip or the quick search does: a filter the page
 * would write now is kept.
 */
export function pruneFilterSets(
    sets: FilterSetPayload[],
    schema: Pick<GridSchema, 'columns' | 'floating_filters'>,
    added: ReadonlyMap<string, readonly FilterOperator[]> = new Map(),
): FilterSetPayload[] {
    const operators = operatorsByField(schema.columns);

    for (const filter of schema.floating_filters) {
        operators.set(filter.field, FLOATING_OPERATORS);
    }

    for (const [field, more] of added) {
        operators.set(field, [...(operators.get(field) ?? []), ...more]);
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
