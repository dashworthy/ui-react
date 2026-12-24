import { describe, expect, it } from 'vitest';
import type { GridSchema } from './types';
import {
    FilterOperator,
    FilterSetOperator,
    SortOperator,
} from '../../headless';
import {
    isSameViewState,
    requestOf,
    sortDatagridViews,
    tableStateOf,
    viewStateOf,
} from './datagrid-views';
import {
    floatingValueIn,
    withColumnFilter,
    withFloatingValue,
} from './filter-set-ownership';
import type { ColumnFilterValue } from './types';
import type {
    DatagridView,
    GridViewState,
} from './datagrid-views';

const schema: GridSchema = {
    visualization_key: 'grids.tenant-users',
    views: true,
    columns: [
        {
            field: 'column_Id',
            header: 'Id',
            type: 'number',
            pin: 'none',
            is_row_key: true,
            is_sortable: true,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        },
        {
            field: 'column_Name',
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
            field: 'column_Is Verified',
            header: 'Is Verified',
            type: 'boolean',
            pin: 'none',
            is_row_key: false,
            is_sortable: false,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        },
        {
            field: 'column_Updated At',
            header: 'Updated At',
            type: 'datetime',
            pin: 'none',
            is_row_key: false,
            is_sortable: true,
            is_filterable: true,
            is_hidden: true,
            meta: {},
        },
    ],
    floating_filters: [
        {
            field: 'floating_filter_created_at',
            header: 'Created At',
            type: 'date_range',
            meta: {},
        },
    ],
    default_sorts: [
        { field: 'column_Created At', sort_operator: SortOperator.Desc },
    ],
};

function view(overrides: Partial<DatagridView> = {}): DatagridView {
    return {
        id: 1,
        grid_key: 'grids.tenant-users',
        name: 'Pending only',
        filter_sets: null,
        sorts: null,
        visibility: null,
        page_size: null,
        is_default: false,
        updated_at: null,
        ...overrides,
    };
}

const nameFilter = {
    filters: [
        {
            field: 'column_Name',
            value: 'pat',
            filter_operator: FilterOperator.Contains,
        },
    ],
    filter_set_operator: FilterSetOperator.And,
};

