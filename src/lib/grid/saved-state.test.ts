import { describe, expect, it } from 'vitest';
import {
    applySavedSettings,
    columnFilterSetsToPayload,
    columnFiltersOf,
    floatingValueOf,
    isIsoDate,
    MAX_RELATIVE_DAYS,
    mergeFloatingIntoFilterSets,
    parseRelativeDays,
    parseRelativeDaysInput,
    pruneColumnFilters,
    relativeDaysOf,
    relativeDaysValue,
    savedRangeOf,
    splitFilterSets,
    visibilityDiff,
} from './saved-state';
import type { GridSchema } from './types';
import {
    FilterOperator,
    FilterSetOperator,
    SortOperator,
} from '@dashworthy/visualizations-react';

const columnSet = {
    filters: [
        {
            field: 'column_Name',
            value: 'ada',
            filter_operator: FilterOperator.Contains,
        },
    ],
    filter_set_operator: FilterSetOperator.And,
};

const floatingSet = {
    filters: [
        {
            field: 'floating_filter_Created At',
            value: '2026-01-01',
            filter_operator: FilterOperator.GreaterThanOrEqualTo,
        },
        {
            field: 'floating_filter_Created At',
            value: '2026-03-31',
            filter_operator: FilterOperator.LessThanOrEqualTo,
        },
    ],
    filter_set_operator: FilterSetOperator.And,
};

describe('splitFilterSets', () => {
    it('lifts a prefixed pair back into a range', () => {
        const { floating } = splitFilterSets([columnSet, floatingSet]);

        expect(floating).toEqual([
            {
                field: 'floating_filter_Created At',
                from: '2026-01-01',
                to: '2026-03-31',
            },
        ]);
    });

    it('leaves unprefixed sets as column filters', () => {
        const { column } = splitFilterSets([columnSet, floatingSet]);

        expect(column).toEqual([columnSet]);
    });

    it('reads a half-open range with only a lower bound', () => {
        const { floating } = splitFilterSets([
            {
                filters: [floatingSet.filters[0]],
                filter_set_operator: FilterSetOperator.And,
            },
        ]);

        expect(floating).toEqual([
            {
                field: 'floating_filter_Created At',
                from: '2026-01-01',
                to: null,
            },
        ]);
    });

    it('reads a half-open range with only an upper bound', () => {
        const { floating } = splitFilterSets([
            {
                filters: [floatingSet.filters[1]],
                filter_set_operator: FilterSetOperator.And,
            },
        ]);

        expect(floating).toEqual([
            {
                field: 'floating_filter_Created At',
                from: null,
                to: '2026-03-31',
            },
        ]);
    });

    it('treats null as no filters at all', () => {
        expect(splitFilterSets(null)).toEqual({ floating: [], column: [] });
    });

    it('keeps the non-floating filters of a mixed set as a column set', () => {
        const mixedSet = {
            filters: [
                {
                    field: 'column_Name',
                    value: 'ada',
                    filter_operator: FilterOperator.Contains,
                },
                {
                    field: 'floating_filter_Created At',
                    value: '2026-01-01',
                    filter_operator: FilterOperator.GreaterThanOrEqualTo,
                },
            ],
            filter_set_operator: FilterSetOperator.And,
        };

        const { floating, column } = splitFilterSets([mixedSet]);

        expect(column).toEqual([
            {
                filters: [mixedSet.filters[0]],
                filter_set_operator: FilterSetOperator.And,
            },
        ]);
        expect(floating).toEqual([
            {
                field: 'floating_filter_Created At',
                from: '2026-01-01',
                to: null,
            },
        ]);
    });
});

