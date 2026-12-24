import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import type {
    ColumnDef,
    ColumnPinningState,
    OnChangeFn,
    RowSelectionState,
    SortingState,
    VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { createContext, useContext, useMemo } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { useUiAdapter } from '../../adapter';
import type { FilterSetPayload } from '../../headless';
import { isFilterableType } from '../../lib/grid/filter-operators';
import {
    columnFilterIn,
    isFilteredElsewhere,
    searchSetIndex,
    withColumnFilter,
} from '../../lib/grid/filter-set-ownership';
import { rowKeyField, schemaToColumnDefs } from '../../lib/grid/schema-to-column-defs';
import type {
    ColumnFilterSet,
    GridColumnSchema,
    GridRow,
    GridSchema,
    RowMenuItem,
} from '../../lib/grid/types';
import type { FetchStatus } from '../../lib/use-visualization-data';
import { Checkbox } from '../checkbox';
import { Table, TableHead, TableHeader, TableRow } from '../table';
import { ColumnFilter } from './column-filter';
import { GridRowMenu } from './grid-row-menu';
import {
    CELL_INSET,
    GridTableBody,
    ROW_MENU_COLUMN_ID,
    SELECT_COLUMN_ID,
} from './grid-table-body';

/**
 * The props of a grid's table alone, for a host that draws its own toolbar,
 * pager and filters around it. Every piece of state is the host's: the table
 * shows what it is given and asks for each change through a callback.
 */
export type GridTableProps<Row extends GridRow = GridRow> = {
    /** The grid's columns, as dashworthy/visualizations sends them. */
    schema: GridSchema;
    /** The rows to show, such as one page of the grid's data. */
    rows: Row[];
    /** The sorts the header arrows show; the host sends them with its data request. */
    sorting: SortingState;
    /** Asked for the next sorting when a header's sort button is clicked. */
    onSortingChange: OnChangeFn<SortingState>;
    /** The grid's one list of filter sets. Each header's popover shows the one set it owns. */
    filterSets: FilterSetPayload[];
    /**
     * Asked for the next list when a header's popover applies or clears its
     * own set, as an update of the list it is applied to. Every other set
     * keeps its place.
     */
    onFilterSetsChange: Dispatch<SetStateAction<FilterSetPayload[]>>;
    /**
     * The fields of the host's quick search, whose own set (see
     * `searchSetIndex`) no header popover edits, and which no header counts
     * as filtering elsewhere. None when left out.
     */
    searchFields?: readonly string[];
    /** Which columns show, by field; a column left out shows. */
    columnVisibility: VisibilityState;
    /**
     * What the body shows: skeleton rows while `loading`, the failure with a
     * Retry when `failed`, a button to confirm when `locked`, and the rows
     * when `ready`.
     */
    status: FetchStatus;
    /** Called from the failure's Retry button. */
    onRetry: () => void;
    /** Opens a row on click, Enter or Space; omit it and rows stay inert, with no tab stop. */
    onRowClick?: (row: Row) => void;
    /** What takes "No results."'s place when there are no rows. Null, false or left out, "No results.". */
    empty?: ReactNode;
    /**
     * The items of each row's ⋯ menu, asked for when it opens, in a last
     * column pinned right, after the schema's own right pins. Each runs with
     * the row. A click or a key in the menu never opens the row.
     */
    rowActions?: (row: Row) => RowMenuItem<Row>[];
    /**
     * What a row's ⋯ button is named for, "Actions for <label>". Without it,
     * or when it gives no text or blank text, the row's key.
     */
    rowLabel?: (row: Row) => string;
    /** The ⋯ column's header, for screen readers only. "Actions" when left out. */
    rowActionsLabel?: string;
    /** Which rows are ticked, by row key, when rows can be selected. None when left out. */
    rowSelection?: RowSelectionState;
    /**
     * Makes rows selectable: a checkbox column first, pinned left, whose
     * header ticks the page. Asked for the next selection on each tick.
     */
    onRowSelectionChange?: OnChangeFn<RowSelectionState>;
};

/** The row menu's items and label, which its cells read: the columns stay the same while the host's functions change. */
const RowMenuContext = createContext<{
    items: (row: GridRow) => RowMenuItem<GridRow>[];
    label: (row: GridRow) => string;
} | null>(null);

/** A row's ⋯ button, from the table's row menu. */
function RowMenuCell({ row }: { row: GridRow }) {
    const menu = useContext(RowMenuContext);

    return menu ? (
        <GridRowMenu row={row} label={menu.label(row)} items={menu.items} />
    ) : null;
}

const NO_SEARCH_FIELDS: readonly string[] = [];
const NO_SELECTION: RowSelectionState = {};

/** The checkbox column and the schema's left pins on the left; the schema's right pins, then the ⋯ column, on the right. */
function pinningOf(
    schema: GridSchema,
    isSelectable: boolean,
    hasRowMenu: boolean,
): ColumnPinningState {
    return {
        left: [
            ...(isSelectable ? [SELECT_COLUMN_ID] : []),
            ...schema.columns
                .filter((c) => c.pin === 'left')
                .map((c) => c.field),
        ],
        right: [
            ...schema.columns
                .filter((c) => c.pin === 'right')
                .map((c) => c.field),
            ...(hasRowMenu ? [ROW_MENU_COLUMN_ID] : []),
        ],
    };
}

/**
 * A grid's table alone: its header, with each column's sort button and
 * filter popover, and its body (see `GridTableBody`), with no toolbar,
 * pager, views or sheet. Every piece of state is controlled, so a host can
 * draw its own toolbar around it.
 *
 * The TanStack table stays inside: under the React Compiler a host cannot
 * keep one itself, as the compiler would hold on to what its methods last
 * answered. The header is sticky and muted, so put the table in a box that
 * scrolls, with `[&_[data-slot=table-container]]:overflow-visible`, for the
 * header to stick to that box. Date and time cells are shown in the
 * adapter's `timezone`.
 */
export function GridTable<Row extends GridRow = GridRow>({
    schema,
    rows,
    sorting,
    onSortingChange,
    filterSets,
    onFilterSetsChange,
    searchFields = NO_SEARCH_FIELDS,
    columnVisibility,
    status,
    onRetry,
    onRowClick,
    empty,
    rowActions,
    rowLabel,
    rowActionsLabel = 'Actions',
    rowSelection = NO_SELECTION,
    onRowSelectionChange,
}: GridTableProps<Row>) {
    const isSelectable = onRowSelectionChange !== undefined;
    const hasRowMenu = rowActions !== undefined;
    const keyField = rowKeyField(schema);
    const columnSchemas = useMemo(
        () =>
            Object.fromEntries(
                schema.columns.map((c) => [c.field, c]),
            ) as Record<string, GridColumnSchema>,
        [schema],
    );

    // The quick search's own set, which no column popover takes.
    const searchIndex = searchSetIndex(filterSets, searchFields);

    // Each column popover shows the one set it owns (see filter-set-ownership).
    const columnFilters = useMemo(
        () =>
            schema.columns.flatMap((column) => {
                const value = columnFilterIn(
                    filterSets,
                    column.field,
                    searchIndex,
                );

                return value ? [{ id: column.field, value }] : [];
            }),
        [schema, filterSets, searchIndex],
    );

    // Columns also used in a set only an Advanced builder edits: their popover says so.
    const filteredElsewhere = useMemo(
        () =>
            new Set(
                schema.columns
                    .map((column) => column.field)
                    .filter((field) =>
                        isFilteredElsewhere(filterSets, field, searchIndex),
                    ),
            ),
        [schema, filterSets, searchIndex],
    );

    const columnPinning = useMemo(
        () => pinningOf(schema, isSelectable, hasRowMenu),
        [schema, isSelectable, hasRowMenu],
    );

    // Date and time cells are shown in the host's timezone.
    const { timezone } = useUiAdapter();
    const columns = useMemo<ColumnDef<GridRow>[]>(() => {
        const schemaColumns = schemaToColumnDefs(schema, {
            timeZone: timezone,
        });
        const columnDefs: ColumnDef<GridRow>[] = hasRowMenu
            ? [
                  ...schemaColumns,
                  {
                      id: ROW_MENU_COLUMN_ID,
                      enableSorting: false,
                      enableHiding: false,
                      header: () => <span className="sr-only">{rowActionsLabel}</span>,
                      cell: ({ row }) => <RowMenuCell row={row.original} />,
                  },
              ]
            : schemaColumns;

        if (!isSelectable) {
            return columnDefs;
        }

        const selectColumn: ColumnDef<GridRow> = {
            id: SELECT_COLUMN_ID,
            enableSorting: false,
            enableHiding: false,
            header: ({ table }) => (
                <Checkbox
                    aria-label="Select page"
                    checked={
                        table.getIsSomePageRowsSelected()
                            ? 'indeterminate'
                            : table.getIsAllPageRowsSelected()
                    }
                    onCheckedChange={(value) =>
                        table.toggleAllPageRowsSelected(!!value)
                    }
                />
            ),
            cell: ({ row }) => (
                <Checkbox
                    aria-label="Select row"
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(!!value)}
                />
            ),
        };

        return [selectColumn, ...columnDefs];
    }, [schema, isSelectable, timezone, hasRowMenu, rowActionsLabel]);

    const rowMenu = useMemo(
        () =>
            rowActions
                ? {
                      items: rowActions as (row: GridRow) => RowMenuItem<GridRow>[],
                      // A label that is not text, or is blank, gives way to the row's key, so a host's bad value never throws.
                      label: (row: GridRow) => {
                          const given: unknown = rowLabel?.(row as Row);

                          return typeof given === 'string' && given.trim() !== ''
                              ? given
                              : String(row[keyField] ?? '');
                      },
                  }
                : null,
        [rowActions, rowLabel, keyField],
    );

    const table = useReactTable<GridRow>({
        data: rows,
        columns,
        state: {
            sorting,
            columnVisibility,
            columnFilters,
            columnPinning,
            rowSelection,
        },
        getRowId: (row) => String(row[keyField]),
        manualSorting: true,
        manualFiltering: true,
        manualPagination: true,
        enableRowSelection: isSelectable,
        onSortingChange,
        onRowSelectionChange,
        getCoreRowModel: getCoreRowModel(),
    });

    return (
        <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted">
                {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id}>
                        {headerGroup.headers.map((header) => {
                            const columnSchema = columnSchemas[header.column.id];
                            const canSort = header.column.getCanSort();
                            const sorted = header.column.getIsSorted();

                            return (
                                <TableHead key={header.id} className={CELL_INSET}>
                                    <div className="flex items-center gap-1">
                                        {canSort ? (
                                            <button
                                                type="button"
                                                className="flex items-center gap-1 font-medium"
                                                onClick={() => header.column.toggleSorting()}
                                            >
                                                {flexRender(
                                                    header.column.columnDef.header,
                                                    header.getContext(),
                                                )}
                                                {sorted === 'asc' ? (
                                                    <ArrowUp className="size-3.5" />
                                                ) : sorted === 'desc' ? (
                                                    <ArrowDown className="size-3.5" />
                                                ) : (
                                                    <ArrowUpDown className="size-3.5 opacity-50" />
                                                )}
                                            </button>
                                        ) : (
                                            flexRender(
                                                header.column.columnDef.header,
                                                header.getContext(),
                                            )
                                        )}
                                        {columnSchema &&
                                            columnSchema.is_filterable &&
                                            isFilterableType(columnSchema.type) && (
                                                <ColumnFilter
                                                    column={columnSchema}
                                                    filteredElsewhere={filteredElsewhere.has(
                                                        header.column.id,
                                                    )}
                                                    value={
                                                        header.column.getFilterValue() as
                                                            | ColumnFilterSet
                                                            | undefined
                                                    }
                                                    onChange={(value) =>
                                                        onFilterSetsChange((sets) =>
                                                            withColumnFilter(
                                                                sets,
                                                                header.column.id,
                                                                value,
                                                                searchSetIndex(sets, searchFields),
                                                            ),
                                                        )
                                                    }
                                                />
                                            )}
                                    </div>
                                </TableHead>
                            );
                        })}
                    </TableRow>
                ))}
            </TableHeader>
            <RowMenuContext.Provider value={rowMenu}>
                <GridTableBody
                    table={table}
                    status={status}
                    onRetry={onRetry}
                    onRowClick={onRowClick}
                    empty={empty}
                />
            </RowMenuContext.Provider>
        </Table>
    );
}
