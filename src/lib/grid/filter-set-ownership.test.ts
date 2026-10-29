import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';
import { describe, expect, it } from 'vitest';
import {
    columnFilterIn,
    FLOATING_OPERATORS,
    floatingValueIn,
    isFilteredElsewhere,
    pruneFilterSets,
    withColumnFilter,
    withFloatingValue,
} from './filter-set-ownership';
import type { GridSchema } from './types';

const CREATED = 'floating_filter_Created At';

const name = (
    value: string,
    operator = FilterOperator.Contains,
): FilterSetPayload['filters'][number] => ({
    field: 'column_name',
    value,
    filter_operator: operator,
});

const role = (value: string): FilterSetPayload['filters'][number] => ({
    field: 'column_role',
    value,
    filter_operator: FilterOperator.Equals,
});

const set = (
    filters: FilterSetPayload['filters'],
    operator = FilterSetOperator.And,
): FilterSetPayload => ({ filters, filter_set_operator: operator });

const range = (from?: string, to?: string): FilterSetPayload =>
    set([
        ...(from
            ? [
                  {
                      field: CREATED,
                      value: from,
                      filter_operator: FilterOperator.GreaterThanOrEqualTo,
                  },
              ]
            : []),
        ...(to
            ? [
                  {
                      field: CREATED,
                      value: to,
                      filter_operator: FilterOperator.LessThanOrEqualTo,
                  },
              ]
            : []),
    ]);

describe('columnFilterIn', () => {
    it("reads the first set whose filters are all on the column", () => {
        const sets = [
            set([name('Ada'), role('Admin')], FilterSetOperator.Or),
            set([name('Ada'), name('Lin')], FilterSetOperator.Or),
            set([name('Grace')]),
        ];

        expect(columnFilterIn(sets, 'column_name')).toEqual({
            setOperator: FilterSetOperator.Or,
            filters: [
                { operator: FilterOperator.Contains, value: 'Ada' },
                { operator: FilterOperator.Contains, value: 'Lin' },
            ],
        });
    });

    it('is undefined when no set belongs to the column alone', () => {
        expect(
            columnFilterIn([set([name('Ada'), role('Admin')])], 'column_name'),
        ).toBeUndefined();
    });
});

describe('withColumnFilter', () => {
    const value = {
        setOperator: FilterSetOperator.And,
        filters: [{ operator: FilterOperator.Contains, value: 'Ada' }],
    };

    it("replaces the column's own set where it stands", () => {
        const sets = [set([role('Admin')]), set([name('Old')]), range('-7 days')];

        expect(withColumnFilter(sets, 'column_name', value)).toEqual([
            set([role('Admin')]),
            set([name('Ada')]),
            range('-7 days'),
        ]);
    });

    it('appends a set when the column has none', () => {
        const sets = [set([role('Admin')])];

        expect(withColumnFilter(sets, 'column_name', value)).toEqual([
            set([role('Admin')]),
            set([name('Ada')]),
        ]);
    });

    it("removes the column's own set when cleared, and leaves mixed sets alone", () => {
        const mixed = set([name('Ada'), role('Admin')], FilterSetOperator.Or);

        expect(
            withColumnFilter([mixed, set([name('Old')])], 'column_name', undefined),
        ).toEqual([mixed]);
    });

    it('treats an empty filter list as cleared', () => {
        expect(
            withColumnFilter([set([name('Old')])], 'column_name', {
                setOperator: FilterSetOperator.And,
                filters: [],
            }),
        ).toEqual([]);
    });
});

describe('floatingValueIn', () => {
    it("reads a range from the field's own AND set", () => {
        expect(
            floatingValueIn([range('2026-10-01', '2026-10-23')], CREATED),
        ).toEqual({ from: '2026-10-01', to: '2026-10-23' });
        expect(floatingValueIn([range('-7 days')], CREATED)).toEqual({
            days: 7,
        });
    });

    it('does not own a set with other fields, an OR set, or other operators', () => {
        expect(
            floatingValueIn(
                [
                    set([...range('-7 days').filters, role('Admin')]),
                    set(range('-7 days', '2026-10-23').filters, FilterSetOperator.Or),
                    set([
                        {
                            field: CREATED,
                            value: '2026-10-01',
                            filter_operator: FilterOperator.GreaterThan,
                        },
                    ]),
                ],
                CREATED,
            ),
        ).toBeNull();
    });
});

