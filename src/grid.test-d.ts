import type {
    GridQuickFilter,
    GridQuickFilterChipsProps,
    GridQuickFilterOption,
    GridRow,
    GridRowMenuProps,
    GridSearch,
    GridSearchInputProps,
    RowMenuItem,
} from './grid';
import {
    GRID_SEARCH_DEBOUNCE_MS,
    GRID_SEARCH_MAX_LENGTH,
    GridQuickFilterChips,
    GridRowMenu,
    GridSearchInput,
    ManagedDataGrid,
    quickFilterChoice,
    ROW_LABEL_MAX_LENGTH,
    searchSetIndex,
    searchTextIn,
    searchTextOf,
    withQuickFilter,
    withSearchText,
} from './grid';
import { FilterOperator } from './headless';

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