describe('tableStateOf', () => {
    it('is the page’s own setup for the built-in Default view', () => {
        expect(tableStateOf(schema, null, 25)).toEqual({
            sorting: [{ id: 'column_Created At', desc: true }],
            columnVisibility: { 'column_Updated At': false },
            filterSets: [],
            pageSize: 25,
        });
    });

    it('keeps the page’s setup for each part a view leaves null', () => {
        expect(tableStateOf(schema, view(), 25)).toEqual(
            tableStateOf(schema, null, 25),
        );
    });

    it('lays a view’s saved state over the page', () => {
        const state = tableStateOf(
            schema,
            view({
                filter_sets: [
                    nameFilter,
                    {
                        filters: [
                            {
                                field: 'floating_filter_created_at',
                                value: '2026-01-01',
                                filter_operator:
                                    FilterOperator.GreaterThanOrEqualTo,
                            },
                        ],
                        filter_set_operator: FilterSetOperator.And,
                    },
                ],
                sorts: [
                    { field: 'column_Name', sort_operator: SortOperator.Asc },
                ],
                visibility: [
                    { field: 'column_Name', is_hidden: true },
                    { field: 'column_Updated At', is_hidden: false },
                ],
                page_size: 100,
            }),
            25,
        );

        expect(state).toEqual({
            sorting: [{ id: 'column_Name', desc: false }],
            columnVisibility: { column_Name: false },
            filterSets: [
                nameFilter,
                {
                    filters: [
                        {
                            field: 'floating_filter_created_at',
                            value: '2026-01-01',
                            filter_operator:
                                FilterOperator.GreaterThanOrEqualTo,
                        },
                    ],
                    filter_set_operator: FilterSetOperator.And,
                },
            ],
            pageSize: 100,
        });
    });

    it('opens a fixed-date view as fixed dates', () => {
        const fixed = view({
            filter_sets: [
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [
                        {
                            field: 'floating_filter_created_at',
                            value: '2026-07-10',
                            filter_operator:
                                FilterOperator.GreaterThanOrEqualTo,
                        },
                        {
                            field: 'floating_filter_created_at',
                            value: '2026-07-16',
                            filter_operator: FilterOperator.LessThanOrEqualTo,
                        },
                    ],
                },
            ],
        });

        expect(
            floatingValueIn(
                tableStateOf(schema, fixed, 25).filterSets,
                'floating_filter_created_at',
            ),
        ).toEqual({ from: '2026-07-10', to: '2026-07-16' });
    });

    it('clears a part the view saves as empty', () => {
        expect(tableStateOf(schema, view({ sorts: [] }), 25).sorting).toEqual(
            [],
        );
    });

    it('drops only the saved parts naming what the grid no longer has', () => {
        const state = tableStateOf(
            schema,
            view({
                filter_sets: [
                    nameFilter,
                    {
                        filters: [
                            {
                                field: 'column_Gone',
                                value: 'x',
                                filter_operator: FilterOperator.Equals,
                            },
                        ],
                        filter_set_operator: FilterSetOperator.And,
                    },
                    {
                        filters: [
                            {
                                field: 'floating_filter_gone',
                                value: '2026-01-01',
                                filter_operator:
                                    FilterOperator.GreaterThanOrEqualTo,
                            },
                        ],
                        filter_set_operator: FilterSetOperator.And,
                    },
                ],
                sorts: [
                    { field: 'column_Gone', sort_operator: SortOperator.Asc },
                    { field: 'column_Name', sort_operator: SortOperator.Desc },
                    {
                        field: 'column_Is Verified',
                        sort_operator: SortOperator.Asc,
                    },
                ],
                visibility: [
                    { field: 'column_Gone', is_hidden: true },
                    { field: 'column_Id', is_hidden: true },
                ],
            }),
            25,
        );

        expect(state.filterSets).toEqual([nameFilter]);
        expect(state.sorting).toEqual([{ id: 'column_Name', desc: true }]);
        expect(state.columnVisibility).toEqual({
            column_Id: false,
            'column_Updated At': false,
        });
    });

    it('drops a saved filter whose operator its column no longer supports', () => {
        const state = tableStateOf(
            schema,
            view({
                filter_sets: [
                    {
                        filters: [
                            {
                                field: 'column_Id',
                                value: 'x',
                                filter_operator: FilterOperator.Contains,
                            },
                        ],
                        filter_set_operator: FilterSetOperator.And,
                    },
                    {
                        filters: [
                            {
                                field: 'column_Name',
                                value: 'pat',
                                filter_operator: FilterOperator.Contains,
                            },
                            {
                                field: 'column_Name',
                                value: 3,
                                filter_operator: FilterOperator.GreaterThan,
                            },
                        ],
                        filter_set_operator: FilterSetOperator.Or,
                    },
                ],
            }),
            25,
        );

        expect(state.filterSets).toEqual([
            {
                filters: [
                    {
                        field: 'column_Name',
                        value: 'pat',
                        filter_operator: FilterOperator.Contains,
                    },
                ],
                filter_set_operator: FilterSetOperator.Or,
            },
        ]);
    });

    it('keeps a mixed-column OR set and a floating condition inside an OR set', () => {
        const filterSets = [
            {
                filters: [
                    {
                        field: 'column_Name',
                        value: 'pat',
                        filter_operator: FilterOperator.Contains,
                    },
                    {
                        field: 'column_Id',
                        value: 3,
                        filter_operator: FilterOperator.Equals,
                    },
                ],
                filter_set_operator: FilterSetOperator.Or,
            },
            {
                filters: [
                    {
                        field: 'floating_filter_created_at',
                        value: '2026-01-01',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                    {
                        field: 'column_Name',
                        value: 'x',
                        filter_operator: FilterOperator.Contains,
                    },
                ],
                filter_set_operator: FilterSetOperator.Or,
            },
        ];
        const state = tableStateOf(
            schema,
            view({ filter_sets: filterSets }),
            25,
        );

        expect(state.filterSets).toEqual(filterSets);
        expect(viewStateOf(schema, state).filter_sets).toEqual(filterSets);
    });

    it('keeps the schema’s sorts when every saved sort is stale', () => {
        expect(
            tableStateOf(
                schema,
                view({
                    sorts: [
                        {
                            field: 'column_Gone',
                            sort_operator: SortOperator.Asc,
                        },
                    ],
                }),
                25,
            ).sorting,
        ).toEqual([{ id: 'column_Created At', desc: true }]);
    });

    it('keeps a saved filter whose operator the page adds for its field, as a quick filter’s chip', () => {
        const verified = {
            filters: [
                {
                    field: 'column_Is Verified',
                    value: [null],
                    filter_operator: FilterOperator.NotIn,
                },
            ],
            filter_set_operator: FilterSetOperator.And,
        };
        const saved = view({ filter_sets: [verified] });

        expect(tableStateOf(schema, saved, 25).filterSets).toEqual([]);
        expect(
            tableStateOf(
                schema,
                saved,
                25,
                new Map([['column_Is Verified', [FilterOperator.NotIn]]]),
            ).filterSets,
        ).toEqual([verified]);
    });

    describe("with the page's own filter sets", () => {
        const own = [{ ...nameFilter, filters: [{ ...nameFilter.filters[0], value: 'own' }] }];

        it('gives them for the built-in Default view', () => {
            expect(tableStateOf(schema, null, 25, undefined, own).filterSets).toEqual(own);
        });

        it('keeps them under a view whose filters are null', () => {
            expect(tableStateOf(schema, view(), 25, undefined, own).filterSets).toEqual(own);
        });

        it('clears them under a view whose filters are []', () => {
            expect(tableStateOf(schema, view({ filter_sets: [] }), 25, undefined, own).filterSets).toEqual([]);
        });

        it("replaces them with a view's own filter sets", () => {
            expect(tableStateOf(schema, view({ filter_sets: [nameFilter] }), 25, undefined, own).filterSets).toEqual([nameFilter]);
        });
    });
});