describe('withFloatingValue', () => {
    it("replaces the field's own set where it stands", () => {
        const sets = [range('-30 days'), set([role('Admin')])];

        expect(withFloatingValue(sets, CREATED, { days: 7 })).toEqual([
            range('-7 days'),
            set([role('Admin')]),
        ]);
    });

    it('appends a set when the field has none, and removes it when cleared', () => {
        const appended = withFloatingValue([], CREATED, {
            from: '2026-10-01',
            to: '2026-10-23',
        });

        expect(appended).toEqual([range('2026-10-01', '2026-10-23')]);
        expect(withFloatingValue(appended, CREATED, undefined)).toEqual([]);
    });
});

describe('isFilteredElsewhere', () => {
    it('is true when the field appears in a set its own editor does not own', () => {
        const sets = [
            set([name('Ada')]),
            set([name('Lin'), role('Admin')], FilterSetOperator.Or),
            set(
                [
                    {
                        field: CREATED,
                        value: '-7 days',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                    role('Owner'),
                ],
                FilterSetOperator.Or,
            ),
        ];

        expect(isFilteredElsewhere(sets, 'column_name')).toBe(true);
        expect(isFilteredElsewhere(sets, 'column_role')).toBe(true);
        expect(isFilteredElsewhere(sets, CREATED)).toBe(true);
    });

    it('is false when only its own set uses the field', () => {
        const sets = [set([name('Ada')]), range('-7 days')];

        expect(isFilteredElsewhere(sets, 'column_name')).toBe(false);
        expect(isFilteredElsewhere(sets, CREATED)).toBe(false);
        expect(isFilteredElsewhere(sets, 'column_role')).toBe(false);
    });

    it("counts a second set on the column alone as elsewhere: the popover only edits the first", () => {
        expect(
            isFilteredElsewhere(
                [set([name('Ada')]), set([name('Lin')])],
                'column_name',
            ),
        ).toBe(true);
    });
});

describe('pruneFilterSets', () => {
    const schema: Pick<GridSchema, 'columns' | 'floating_filters'> = {
        columns: [
            {
                field: 'column_name',
                header: 'Name',
                type: 'text',
                pin: 'none',
                is_row_key: false,
                is_sortable: true,
                is_filterable: true,
                is_hidden: false,
                meta: {},
            },
            {
                field: 'column_id',
                header: 'Id',
                type: 'number',
                pin: 'none',
                is_row_key: true,
                is_sortable: true,
                is_filterable: false,
                is_hidden: false,
                meta: {},
            },
        ],
        floating_filters: [
            { field: CREATED, header: 'Created At', type: 'date_range', meta: {} },
        ],
    };

    it('keeps sets and their order when every filter still applies', () => {
        const sets = [range('-7 days'), set([name('Ada')], FilterSetOperator.Or)];

        expect(pruneFilterSets(sets, schema)).toEqual(sets);
    });

    it('drops filters on missing or unfilterable fields, or with an operator the field no longer takes', () => {
        expect(
            pruneFilterSets(
                [
                    set([
                        name('Ada'),
                        role('Admin'),
                        {
                            field: 'column_id',
                            value: 1,
                            filter_operator: FilterOperator.Equals,
                        },
                        name('x', FilterOperator.GreaterThan),
                        {
                            field: CREATED,
                            value: 'a',
                            filter_operator: FilterOperator.Contains,
                        },
                    ]),
                ],
                schema,
            ),
        ).toEqual([set([name('Ada')])]);
    });

    it('drops a set left empty', () => {
        expect(pruneFilterSets([set([role('Admin')])], schema)).toEqual([]);
    });

    it('accepts every floating operator on a floating field', () => {
        const sets = [
            set(
                FLOATING_OPERATORS.map((operator) => ({
                    field: CREATED,
                    value: '2026-10-01',
                    filter_operator: operator,
                })),
                FilterSetOperator.Or,
            ),
        ];

        expect(pruneFilterSets(sets, schema)).toEqual(sets);
    });
});