describe('round trip', () => {
    /*
     | The property that matters: persisted -> bar -> persisted must not lose a
     | column filter or duplicate a floating one. Asserting only the split
     | direction would pass against a merge that drops everything.
     */
    it('returns the same sets it was given', () => {
        const { floating, column } = splitFilterSets([columnSet, floatingSet]);

        expect(mergeFloatingIntoFilterSets(column, floating)).toEqual([
            columnSet,
            floatingSet,
        ]);
    });

    it('drops the floating set entirely when the range is cleared', () => {
        const { column } = splitFilterSets([columnSet, floatingSet]);

        expect(
            mergeFloatingIntoFilterSets(column, [
                { field: 'floating_filter_Created At', from: null, to: null },
            ]),
        ).toEqual([columnSet]);
    });

    it('round-trips multiple column sets and multiple floating fields', () => {
        const secondColumnSet = {
            filters: [
                {
                    field: 'column_Status',
                    value: 'active',
                    filter_operator: FilterOperator.Equals,
                },
            ],
            filter_set_operator: FilterSetOperator.And,
        };

        const multiFieldFloatingSet = {
            filters: [
                ...floatingSet.filters,
                {
                    field: 'floating_filter_Updated At',
                    value: '2026-02-01',
                    filter_operator: FilterOperator.GreaterThanOrEqualTo,
                },
                {
                    field: 'floating_filter_Updated At',
                    value: '2026-04-30',
                    filter_operator: FilterOperator.LessThanOrEqualTo,
                },
            ],
            filter_set_operator: FilterSetOperator.And,
        };

        const persisted = [columnSet, secondColumnSet, multiFieldFloatingSet];
        const { floating, column } = splitFilterSets(persisted);

        expect(mergeFloatingIntoFilterSets(column, floating)).toEqual(
            persisted,
        );
    });
});

const relativeSet = {
    filters: [
        {
            field: 'floating_filter_Created At',
            value: '-7 days',
            filter_operator: FilterOperator.GreaterThanOrEqualTo,
        },
    ],
    filter_set_operator: FilterSetOperator.And,
};

describe('relative ranges', () => {
    it('writes a rolling range as a "-N days" value, also for one day', () => {
        expect(relativeDaysValue(7)).toBe('-7 days');
        expect(relativeDaysValue(1)).toBe('-1 days');
    });

    it('reads both the singular and plural forms back', () => {
        expect(parseRelativeDays('-7 days')).toBe(7);
        expect(parseRelativeDays('-1 days')).toBe(1);
        expect(parseRelativeDays('-1 day')).toBe(1);
        expect(parseRelativeDays('-3650 days')).toBe(3650);
    });

    it('does not mistake a date or anything else for a rolling range', () => {
        expect(parseRelativeDays('2026-01-01')).toBeNull();
        expect(parseRelativeDays('7 days')).toBeNull();
        expect(parseRelativeDays('-7 weeks')).toBeNull();
        expect(parseRelativeDays('-7.5 days')).toBeNull();
        expect(parseRelativeDays('- 7 days')).toBeNull();
        expect(parseRelativeDays('-7 days ago')).toBeNull();
        expect(parseRelativeDays('')).toBeNull();
        expect(parseRelativeDays(null)).toBeNull();
        expect(parseRelativeDays(undefined)).toBeNull();
    });

    it('finds the rolling days of a range from its lower bound', () => {
        expect(relativeDaysOf({ field: 'f', from: '-30 days', to: null })).toBe(
            30,
        );
        expect(
            relativeDaysOf({ field: 'f', from: '2026-01-01', to: null }),
        ).toBeNull();
        expect(relativeDaysOf({ field: 'f' })).toBeNull();
    });

    it('accepts only a whole number of days from 1 to the maximum as input', () => {
        expect(MAX_RELATIVE_DAYS).toBe(3650);
        expect(parseRelativeDaysInput('1')).toBe(1);
        expect(parseRelativeDaysInput(' 14 ')).toBe(14);
        expect(parseRelativeDaysInput('3650')).toBe(3650);

        for (const invalid of [
            '',
            ' ',
            '0',
            '-3',
            '2.5',
            '1e2',
            'abc',
            '3651',
        ]) {
            expect(parseRelativeDaysInput(invalid)).toBeNull();
        }
    });

    it('splits a rolling range into a lower bound with no upper bound', () => {
        const { floating, column } = splitFilterSets([columnSet, relativeSet]);

        expect(column).toEqual([columnSet]);
        expect(floating).toEqual([
            {
                field: 'floating_filter_Created At',
                from: '-7 days',
                to: null,
            },
        ]);
    });

    it('round-trips a rolling range unchanged, so the server resolves it', () => {
        const { floating, column } = splitFilterSets([columnSet, relativeSet]);

        expect(mergeFloatingIntoFilterSets(column, floating)).toEqual([
            columnSet,
            relativeSet,
        ]);
    });
});

