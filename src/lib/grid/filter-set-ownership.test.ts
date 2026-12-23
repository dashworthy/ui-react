import {
    FilterOperator,
    FilterSetOperator,
} from '../../headless';
import type { FilterSetPayload } from '../../headless';
import { describe, expect, it } from 'vitest';
import {
    columnFilterIn,
    FLOATING_OPERATORS,
    floatingValueIn,
    GRID_SEARCH_MAX_LENGTH,
    isFilteredElsewhere,
    pruneFilterSets,
    quickFilterChoice,
    searchSetIndex,
    searchTextIn,
    withColumnFilter,
    withFloatingValue,
    withQuickFilter,
    withSearchText,
} from './filter-set-ownership';
import type { GridQuickFilter, GridSchema } from './types';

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

const FIELDS = ['column_name', 'column_email'];

/** The quick search's set: one OR set of `contains` the text, on each field. */
const search = (text: string, fields: string[] = FIELDS): FilterSetPayload =>
    set(
        fields.map((field) => ({
            field,
            value: text,
            filter_operator: FilterOperator.Contains,
        })),
        FilterSetOperator.Or,
    );

describe("the quick search's set", () => {
    it('is the first OR set whose filters are all contains on exactly its fields, with one value', () => {
        expect(searchSetIndex([set([name('Ada')]), search('ad'), search('bo')], FIELDS)).toBe(1);
        // In any order of its fields.
        expect(searchSetIndex([search('ad', ['column_email', 'column_name'])], FIELDS)).toBe(0);
    });

    it.each([
        ['an AND set', set(search('ad').filters, FilterSetOperator.And)],
        ['a set missing a field', search('ad', ['column_name'])],
        ['a set with another field', search('ad', [...FIELDS, 'column_role'])],
        ['a set with a field twice', search('ad', ['column_name', 'column_name'])],
        [
            'a set whose values differ',
            set([...search('ad', ['column_name']).filters, ...search('bo', ['column_email']).filters], FilterSetOperator.Or),
        ],
        [
            'a set with another operator',
            set(
                FIELDS.map((field) => ({ field, value: 'ad', filter_operator: FilterOperator.StartsWith })),
                FilterSetOperator.Or,
            ),
        ],
        ['a set of empty text', search('')],
        [
            'a set whose value is no text',
            set(
                FIELDS.map((field) => ({ field, value: ['ad'], filter_operator: FilterOperator.Contains })),
                FilterSetOperator.Or,
            ),
        ],
    ])('is not %s', (_label, other) => {
        expect(searchSetIndex([other], FIELDS)).toBe(-1);
        expect(searchTextIn([other], FIELDS)).toBe('');
    });

    it('owns nothing without fields', () => {
        expect(searchSetIndex([search('ad', [])], [])).toBe(-1);
        expect(withSearchText([set([name('Ada')])], [], 'ad')).toEqual([set([name('Ada')])]);
    });

    it('reads its text', () => {
        expect(searchTextIn([set([name('Ada')]), search('ad')], FIELDS)).toBe('ad');
    });

    it('writes the text trimmed, where its set stands, or appends a set', () => {
        const before = [set([name('Ada')]), search('ad'), set([role('Admin')])];

        expect(withSearchText(before, FIELDS, '  bo ')).toEqual([set([name('Ada')]), search('bo'), set([role('Admin')])]);
        expect(withSearchText([set([name('Ada')])], FIELDS, 'bo')).toEqual([set([name('Ada')]), search('bo')]);
    });

    it('removes its set when the text is blank, and leaves the rest', () => {
        expect(withSearchText([search('ad'), set([name('Ada')])], FIELDS, '   ')).toEqual([set([name('Ada')])]);
        expect(withSearchText([set([name('Ada')])], FIELDS, '')).toEqual([set([name('Ada')])]);
    });

    it(`keeps at most ${GRID_SEARCH_MAX_LENGTH} characters of the text`, () => {
        const long = 'a'.repeat(GRID_SEARCH_MAX_LENGTH * 50);

        expect(searchTextIn(withSearchText([], FIELDS, long), FIELDS)).toBe('a'.repeat(GRID_SEARCH_MAX_LENGTH));
    });

    it("is never a column's own set, even when the search has one field", () => {
        const sets = [search('ad', ['column_name'])];
        const skip = searchSetIndex(sets, ['column_name']);

        expect(skip).toBe(0);
        expect(columnFilterIn(sets, 'column_name', skip)).toBeUndefined();
        expect(isFilteredElsewhere(sets, 'column_name', skip)).toBe(false);
        expect(
            withColumnFilter(
                sets,
                'column_name',
                { setOperator: FilterSetOperator.And, filters: [{ operator: FilterOperator.Equals, value: 'Ada' }] },
                skip,
            ),
        ).toEqual([search('ad', ['column_name']), set([name('Ada', FilterOperator.Equals)])]);
    });

    it("does not count as filtering its fields elsewhere", () => {
        const sets = [search('ad'), set([name('Ada')])];

        expect(isFilteredElsewhere(sets, 'column_name', searchSetIndex(sets, FIELDS))).toBe(false);
        expect(isFilteredElsewhere(sets, 'column_name')).toBe(true);
    });
});