describe('viewStateOf', () => {
    it('saves every part concretely, and only the columns shown or hidden differently from the grid', () => {
        expect(viewStateOf(schema, tableStateOf(schema, null, 25))).toEqual({
            filter_sets: [],
            sorts: [
                {
                    field: 'column_Created At',
                    sort_operator: SortOperator.Desc,
                },
            ],
            visibility: [],
            page_size: 25,
        });
        expect(
            viewStateOf(schema, {
                ...tableStateOf(schema, null, 25),
                columnVisibility: { column_Name: false },
            }).visibility,
        ).toEqual([
            { field: 'column_Name', is_hidden: true },
            { field: 'column_Updated At', is_hidden: false },
        ]);
    });

    it('opens a saved state the way it was saved', () => {
        const saved = viewStateOf(schema, {
            sorting: [],
            columnVisibility: { column_Name: false, column_Id: true },
            filterSets: withFloatingValue(
                withColumnFilter([], 'column_Name', {
                    setOperator: FilterSetOperator.Or,
                    filters: [
                        { operator: FilterOperator.Contains, value: 'a' },
                        { operator: FilterOperator.Contains, value: 'b' },
                    ],
                }),
                'floating_filter_created_at',
                { from: '2026-01-01', to: '2026-02-01' },
            ),
            pageSize: 10,
        });

        expect(
            viewStateOf(schema, tableStateOf(schema, view(saved), 25)),
        ).toEqual(saved);
    });
});