describe('isIsoDate', () => {
    it('accepts only a YYYY-MM-DD date', () => {
        expect(isIsoDate('2026-01-31')).toBe(true);

        for (const value of [
            '-7 days',
            '2026-1-31',
            '31/01/2026',
            '',
            null,
            undefined,
        ]) {
            expect(isIsoDate(value)).toBe(false);
        }
    });
});

function column(field: string, isHidden = false) {
    return {
        field,
        header: field,
        type: 'text' as const,
        pin: 'none' as const,
        is_row_key: false,
        is_sortable: true,
        is_filterable: true,
        is_hidden: isHidden,
        meta: {},
    };
}

const schema: GridSchema = {
    visualization_key: 'members',
    columns: [column('name'), column('email'), column('notes', true)],
    floating_filters: [],
    default_sorts: [{ field: 'name', sort_operator: SortOperator.Asc }],
};

describe('applySavedSettings', () => {
    it('leaves the schema as it is when the widget saved nothing', () => {
        expect(applySavedSettings(schema, null, null)).toEqual(schema);
    });

    it('replaces the default sorts with the saved ones', () => {
        const result = applySavedSettings(
            schema,
            [{ field: 'email', sort_operator: SortOperator.Desc }],
            null,
        );

        expect(result.default_sorts).toEqual([
            { field: 'email', sort_operator: SortOperator.Desc },
        ]);
    });

    it('shows and hides the columns the widget names', () => {
        const result = applySavedSettings(schema, null, [
            { field: 'email', is_hidden: true },
            { field: 'notes', is_hidden: false },
        ]);

        expect(result.columns.map((c) => [c.field, c.is_hidden])).toEqual([
            ['name', false],
            ['email', true],
            ['notes', false],
        ]);
    });

    it('ignores settings for a column the grid no longer has', () => {
        const result = applySavedSettings(
            schema,
            [{ field: 'deleted', sort_operator: SortOperator.Desc }],
            [{ field: 'deleted', is_hidden: true }],
        );

        expect(result.default_sorts).toEqual(schema.default_sorts);
        expect(result.columns).toEqual(schema.columns);
    });
});

describe('columnFiltersOf', () => {
    const nameSet = {
        filters: [
            {
                field: 'name',
                value: 'a',
                filter_operator: FilterOperator.Contains,
            },
            {
                field: 'name',
                value: 'b',
                filter_operator: FilterOperator.Contains,
            },
        ],
        filter_set_operator: FilterSetOperator.Or,
    };
    const mixedSet = {
        filters: [
            {
                field: 'name',
                value: 'a',
                filter_operator: FilterOperator.Contains,
            },
            {
                field: 'email',
                value: 'b',
                filter_operator: FilterOperator.Contains,
            },
        ],
        filter_set_operator: FilterSetOperator.And,
    };
    const floatingSet = {
        filters: [
            {
                field: 'floating_filter_Created At',
                value: '2026-01-01',
                filter_operator: FilterOperator.GreaterThanOrEqualTo,
            },
        ],
        filter_set_operator: FilterSetOperator.And,
    };

    it('turns each single-column set into an editable set for that column', () => {
        expect(columnFiltersOf([nameSet, floatingSet])).toEqual({
            byField: {
                name: {
                    setOperator: FilterSetOperator.Or,
                    filters: [
                        { operator: FilterOperator.Contains, value: 'a' },
                        { operator: FilterOperator.Contains, value: 'b' },
                    ],
                },
            },
            other: [],
        });
    });

    it('keeps a set it cannot edit, and a second set for the same column, aside', () => {
        expect(columnFiltersOf([nameSet, mixedSet, nameSet]).other).toEqual([
            mixedSet,
            nameSet,
        ]);
    });

    it('round-trips through columnFilterSetsToPayload', () => {
        expect(
            columnFilterSetsToPayload(columnFiltersOf([nameSet]).byField),
        ).toEqual([nameSet]);
    });

    it('saves nothing for a column with no conditions', () => {
        expect(
            columnFilterSetsToPayload({
                name: { setOperator: FilterSetOperator.And, filters: [] },
            }),
        ).toEqual([]);
    });
});