describe('a quick filter', () => {
    const roleIn = (value: unknown[]): FilterSetPayload =>
        set([{ field: 'column_role', value, filter_operator: FilterOperator.In }]);
    const quick: GridQuickFilter = {
        label: 'Role',
        field: 'column_role',
        options: [
            { label: 'All', filter: null },
            { label: 'Admin', filter: { operator: FilterOperator.In, value: ['admin'] } },
            { label: 'Member', filter: { operator: FilterOperator.In, value: ['member'] } },
            { label: 'No role', filter: { operator: FilterOperator.In, value: [null] } },
            { label: 'Any role', filter: { operator: FilterOperator.NotIn, value: [null] } },
        ],
    };

    it('presses the option with no filter when the column has no set', () => {
        expect(quickFilterChoice([set([name('Ada')])], quick)).toBe(0);
    });

    it("presses the option whose one filter equals the column's set, in either set operator", () => {
        expect(quickFilterChoice([set([name('Ada')]), roleIn(['member'])], quick)).toBe(2);
        expect(quickFilterChoice([roleIn([null])], quick)).toBe(3);
        expect(
            quickFilterChoice([set([{ field: 'column_role', value: [null], filter_operator: FilterOperator.NotIn }], FilterSetOperator.Or)], quick),
        ).toBe(4);
    });

    it("presses none when the column's set is one the options do not name", () => {
        expect(quickFilterChoice([roleIn(['admin', 'member'])], quick)).toBeNull();
        expect(quickFilterChoice([set([role('admin')])], quick)).toBeNull();
        expect(quickFilterChoice([set([...roleIn(['admin']).filters, ...roleIn(['admin']).filters])], quick)).toBeNull();
    });

    it('presses none when the column has no set and no option is without a filter', () => {
        expect(quickFilterChoice([], { ...quick, options: quick.options.slice(1) })).toBeNull();
    });

    it("replaces the column's own set with the option's filter, where it stands", () => {
        expect(withQuickFilter([roleIn(['admin']), set([name('Ada')])], quick.field, quick.options[2].filter)).toEqual([
            roleIn(['member']),
            set([name('Ada')]),
        ]);
        expect(withQuickFilter([set([name('Ada')])], quick.field, quick.options[1].filter)).toEqual([
            set([name('Ada')]),
            roleIn(['admin']),
        ]);
    });

    it("removes the column's own set for the option with no filter", () => {
        expect(withQuickFilter([roleIn(['admin']), set([name('Ada')])], quick.field, null)).toEqual([set([name('Ada')])]);
    });

    it("leaves the quick search's set alone when it is on the same field", () => {
        const sets = [search('ad', ['column_role'])];

        expect(quickFilterChoice(sets, quick, 0)).toBe(0);
        expect(withQuickFilter(sets, quick.field, quick.options[1].filter, 0)).toEqual([
            search('ad', ['column_role']),
            roleIn(['admin']),
        ]);
    });
});

describe('pruneFilterSets with the operators a page adds', () => {
    const schema: Pick<GridSchema, 'columns' | 'floating_filters'> = {
        columns: [
            {
                field: 'column_role',
                header: 'Role',
                type: 'chip',
                pin: 'none',
                is_row_key: false,
                is_sortable: true,
                is_filterable: true,
                is_hidden: false,
                meta: {},
            },
        ],
        floating_filters: [],
    };
    const anyRole = set([{ field: 'column_role', value: [null], filter_operator: FilterOperator.NotIn }]);

    it('keeps a filter whose operator the page adds for its field, as a quick filter does', () => {
        expect(pruneFilterSets([anyRole], schema)).toEqual([]);
        expect(pruneFilterSets([anyRole], schema, new Map([['column_role', [FilterOperator.NotIn]]]))).toEqual([anyRole]);
    });

    it('adds an operator only to the field it is given for', () => {
        const other = set([{ field: 'column_other', value: [null], filter_operator: FilterOperator.NotIn }]);

        expect(pruneFilterSets([other], schema, new Map([['column_role', [FilterOperator.NotIn]]]))).toEqual([]);
    });
});