describe('requestOf', () => {
    const base = tableStateOf(schema, null, 50);

    function requestFor(
        overrides: Partial<ReturnType<typeof tableStateOf>> = {},
        page = 1,
        baseSets: GridViewState['filter_sets'] = [],
    ) {
        return requestOf(
            viewStateOf(schema, { ...base, sorting: [], ...overrides }),
            page,
            baseSets,
        );
    }

    type ColumnFilter = {
        field: string;
        setOperator: FilterSetOperator;
        filters: ColumnFilterValue[];
    };

    function columnFilter(
        field: string,
        setOperator: FilterSetOperator,
        ...filters: ColumnFilterValue[]
    ): ColumnFilter {
        return { field, setOperator, filters };
    }

    /** The filter sets the column popovers would leave, applied in this order. */
    function columnSets(
        ...applied: ColumnFilter[]
    ): GridViewState['filter_sets'] {
        return applied.reduce<GridViewState['filter_sets']>(
            (sets, { field, setOperator, filters }) =>
                withColumnFilter(sets, field, { setOperator, filters }),
            [],
        );
    }

    it('maps the sorting to sorts (desc flag -> sort_operator) and carries the page and page size', () => {
        const request = requestFor(
            {
                sorting: [
                    { id: 'column_Created At', desc: true },
                    { id: 'column_Name', desc: false },
                ],
                pageSize: 25,
            },
            2,
        );

        expect(request.sorts).toEqual([
            { field: 'column_Created At', sort_operator: 'desc' },
            { field: 'column_Name', sort_operator: 'asc' },
        ]);
        expect(request.per_page).toBe(25);
        expect(request.page).toBe(2);
    });

    it('sends no filter sets when nothing is active', () => {
        expect(requestFor().filter_sets).toEqual([]);
    });

    it('emits one set per column with PHP-shaped keys and no ids', () => {
        expect(
            requestFor({
                filterSets: columnSets(
                    columnFilter('column_Id', FilterSetOperator.And, {
                        operator: FilterOperator.In,
                        value: [1, 2, 3],
                    }),
                    columnFilter('column_Name', FilterSetOperator.And, {
                        operator: FilterOperator.Contains,
                        value: 'acme',
                    }),
                ),
            }).filter_sets,
        ).toEqual([
            {
                filter_set_operator: 'and',
                filters: [
                    {
                        field: 'column_Id',
                        value: [1, 2, 3],
                        filter_operator: 'in',
                    },
                ],
            },
            {
                filter_set_operator: 'and',
                filters: [
                    {
                        field: 'column_Name',
                        value: 'acme',
                        filter_operator: 'contains',
                    },
                ],
            },
        ]);
    });

    it('carries a column set operator of OR with multiple filters', () => {
        expect(
            requestFor({
                filterSets: columnSets(
                    columnFilter(
                        'column_Name',
                        FilterSetOperator.Or,
                        { operator: FilterOperator.Contains, value: 'a' },
                        { operator: FilterOperator.Contains, value: 'b' },
                    ),
                ),
            }).filter_sets,
        ).toEqual([
            {
                filter_set_operator: 'or',
                filters: [
                    {
                        field: 'column_Name',
                        value: 'a',
                        filter_operator: 'contains',
                    },
                    {
                        field: 'column_Name',
                        value: 'b',
                        filter_operator: 'contains',
                    },
                ],
            },
        ]);
    });

    it('skips a column whose filter list is empty', () => {
        expect(
            requestFor({
                filterSets: columnSets(
                    columnFilter('column_Name', FilterSetOperator.And),
                ),
            }).filter_sets,
        ).toEqual([]);
    });

    it('expands a floating date range into its own AND set of gte + lte', () => {
        expect(
            requestFor({
                filterSets: withFloatingValue(
                    [],
                    'floating_filter_created_at',
                    { from: '2026-01-01', to: '2026-01-31' },
                ),
            }).filter_sets,
        ).toEqual([
            {
                filter_set_operator: 'and',
                filters: [
                    {
                        field: 'floating_filter_created_at',
                        value: '2026-01-01',
                        filter_operator: 'gte',
                    },
                    {
                        field: 'floating_filter_created_at',
                        value: '2026-01-31',
                        filter_operator: 'lte',
                    },
                ],
            },
        ]);
    });

    it('omits an empty bound of a range, and a range with neither', () => {
        expect(
            requestFor({
                filterSets: withFloatingValue(
                    withFloatingValue(
                        [],
                        'floating_filter_created_at',
                        { from: '2026-01-01' },
                    ),
                    'floating_filter_updated_at',
                    {},
                ),
            }).filter_sets[0].filters,
        ).toEqual([
            {
                field: 'floating_filter_created_at',
                value: '2026-01-01',
                filter_operator: 'gte',
            },
        ]);
        expect(
            requestFor({
                filterSets: withFloatingValue(
                    [],
                    'floating_filter_created_at',
                    {},
                ),
            }).filter_sets,
        ).toEqual([]);
    });

    it('requests a rolling range as its lower bound alone', () => {
        expect(
            requestFor({
                filterSets: withFloatingValue(
                    [],
                    'floating_filter_created_at',
                    { days: 7 },
                ),
            }).filter_sets[0].filters,
        ).toEqual([
            {
                field: 'floating_filter_created_at',
                value: '-7 days',
                filter_operator: 'gte',
            },
        ]);
    });

    it('puts the base sets first and the floating range set after the column sets', () => {
        const filterSets = requestFor(
            {
                filterSets: withFloatingValue(
                    columnSets(
                        columnFilter('column_Name', FilterSetOperator.And, {
                            operator: FilterOperator.Contains,
                            value: 'acme',
                        }),
                    ),
                    'floating_filter_created_at',
                    { from: '2026-01-01' },
                ),
            },
            1,
            [nameFilter],
        ).filter_sets;

        expect(filterSets).toHaveLength(3);
        expect(filterSets[0]).toBe(nameFilter);
        expect(filterSets[1].filters[0].field).toBe('column_Name');
        expect(filterSets[2].filters[0].field).toBe(
            'floating_filter_created_at',
        );
    });

    it('keeps sets in the order they were applied, and re-applying one unchanged changes nothing', () => {
        const name = columnFilter('column_Name', FilterSetOperator.And, {
            operator: FilterOperator.Contains,
            value: 'a',
        });
        const id = columnFilter('column_Id', FilterSetOperator.And, {
            operator: FilterOperator.Equals,
            value: 3,
        });
        const applied = columnSets(name, id);

        expect(
            requestFor({ filterSets: applied }).filter_sets.map(
                (set) => set.filters[0].field,
            ),
        ).toEqual(['column_Name', 'column_Id']);
        expect(
            requestFor({ filterSets: columnSets(id, name) }).filter_sets.map(
                (set) => set.filters[0].field,
            ),
        ).toEqual(['column_Id', 'column_Name']);

        const reapplied = withColumnFilter(applied, name.field, {
            setOperator: name.setOperator,
            filters: name.filters,
        });

        expect(
            isSameViewState(
                viewStateOf(schema, { ...base, filterSets: applied }),
                viewStateOf(schema, { ...base, filterSets: reapplied }),
            ),
        ).toBe(true);
    });
});

describe('isSameViewState', () => {
    it('ignores the order of an object’s keys, as the database may reorder them', () => {
        const state = viewStateOf(schema, tableStateOf(schema, null, 25));
        const reordered = JSON.parse(
            JSON.stringify({
                page_size: state.page_size,
                visibility: state.visibility.map((entry) => ({
                    is_hidden: entry.is_hidden,
                    field: entry.field,
                })),
                sorts: state.sorts.map((sort) => ({
                    sort_operator: sort.sort_operator,
                    field: sort.field,
                })),
                filter_sets: state.filter_sets,
            }),
        ) as GridViewState;

        expect(isSameViewState(state, reordered)).toBe(true);
        expect(isSameViewState(state, { ...state, page_size: 10 })).toBe(false);
    });
});

describe('sortDatagridViews', () => {
    it('puts the default first, then names ignoring case, then ids', () => {
        expect(
            sortDatagridViews([
                view({ id: 1, name: 'beta' }),
                view({ id: 2, name: 'Alpha' }),
                view({ id: 3, name: 'zed', is_default: true }),
                view({ id: 0, name: 'alpha' }),
            ]).map((entry) => entry.id),
        ).toEqual([3, 0, 2, 1]);
    });
});
