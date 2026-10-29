import { OPERATORS_BY_TYPE } from './filter-operators';
import type { FloatingRangeValue } from './floating-range-format';
import type {
    ColumnFilterSet,
    ColumnVisibility,
    GridColumnSchema,
    GridSchema,
} from './types';
import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import type {
    FilterSetPayload,
    SortPayload,
} from '@dashworthy/visualizations-react';

/**
 * Saved grid state, shared by page grids' saved views and dashboard
 * datagrid widgets: how saved filter sets split into column and floating
 * (date) filters and back, and how saved sorts and visibility lay over a
 * grid's schema. One meaning for both, so a view and a widget saved from
 * the same grid state open the same way.
 */

/** A date filter's bounds, as saved and as requested. */
export type FloatingRange = {
    field: string;
    from?: string | null;
    to?: string | null;
};

/**
 * Mirrors FloatingFilter::getFieldPrefix() in dashworthy/visualizations. A
 * floating filter targets a field that is not part of the visible data, so a
 * persisted filter carrying this prefix came from the bar and nothing else.
 * That is what makes storing bar state inside filter_sets unambiguous, and it
 * is why phase 0's separate floating_filters column is not needed.
 */
export const FLOATING_FIELD_PREFIX = 'floating_filter_';

/** True for a YYYY-MM-DD date, the only bound the date pickers can read. */
export function isIsoDate(value: string | null | undefined): value is string {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** The longest rolling range a widget can be saved with, in days. */
export const MAX_RELATIVE_DAYS = 3650;

/**
 * A rolling "last N days" range is saved as its lower bound alone, holding
 * `-N days` instead of a date. The visualizations package turns that into a
 * date on the server, counting today as day 1, so the app only writes and
 * displays it. The singular `-1 day` is read too, though never written.
 */
const RELATIVE_DAYS_PATTERN = /^-(\d+) days?$/;

/** The saved value for a rolling range of the given number of days. */
export function relativeDaysValue(days: number): string {
    return `-${days} days`;
}

/** The days of a saved `-N days` value, or null when it is not one (a date, say). */
export function parseRelativeDays(
    value: string | null | undefined,
): number | null {
    const match = value ? RELATIVE_DAYS_PATTERN.exec(value) : null;

    return match ? Number(match[1]) : null;
}

/** The days of a range saved as rolling, or null when it holds dates. */
export function relativeDaysOf(range: FloatingRange): number | null {
    return parseRelativeDays(range.from);
}

/** The days typed into a "last N days" input, or null unless a whole number from 1 to the maximum. */
export function parseRelativeDaysInput(input: string): number | null {
    const trimmed = input.trim();

    if (!/^\d+$/.test(trimmed)) {
        return null;
    }

    const days = Number(trimmed);

    return days >= 1 && days <= MAX_RELATIVE_DAYS ? days : null;
}

/** The saved (and requested) form of a date filter's value. */
export function savedRangeOf(
    field: string,
    value: FloatingRangeValue,
): FloatingRange {
    if (value.days !== undefined) {
        return { field, from: relativeDaysValue(value.days), to: null };
    }

    return { field, from: value.from ?? null, to: value.to ?? null };
}

/**
 * A saved date filter as the picker holds it: `-N days` as a rolling range
 * (N from 1 to MAX_RELATIVE_DAYS), dates as dates, anything else dropped.
 * Null when nothing usable is left.
 */
export function floatingValueOf(
    range: FloatingRange,
): FloatingRangeValue | null {
    const days = relativeDaysOf(range);

    if (days !== null) {
        return days >= 1 && days <= MAX_RELATIVE_DAYS ? { days } : null;
    }

    const value: FloatingRangeValue = {
        ...(isIsoDate(range.from) ? { from: range.from } : {}),
        ...(isIsoDate(range.to) ? { to: range.to } : {}),
    };

    return value.from || value.to ? value : null;
}

function isFloating(field: string): boolean {
    return field.startsWith(FLOATING_FIELD_PREFIX);
}

function hasValue(value: string | null | undefined): value is string {
    return value !== null && value !== undefined;
}

export function splitFilterSets(sets: FilterSetPayload[] | null): {
    floating: FloatingRange[];
    column: FilterSetPayload[];
} {
    if (!sets) {
        return { floating: [], column: [] };
    }

    const column: FilterSetPayload[] = [];
    const ranges = new Map<string, FloatingRange>();

    for (const set of sets) {
        const floatingFilters = set.filters.filter((f) => isFloating(f.field));
        const columnFilters = set.filters.filter((f) => !isFloating(f.field));

        if (columnFilters.length > 0) {
            // Partitioning is per-filter, not per-set: a set that mixes floating
            // and non-floating filters must still surface its non-floating
            // filters here rather than being dropped wholesale.
            column.push(
                columnFilters.length === set.filters.length
                    ? set
                    : {
                          filters: columnFilters,
                          filter_set_operator: set.filter_set_operator,
                      },
            );
        }

        for (const filter of floatingFilters) {
            const range = ranges.get(filter.field) ?? {
                field: filter.field,
                from: null,
                to: null,
            };

            if (
                filter.filter_operator === FilterOperator.GreaterThanOrEqualTo
            ) {
                range.from = filter.value as string;
            }

            if (filter.filter_operator === FilterOperator.LessThanOrEqualTo) {
                range.to = filter.value as string;
            }

            ranges.set(filter.field, range);
        }
    }

    return { floating: [...ranges.values()], column };
}

export function mergeFloatingIntoFilterSets(
    column: FilterSetPayload[],
    floating: FloatingRange[],
): FilterSetPayload[] {
    const filters = floating.flatMap((range) => [
        ...(hasValue(range.from)
            ? [
                  {
                      field: range.field,
                      value: range.from,
                      filter_operator: FilterOperator.GreaterThanOrEqualTo,
                  },
              ]
            : []),
        ...(hasValue(range.to)
            ? [
                  {
                      field: range.field,
                      value: range.to,
                      filter_operator: FilterOperator.LessThanOrEqualTo,
                  },
              ]
            : []),
    ]);

    if (filters.length === 0) {
        return column;
    }

    return [...column, { filters, filter_set_operator: FilterSetOperator.And }];
}

/**
 * Lays a saved view's or datagrid widget's saved settings over its grid's schema: saved sorts
 * replace the schema's default sorts when there are any, and each saved
 * visibility entry shows or hides the column it names. A setting naming a
 * column the grid no longer has is ignored, so a grid that drops a column
 * still renders.
 */
export function applySavedSettings(
    schema: GridSchema,
    sorts: SortPayload[] | null,
    visibility: ColumnVisibility[] | null,
): GridSchema {
    const fields = new Set(schema.columns.map((column) => column.field));
    const savedSorts = (sorts ?? []).filter((sort) => fields.has(sort.field));
    const hidden = new Map(
        (visibility ?? []).map((entry) => [entry.field, entry.is_hidden]),
    );

    return {
        ...schema,
        default_sorts:
            savedSorts.length > 0
                ? savedSorts.map((sort) => ({
                      field: sort.field,
                      sort_operator: sort.sort_operator,
                  }))
                : schema.default_sorts,
        columns: schema.columns.map((column) => ({
            ...column,
            is_hidden: hidden.get(column.field) ?? column.is_hidden,
        })),
    };
}

/**
 * A widget's saved column filters, one editable set per column, in the shape
 * the grid's filter editor works in. A saved set that does not fit that shape
 * (one spanning several columns, or a second set for a column already seen)
 * is returned as `other`, to be saved back untouched. Floating filters are
 * left out: the date filters are edited on their own.
 */
export function columnFiltersOf(sets: FilterSetPayload[] | null): {
    byField: Record<string, ColumnFilterSet>;
    other: FilterSetPayload[];
} {
    const byField: Record<string, ColumnFilterSet> = {};
    const other: FilterSetPayload[] = [];

    for (const set of splitFilterSets(sets).column) {
        const fields = new Set(set.filters.map((filter) => filter.field));
        const [field] = [...fields];

        if (fields.size !== 1 || field in byField) {
            other.push(set);

            continue;
        }

        byField[field] = {
            setOperator: set.filter_set_operator,
            filters: set.filters.map((filter) => ({
                operator: filter.filter_operator,
                value: filter.value,
            })),
        };
    }

    return { byField, other };
}

/** The wire shape of edited column filters; a column with no conditions saves nothing. */
export function columnFilterSetsToPayload(
    byField: Record<string, ColumnFilterSet>,
): FilterSetPayload[] {
    return Object.entries(byField)
        .filter(([, set]) => set.filters.length > 0)
        .map(([field, set]) => ({
            filters: set.filters.map((filter) => ({
                field,
                value: filter.value,
                filter_operator: filter.operator,
            })),
            filter_set_operator: set.setOperator,
        }));
}

/**
 * The visibility worth saving: only the columns shown or hidden differently
 * from the grid's own default, so a later change to a default still reaches
 * every saved view and widget that never touched that column.
 */
export function visibilityDiff(
    columns: GridColumnSchema[],
    hiddenByField: Record<string, boolean>,
): ColumnVisibility[] {
    return columns
        .filter(
            (column) =>
                (hiddenByField[column.field] ?? column.is_hidden) !==
                column.is_hidden,
        )
        .map((column) => ({
            field: column.field,
            is_hidden: !column.is_hidden,
        }));
}

/** The operators each filterable column still takes. */
export function operatorsByField(
    columns: GridColumnSchema[],
): Map<string, FilterOperator[]> {
    return new Map(
        columns
            .filter(
                (column) =>
                    column.is_filterable && OPERATORS_BY_TYPE[column.type],
            )
            .map((column) => [
                column.field,
                OPERATORS_BY_TYPE[column.type] ?? [],
            ]),
    );
}

/**
 * Saved filter sets without the column filters the grid would refuse: a
 * column that is gone or no longer filterable, or an operator its column no
 * longer takes. A set left with no filters is dropped. Date (floating)
 * filters pass through; the server checks those against the grid's own.
 */
export function pruneColumnFilters(
    columns: GridColumnSchema[],
    sets: FilterSetPayload[],
): FilterSetPayload[] {
    const operators = operatorsByField(columns);

    return sets.flatMap((set) => {
        const filters = set.filters.filter(
            (filter) =>
                isFloating(filter.field) ||
                (operators.get(filter.field) ?? []).includes(
                    filter.filter_operator,
                ),
        );

        return filters.length > 0 ? [{ ...set, filters }] : [];
    });
}
