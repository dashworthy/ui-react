import type {
    GridQuickFilter,
    GridSchema,
    GridQuickFilterChipsProps,
    GridQuickFilterOption,
    GridRow,
    GridRowMenuProps,
    GridSearch,
    GridSearchInputProps,
    GridTableProps,
    RowMenuItem,
} from './grid';
import {
    GRID_SEARCH_DEBOUNCE_MS,
    GRID_SEARCH_MAX_LENGTH,
    GridQuickFilterChips,
    GridRowMenu,
    GridSearchInput,
    GridTable,
    GridTableBody,
    ManagedDataGrid,
    tableStateOf,
    useGridTableState,
    quickFilterChoice,
    ROW_LABEL_MAX_LENGTH,
    searchSetIndex,
    searchTextIn,
    searchTextOf,
    withQuickFilter,
    withSearchText,
} from './grid';
import { FilterOperator } from './headless';
import { createElement } from 'react';

// tsc (npm run typecheck) fails here if the grid entry stops exporting a part of its quick search, quick filter or row menu.
export type GridQuickPublicTypes = [
    GridQuickFilter,
    GridQuickFilterChipsProps,
    GridQuickFilterOption,
    GridRowMenuProps,
    GridSearch,
    GridSearchInputProps,
    RowMenuItem,
];

export const gridQuickPublicValues = [
    GRID_SEARCH_DEBOUNCE_MS,
    GRID_SEARCH_MAX_LENGTH,
    GridQuickFilterChips,
    GridRowMenu,
    GridSearchInput,
    quickFilterChoice,
    ROW_LABEL_MAX_LENGTH,
    searchSetIndex,
    searchTextIn,
    searchTextOf,
    withQuickFilter,
    withSearchText,
] as const;

type Person = GridRow & { column_Name: string };
type GridProps = Parameters<typeof ManagedDataGrid<Person>>[0];

// The props a page passes, typed by its rows: rowActions and rowLabel get the page's own row type.
export const quickProps = {
    search: { label: 'Search', placeholder: 'Search name or email', fields: ['column_Name', 'column_Email'] },
    quickFilter: {
        label: 'Role',
        field: 'column_Role',
        options: [
            { label: 'All', filter: null },
            { label: 'Admin', filter: { operator: FilterOperator.In, value: ['admin'] } },
        ],
    },
    rowActions: (row: Person) => [{ label: `Open ${row.column_Name}`, run: (picked: Person) => picked.column_Name.length, destructive: false }],
    rowLabel: (row: Person) => row.column_Name,
} satisfies Pick<GridProps, 'search' | 'quickFilter' | 'rowActions' | 'rowLabel'>;

// The empty slot is any node, the page's own words and add button, and GridTableBody takes the same; null or false draws "No results.".
export const emptySlots = [
    { empty: createElement('p', null, 'No workers yet') },
    { empty: 'No workers yet' },
    { empty: null },
    { empty: false },
    {},
] satisfies Pick<GridProps, 'empty'>[];
export const bodyEmpty = { empty: createElement('p', null, 'No workers yet') } satisfies Pick<
    Parameters<typeof GridTableBody>[0],
    'empty'
>;

// A row menu item can be disabled, with an optional reason the menu shows as a tooltip and as its description.
export const disabledItems = [
    { label: 'Rename', disabled: true, disabledReason: 'Only an owner can rename a member', run: (row: Person) => row.column_Name.length },
    { label: 'Remove', disabled: false, run: (row: Person) => row.column_Name.length },
] satisfies RowMenuItem<Person>[];

// A page opens with a chip pressed by its label, beside its page size.
export const openingState = { pageSize: 25, quickFilter: 'Active' } satisfies NonNullable<GridProps['initialState']>;

// The page's own filter sets: tableStateOf's own, and the table state hook's openingFilterSets.
const pageSchema: GridSchema = { visualization_key: 'grids.workers', columns: [], floating_filters: [], default_sorts: [] };
export const ownState = tableStateOf(pageSchema, null, 25, undefined, []);
export const openingOptions = {
    schema: pageSchema,
    pageSize: 25,
    baseFilterKey: '[]',
    openingFilterSets: [],
} satisfies Parameters<typeof useGridTableState>[0];

// The table alone, for a host that draws its own toolbar: tsc fails here if the grid entry stops exporting GridTable or
// its props, or if a host's own row type stops reaching its row callbacks.
export const gridTableProps = {
    schema: pageSchema,
    rows: [] as Person[],
    sorting: [{ id: 'column_Name', desc: false }],
    onSortingChange: () => {},
    filterSets: [],
    onFilterSetsChange: () => {},
    searchFields: ['column_Name'] as const,
    columnVisibility: { column_Email: false },
    status: 'ready',
    onRetry: () => {},
    onRowClick: (row: Person) => void row.column_Name.length,
    empty: createElement('p', null, 'No workers yet'),
    rowActions: (row: Person) => [{ label: `Open ${row.column_Name}`, run: (picked: Person) => void picked.column_Name.length }],
    rowLabel: (row: Person) => row.column_Name,
    rowActionsLabel: 'Row actions',
    rowSelection: {},
    onRowSelectionChange: () => {},
} satisfies GridTableProps<Person>;
export const gridTable = createElement(GridTable<Person>, gridTableProps);