describe('visibilityDiff', () => {
    it('lists only the columns shown or hidden differently from their default', () => {
        expect(
            visibilityDiff(schema.columns, {
                [schema.columns[0].field]: true,
                [schema.columns[1].field]: schema.columns[1].is_hidden,
            }),
        ).toEqual([{ field: schema.columns[0].field, is_hidden: true }]);
        expect(visibilityDiff(schema.columns, {})).toEqual([]);
    });
});

describe('pruneColumnFilters', () => {
    const textColumn = { ...column('column_Name'), is_filterable: true };
    const notFilterable = { ...column('column_Id'), is_filterable: false };
    const sets = [
        {
            filter_set_operator: FilterSetOperator.And,
            filters: [
                {
                    field: 'column_Name',
                    value: 'a',
                    filter_operator: FilterOperator.Contains,
                },
                {
                    field: 'column_Name',
                    value: 3,
                    filter_operator: FilterOperator.GreaterThan,
                },
            ],
        },
        {
            filter_set_operator: FilterSetOperator.And,
            filters: [
                {
                    field: 'column_Id',
                    value: 1,
                    filter_operator: FilterOperator.Equals,
                },
            ],
        },
        {
            filter_set_operator: FilterSetOperator.And,
            filters: [
                {
                    field: 'column_Gone',
                    value: 1,
                    filter_operator: FilterOperator.Equals,
                },
            ],
        },
        {
            filter_set_operator: FilterSetOperator.And,
            filters: [
                {
                    field: 'floating_filter_Created At',
                    value: '-7 days',
                    filter_operator: FilterOperator.GreaterThanOrEqualTo,
                },
            ],
        },
    ];

    it('drops filters a column no longer takes, and sets left empty, keeping date filters', () => {
        expect(pruneColumnFilters([textColumn, notFilterable], sets)).toEqual([
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [
                    {
                        field: 'column_Name',
                        value: 'a',
                        filter_operator: FilterOperator.Contains,
                    },
                ],
            },
            sets[3],
        ]);
    });
});

describe('savedRangeOf and floatingValueOf', () => {
    it('saves a rolling range as its lower bound alone, and reads it back', () => {
        const saved = savedRangeOf('floating_filter_x', { days: 7 });

        expect(saved).toEqual({
            field: 'floating_filter_x',
            from: '-7 days',
            to: null,
        });
        expect(floatingValueOf(saved)).toEqual({ days: 7 });
    });

    it('keeps fixed dates as dates, and nothing for neither', () => {
        expect(savedRangeOf('f', { from: '2026-01-01' })).toEqual({
            field: 'f',
            from: '2026-01-01',
            to: null,
        });
        expect(
            floatingValueOf({ field: 'f', from: '2026-01-01', to: 'junk' }),
        ).toEqual({ from: '2026-01-01' });
        expect(
            floatingValueOf({ field: 'f', from: null, to: null }),
        ).toBeNull();
        expect(
            floatingValueOf({ field: 'f', from: '-0 days', to: null }),
        ).toBeNull();
    });
});
