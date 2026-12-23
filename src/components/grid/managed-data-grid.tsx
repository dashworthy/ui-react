import {
    flexRender,
    getCoreRowModel,
    useReactTable,
} from '@tanstack/react-table';
import type { ColumnDef, ColumnPinningState } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Plus, SlidersHorizontal } from 'lucide-react';
import { FilterOperator, SortOperator } from '../../headless';
import {
    createContext,
    useContext,
    useEffect,
    useEffectEvent,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import type { ReactNode, Ref } from 'react';
import { useUiAdapter } from '../../adapter';
import { ConfirmToView } from '../confirm-to-view';
import { Toolbar, ToolbarItemKind } from '../toolbar';
import { bindGridToolbarItems } from '../../lib/grid/bind-grid-toolbar-items';
import { isSameViewState, requestOf } from '../../lib/grid/datagrid-views';
import type { DatagridViewRoutes } from '../../lib/grid/datagrid-views';
import { isFilterableType } from '../../lib/grid/filter-operators';
import { activeRangeCount } from '../../lib/grid/floating-range-format';
import { GridSelectionProvider } from '../../lib/grid/grid-selection-context';
import {
    rowKeyField,
    schemaToColumnDefs,
} from '../../lib/grid/schema-to-column-defs';
import type {
    ColumnFilterSet,
    GridColumnSchema,
    GridPrimaryAction,
    GridQuickFilter,
    GridRequestFilterSet,
    GridRow,
    GridSchema,
    GridSearch,
    GridToolbarItem,
    RowMenuItem,
} from '../../lib/grid/types';
import { useGridData } from '../../lib/grid/use-grid-data';
import { useGridTableState } from '../../lib/grid/use-grid-table-state';
import { useGridViews } from '../../lib/grid/use-grid-views';
import { useRetainedSelection } from '../../lib/grid/use-retained-selection';
import type { FetchStatus } from '../../lib/use-visualization-data';
import { cn } from '../../lib/utils';
import { useVisualizationSchema } from '../../lib/widgets/use-visualization-schema';
import { Table, TableHead, TableHeader, TableRow } from '../table';
import { Skeleton } from '../skeleton';
import { Checkbox } from '../checkbox';
import {
    columnFilterIn,
    floatingValueIn,
    isFilteredElsewhere,
    quickFilterChoice,
    searchSetIndex,
    searchTextIn,
    withColumnFilter,
    withFloatingValue,
    withQuickFilter,
    withSearchText,
} from '../../lib/grid/filter-set-ownership';
import { Button } from '../button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../sheet';
import { FilterSortBuilder } from './filter-sort-builder';
import type { FilterSortValue } from './filter-sort-builder';
import { ColumnFilter } from './column-filter';
import { FloatingFilterSidebar } from './floating-filter-sidebar';
import type { FloatingRangeValue } from './floating-filter-sidebar';
import { GridColumnsMenu } from './grid-columns-menu';
import { GridFiltersToggle } from './grid-filters-toggle';
import { GridPager } from './grid-pager';
import { GridQuickFilterChips } from './grid-quick-filter';
import { GridSearchInput } from './grid-search';
import { GridSelectionCount } from './grid-selection-count';
import { GridRowMenu } from './grid-row-menu';
import {
    CELL_INSET,
    GridTableBody,
    ROW_MENU_COLUMN_ID,
    SELECT_COLUMN_ID,
} from './grid-table-body';
import { GridViewPicker } from './grid-view-picker';

/**
 * 'page' is a full grid page: bordered toolbar chrome, an in-flow floating-filter
 * sidebar, and a selection column when `selectable`. 'embedded' is a grid rendered inside a
 * dashboard widget: no toolbar row and no row selection. The widget's settings
 * decide its columns and sorts, and its saved filters reach the grid as
 * `baseFilterSets`. The widget's card is its box, so an embedded table has no
 * border of its own and runs edge to edge, insetting its pager by the card's
 * padding. Both variants share a gray header row and inset outer columns.
 */
type GridVariant = 'page' | 'embedded';

/**
 * What a grid's `ref` holds. `refetch()` posts the grid's current request
 * again (same page, page size, sorts and filters) and settles once the new
 * rows are applied; the rows on screen, the person's filters, sorts, page and
 * selection stay as they are. A host calls it after a write, rather than
 * remounting the grid.
 *
 * `deselect(rows)` drops rows from the selection, matched by the schema's row
 * key, including rows selected on another page. Rows that are not selected are
 * ignored, and so are rows without the schema's row key, with no warning. A
 * host calls it for the rows it deleted, so they are no longer counted or
 * acted on as selected; the other selected rows stay selected.
 */
export type ManagedDataGridHandle = {
    refetch: () => Promise<void>;
    deselect: (rows: readonly GridRow[]) => void;
};

type ManagedDataGridProps<Row extends GridRow = GridRow> = {
    dataUrl: string;
    /**
     * Url to fetch the schema from when `schema` isn't pushed as a prop (e.g.
     * a dashboard widget, where which grids exist is data, not known at
     * server-render time). Ignored when `schema` is present.
     */
    schemaUrl?: string;
    /** Pushed schema, e.g. via an Inertia prop. Takes priority over `schemaUrl`. */
    schema?: GridSchema;
    variant?: GridVariant;
    /**
     * The grid's views routes (its generated module's `views`), for a page
     * grid whose schema keeps saved views. Without them the grid has no
     * picker. An embedded grid never lists views.
     */
    views?: DatagridViewRoutes;
    /**
     * Opts a page grid into row selection: a checkbox column, selectable rows
     * and the toolbar's selected count, for a page whose toolbar acts on the
     * selected rows. Off, rows cannot be selected, as in the embedded
     * variant, which never selects rows.
     */
    selectable?: boolean;
    /**
     * The page's add action: the first toolbar item, an icon button with the
     * standard Plus icon, before the edit and delete icon buttons and the
     * selection Actions menu.
     */
    primaryAction?: GridPrimaryAction;
    /** Config items for the start (left) toolbar group. */
    toolbarStartItems?: GridToolbarItem<Row>[];
    /**
     * How the grid opens: `pageSize` rows a page, and `quickFilter`, the
     * label of the chip pressed at start. That chip is the page's own setup:
     * the first request carries its filter, the person can still press All
     * or another chip, Default goes back to it, and a saved view that sets
     * its own filters wins over it (one that leaves them null keeps it). A
     * label no option bears, or an embedded grid, presses none.
     */
    initialState?: { pageSize?: number; quickFilter?: string };
    toolbarStart?: React.ReactNode;
    /**
     * Called with the row behind a clicked (or keyboard-activated) table row.
     * Omit it and rows stay inert — no pointer affordance, no tab stop — so
     * grids that have nothing to open are unaffected.
     */
    onRowClick?: (row: Row) => void;
    /**
     * Filter sets the grid always applies, sent ahead of its own column and
     * floating filters in every data request, e.g. a dashboard widget's saved
     * filters. They are not shown in the grid's own filter controls.
     */
    baseFilterSets?: GridRequestFilterSet[];
    /** Receives the grid's handle, to reload its rows and deselect rows (see `ManagedDataGridHandle`). */
    ref?: Ref<ManagedDataGridHandle>;
    /**
     * A quick search box, first on a page grid's toolbar. What is typed is
     * one OR set in the grid's filter list, `contains` the text on each of
     * `fields`, so a saved view keeps it and applying the view shows it
     * again. An embedded grid has no toolbar, and so no search.
     */
    search?: GridSearch;
    /**
     * Chips on a page grid's toolbar, after the search, one pressed at a
     * time, each setting `field`'s filter to its own (`null`, such as All,
     * clears it). A chip's filter is the field's column set, the one its
     * popover edits, so a saved view keeps it, and the chip pressed is the
     * option whose filter that set is: none when the popover set another.
     */
    quickFilter?: GridQuickFilter;
    /**
     * The items of each row's ⋯ menu, in a last column pinned right, asked
     * for when that row's menu opens. Each runs with the row. A click or a
     * key in the menu never opens the row (`onRowClick`) or selects it.
     */
    rowActions?: (row: Row) => RowMenuItem<Row>[];
    /**
     * What a row's ⋯ button is named for, "Actions for <label>", such as the
     * person's name. Without it, or when it gives no text or blank text, the
     * row's key.
     */
    rowLabel?: (row: Row) => string;
    /**
     * What the body shows when the grid holds no rows and nothing narrows
     * them, such as the page's words and its add button. Narrowing is any
     * filter set the person or a saved view set: search text, a pressed
     * chip, a column or floating filter, an Advanced set. While anything
     * narrows the rows the body says "No results." as before, so the slot
     * never says a filtered list is empty. `baseFilterSets` are the page's
     * own scope and do not count, and nor does the chip pressed at start
     * (`initialState.quickFilter`), which is the page's own setup: word the
     * slot for it. Never shown while the rows load, fail or are locked.
     * Null, false or left out, "No results.".
     */
    empty?: ReactNode;
};

/** The row menu's items and label, which its cells read: the columns stay the same while the page's functions change. */
const RowMenuContext = createContext<{
    items: (row: GridRow) => RowMenuItem<GridRow>[];
    label: (row: GridRow) => string;
} | null>(null);

/** A row's ⋯ button, from the grid's row menu. */
function RowMenuCell({ row }: { row: GridRow }) {
    const menu = useContext(RowMenuContext);

    return menu ? (
        <GridRowMenu row={row} label={menu.label(row)} items={menu.items} />
    ) : null;
}

const NO_BASE_FILTER_SETS: GridRequestFilterSet[] = [];

/** The page size of a grid whose page names none. */
const DEFAULT_PAGE_SIZE = 50;

function initialPinning(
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

type ManagedDataGridTableProps<Row extends GridRow = GridRow> = Omit<
    ManagedDataGridProps<Row>,
    'schema' | 'schemaUrl' | 'variant'
> & {
    schema: GridSchema;
    variant: GridVariant;
};

/**
 * Renders the grid table itself. Requires a resolved `schema` — callers that
 * only have a `schemaUrl` go through `SchemaFetchingGrid` first.
 */
function ManagedDataGridTable<Row extends GridRow = GridRow>({
    dataUrl,
    schema,
    variant,
    primaryAction,
    toolbarStartItems = [],
    initialState,
    toolbarStart,
    onRowClick,
    baseFilterSets = NO_BASE_FILTER_SETS,
    selectable = false,
    views,
    ref,
    search,
    quickFilter: givenQuickFilter,
    rowActions,
    rowLabel,
    empty,
}: ManagedDataGridTableProps<Row>) {
    const activeSchema = schema;
    const isEmbedded = variant === 'embedded';
    const isSelectable = selectable && !isEmbedded;
    const columnSchemas = useMemo(
        () =>
            Object.fromEntries(
                activeSchema.columns.map((c) => [c.field, c]),
            ) as Record<string, GridColumnSchema>,
        [activeSchema],
    );

    const pageSizeOfPage = initialState?.pageSize ?? DEFAULT_PAGE_SIZE;

    // The caller may hand a fresh but equal array on every render, so the
    // request follows the sets' contents, not their identity.
    const baseFilterKey = JSON.stringify(baseFilterSets);
    const stableBaseFilterSets = useMemo<GridRequestFilterSet[]>(
        () => JSON.parse(baseFilterKey),
        [baseFilterKey],
    );

    // The search's fields, each once, in the page's order; none without a search, or on an embedded grid.
    const searchKey = JSON.stringify(
        isEmbedded || !search ? [] : [...new Set(search.fields)],
    );
    const searchFields = useMemo<string[]>(
        () => JSON.parse(searchKey),
        [searchKey],
    );

    const quickFilter = isEmbedded ? undefined : givenQuickFilter;
    // The field and operators of the quick filter's chips, as one key: the page may hand a fresh but equal object each render.
    const chipKey = JSON.stringify(
        quickFilter
            ? [
                  quickFilter.field,
                  quickFilter.options.flatMap((option) =>
                      option.filter ? [option.filter.operator] : [],
                  ),
              ]
            : null,
    );

    // The operators the page sends beyond a field's type, which a view applied keeps.
    const addedOperators = useMemo(() => {
        const added = new Map<string, FilterOperator[]>(
            searchFields.map((field) => [field, [FilterOperator.Contains]]),
        );
        const chips = JSON.parse(chipKey) as [string, FilterOperator[]] | null;

        if (chips) {
            added.set(chips[0], [...(added.get(chips[0]) ?? []), ...chips[1]]);
        }

        return added;
    }, [searchFields, chipKey]);

    // The chip pressed at start, as the field's column set: the page's own filter sets, read once.
    const openingChip = quickFilter?.options.find(
        (option) => option.label === initialState?.quickFilter,
    );
    const tableState = useGridTableState({
        schema: activeSchema,
        pageSize: pageSizeOfPage,
        baseFilterKey,
        addedOperators,
        openingFilterSets:
            quickFilter && openingChip?.filter
                ? withQuickFilter([], quickFilter.field, openingChip.filter)
                : [],
    });
    const {
        sorting,
        setSorting,
        columnVisibility,
        setColumnVisibility,
        filterSets,
        setFilterSets,
        perPage,
        page,
    } = tableState;

    // The quick search's own set, which no column popover takes.
    const searchIndex = searchSetIndex(filterSets, searchFields);

    // The column popovers and the floating sidebar each show the one set they own (see filter-set-ownership).
    const columnFilters = useMemo(
        () =>
            activeSchema.columns.flatMap((column) => {
                const value = columnFilterIn(
                    filterSets,
                    column.field,
                    searchIndex,
                );

                return value ? [{ id: column.field, value }] : [];
            }),
        [activeSchema, filterSets, searchIndex],
    );
    const floatingValues = useMemo(
        () =>
            Object.fromEntries(
                activeSchema.floating_filters.flatMap((filter) => {
                    const value = floatingValueIn(filterSets, filter.field);

                    return value ? [[filter.field, value]] : [];
                }),
            ) as Record<string, FloatingRangeValue>,
        [activeSchema, filterSets],
    );

    const hasRowMenu = rowActions !== undefined;
    const columnPinning = useMemo(
        () => initialPinning(activeSchema, isSelectable, hasRowMenu),
        [activeSchema, isSelectable, hasRowMenu],
    );
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);

    // Only a page grid whose schema keeps views (`views: true`) and whose
    // page hands it views routes has them; an embedded grid never asks. The
    // views list goes out first and the data request waits for it, so the
    // grid opens with the actor's default view applied and fetches once.
    const gridViews = useGridViews({
        routes:
            !isEmbedded && activeSchema.views === true ? (views ?? null) : null,
        initialState: tableState.openingViewState,
        currentState: tableState.viewState,
        applyView: tableState.applyView,
    });
    const viewsLoading = gridViews.status === 'loading';

    const keyField = rowKeyField(activeSchema);

    // Derive the request and fetch.
    const request = useMemo(
        () => requestOf(tableState.viewState, page, stableBaseFilterSets),
        [tableState.viewState, page, stableBaseFilterSets],
    );
    const { rows, meta, status, refetch } = useGridData(
        dataUrl,
        request,
        !viewsLoading,
    );

    // A reload after a delete can find the page past the last one (the
    // paginator answers the page asked for, with no rows): move back to the
    // last page, which posts once more. A paginator never counts fewer than
    // one page.
    const lastPage =
        meta?.last_page === undefined ? null : Math.max(1, meta.last_page);
    const isPastLastPage =
        meta !== null &&
        lastPage !== null &&
        meta.current_page > lastPage &&
        page > lastPage;
    const moveToLastPage = useEffectEvent((last: number) =>
        tableState.setPage(last),
    );

    useEffect(() => {
        if (isPastLastPage && lastPage !== null) {
            moveToLastPage(lastPage);
        }
    }, [isPastLastPage, lastPage]);

    // The body skeletons while the views list loads and while the first page
    // loads; a later request keeps the rows on screen until the new ones land.
    const bodyStatus: FetchStatus = viewsLoading
        ? 'loading'
        : status === 'loading' && rows.length > 0
          ? 'ready'
          : status;

    // The empty slot, only when the grid counts no rows at all and its own filter sets are none or the page's own (a chip pressed at start).
    const filterSetsNow = tableState.viewState.filter_sets;
    const isNarrowed =
        filterSetsNow.length > 0 &&
        !isSameViewState(
            { ...tableState.openingViewState, filter_sets: filterSetsNow },
            tableState.openingViewState,
        );
    const emptySlot = isNarrowed || meta?.total !== 0 ? undefined : empty;

    const { rowSelection, setRowSelection, selectedRows, deselect } =
        useRetainedSelection(rows as Row[], keyField);

    // One handle for the grid's life: a host that kept it from an earlier
    // render still reloads the request the grid shows now, and deselects from
    // the selection it holds now.
    const latest = useRef({ refetch, deselect });

    useLayoutEffect(() => {
        latest.current = { refetch, deselect };
    });
    useImperativeHandle(
        ref,
        () => ({
            refetch: () => latest.current.refetch(),
            deselect: (gone) => latest.current.deselect(gone),
        }),
        [],
    );

    // Date and time cells are shown in the host's timezone.
    const { timezone } = useUiAdapter();
    const columns = useMemo<ColumnDef<GridRow>[]>(() => {
        const schemaColumns = schemaToColumnDefs(activeSchema, {
            timeZone: timezone,
        });
        const columnDefs: ColumnDef<GridRow>[] = hasRowMenu
            ? [
                  ...schemaColumns,
                  {
                      id: ROW_MENU_COLUMN_ID,
                      enableSorting: false,
                      enableHiding: false,
                      header: () => <span className="sr-only">Actions</span>,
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
    }, [activeSchema, isSelectable, timezone, hasRowMenu]);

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
        onSortingChange: setSorting,
        onColumnVisibilityChange: setColumnVisibility,
        onRowSelectionChange: setRowSelection,
        getCoreRowModel: getCoreRowModel(),
    });

    const hasFloating = activeSchema.floating_filters.length > 0;

    // Fields also used in a set only the Advanced builder edits: their popover or sidebar row says so.
    const filteredElsewhere = useMemo(
        () =>
            new Set(
                [
                    ...activeSchema.columns.map((column) => column.field),
                    ...activeSchema.floating_filters.map((filter) => filter.field),
                ].filter((field) =>
                    isFilteredElsewhere(filterSets, field, searchIndex),
                ),
            ),
        [activeSchema, filterSets, searchIndex],
    );
    const advancedCount = filterSets.length + sorting.length;

    const applyAdvanced = (value: FilterSortValue) => {
        setFilterSets(value.filterSets);
        setSorting(
            value.sorts.map((sort) => ({
                id: sort.field,
                desc: sort.sort_operator === SortOperator.Desc,
            })),
        );
        setAdvancedOpen(false);
    };

    const onFloatingChange = (field: string, value: FloatingRangeValue) =>
        setFilterSets((sets) => withFloatingValue(sets, field, value));

    const clearFloating = () =>
        setFilterSets((sets) =>
            activeSchema.floating_filters.reduce(
                (remaining, filter) =>
                    withFloatingValue(remaining, filter.field, undefined),
                sets,
            ),
        );

    const searchBox =
        search && searchFields.length > 0 ? (
            <GridSearchInput
                label={search.label}
                placeholder={search.placeholder}
                value={searchTextIn(filterSets, searchFields)}
                onSearch={(text) =>
                    setFilterSets((sets) =>
                        withSearchText(sets, searchFields, text),
                    )
                }
            />
        ) : null;

    const chips = quickFilter ? (
        <GridQuickFilterChips
            quickFilter={quickFilter}
            pressed={quickFilterChoice(filterSets, quickFilter, searchIndex)}
            onPick={(index) => {
                const option = quickFilter.options[index];

                setFilterSets((sets) =>
                    withQuickFilter(
                        sets,
                        quickFilter.field,
                        option.filter,
                        searchSetIndex(sets, searchFields),
                    ),
                );
            }}
        />
    ) : null;

    // Only a page has a toolbar row; an embedded grid builds none.
    const toolbar = isEmbedded ? null : (
        <Toolbar
            lead={
                searchBox || chips ? (
                    <>
                        {searchBox}
                        {chips}
                    </>
                ) : undefined
            }
            startItems={[
                ...(primaryAction && primaryAction.visible !== false
                    ? [
                          {
                              kind: ToolbarItemKind.Button as const,
                              label: primaryAction.label,
                              icon: <Plus className="size-4" />,
                              run: () => primaryAction.run(),
                          },
                      ]
                    : []),
                ...bindGridToolbarItems(
                    toolbarStartItems as GridToolbarItem[],
                    selectedRows,
                ),
            ]}
            start={
                <>
                    {toolbarStart}
                    {isSelectable && <GridSelectionCount />}
                </>
            }
            end={
                <>
                    {viewsLoading && (
                        <Skeleton
                            className="h-8 w-28"
                            data-testid="grid-view-picker-loading"
                        />
                    )}
                    {gridViews.status === 'ready' && (
                        <GridViewPicker views={gridViews} />
                    )}
                    <Button
                        variant={advancedCount > 0 ? 'secondary' : 'outline'}
                        size="sm"
                        onClick={() => setAdvancedOpen(true)}
                    >
                        <SlidersHorizontal className="size-4" />
                        Advanced
                        {advancedCount > 0 && (
                            <span className="tabular-nums">
                                ({advancedCount})
                            </span>
                        )}
                    </Button>
                    {hasFloating && (
                        <GridFiltersToggle
                            active={filtersOpen}
                            activeCount={activeRangeCount(floatingValues)}
                            onToggle={() => setFiltersOpen((open) => !open)}
                        />
                    )}
                    <GridColumnsMenu
                        table={table}
                        columnVisibility={columnVisibility}
                    />
                </>
            }
        />
    );

    return (
        <GridSelectionProvider selectedRows={selectedRows}>
            <div
                className={cn(
                    'flex min-h-0 flex-1 flex-col',
                    isEmbedded ? 'gap-0' : 'gap-3',
                )}
            >
                {toolbar && (
                    <div data-testid="grid-toolbar-page">{toolbar}</div>
                )}

                <div className="flex min-h-0 flex-1 flex-col gap-4 md:flex-row">
                    {!isEmbedded && filtersOpen && hasFloating && (
                        <FloatingFilterSidebar
                            floatingFilters={activeSchema.floating_filters}
                            values={floatingValues}
                            onChange={onFloatingChange}
                            onClearAll={clearFloating}
                            filteredElsewhere={filteredElsewhere}
                            onClose={() => setFiltersOpen(false)}
                        />
                    )}

                    <div
                        className={cn(
                            'min-w-0 flex-1 overflow-auto [&_[data-slot=table-container]]:overflow-visible',
                            !isEmbedded && 'rounded-md border',
                        )}
                    >
                        <Table>
                            <TableHeader className="sticky top-0 z-10 bg-muted">
                                {table.getHeaderGroups().map((headerGroup) => (
                                    <TableRow key={headerGroup.id}>
                                        {headerGroup.headers.map((header) => {
                                            const columnSchema =
                                                columnSchemas[header.column.id];
                                            const canSort =
                                                header.column.getCanSort();
                                            const sorted =
                                                header.column.getIsSorted();

                                            return (
                                                <TableHead
                                                    key={header.id}
                                                    className={CELL_INSET}
                                                >
                                                    <div className="flex items-center gap-1">
                                                        {canSort ? (
                                                            <button
                                                                type="button"
                                                                className="flex items-center gap-1 font-medium"
                                                                onClick={() =>
                                                                    header.column.toggleSorting()
                                                                }
                                                            >
                                                                {flexRender(
                                                                    header
                                                                        .column
                                                                        .columnDef
                                                                        .header,
                                                                    header.getContext(),
                                                                )}
                                                                {sorted ===
                                                                'asc' ? (
                                                                    <ArrowUp className="size-3.5" />
                                                                ) : sorted ===
                                                                  'desc' ? (
                                                                    <ArrowDown className="size-3.5" />
                                                                ) : (
                                                                    <ArrowUpDown className="size-3.5 opacity-50" />
                                                                )}
                                                            </button>
                                                        ) : (
                                                            flexRender(
                                                                header.column
                                                                    .columnDef
                                                                    .header,
                                                                header.getContext(),
                                                            )
                                                        )}
                                                        {columnSchema &&
                                                            columnSchema.is_filterable &&
                                                            isFilterableType(
                                                                columnSchema.type,
                                                            ) && (
                                                                <ColumnFilter
                                                                    column={
                                                                        columnSchema
                                                                    }
                                                                    filteredElsewhere={filteredElsewhere.has(
                                                                        header
                                                                            .column
                                                                            .id,
                                                                    )}
                                                                    value={
                                                                        header.column.getFilterValue() as
                                                                            | ColumnFilterSet
                                                                            | undefined
                                                                    }
                                                                    onChange={(
                                                                        value,
                                                                    ) =>
                                                                        setFilterSets(
                                                                            (
                                                                                sets,
                                                                            ) =>
                                                                                withColumnFilter(
                                                                                    sets,
                                                                                    header
                                                                                        .column
                                                                                        .id,
                                                                                    value,
                                                                                    searchSetIndex(
                                                                                        sets,
                                                                                        searchFields,
                                                                                    ),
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
                                    status={bodyStatus}
                                    onRetry={() => void refetch()}
                                    onRowClick={onRowClick}
                                    empty={emptySlot}
                                />
                            </RowMenuContext.Provider>
                        </Table>
                    </div>
                </div>

                <GridPager
                    meta={viewsLoading ? null : meta}
                    onPageChange={tableState.setPage}
                    pageSize={isEmbedded ? undefined : perPage}
                    onPageSizeChange={
                        isEmbedded ? undefined : tableState.setPerPage
                    }
                    className={isEmbedded ? 'border-t px-6' : undefined}
                />
            </div>
            {!isEmbedded && (
                <Sheet open={advancedOpen} onOpenChange={setAdvancedOpen}>
                    <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
                        <SheetHeader className="border-b">
                            <SheetTitle>Advanced filter and sort</SheetTitle>
                            <SheetDescription>
                                Filter sets are combined with AND. Each set
                                matches all or any of its conditions.
                            </SheetDescription>
                        </SheetHeader>
                        {advancedOpen && (
                            <FilterSortBuilder
                                columns={activeSchema.columns}
                                floatingFilters={activeSchema.floating_filters}
                                value={{
                                    filterSets,
                                    sorts: tableState.viewState.sorts,
                                }}
                                onApply={applyAdvanced}
                                onCancel={() => setAdvancedOpen(false)}
                            />
                        )}
                    </SheetContent>
                </Sheet>
            )}
        </GridSelectionProvider>
    );
}

/** Skeleton shell shown while a `schemaUrl`-only grid's schema is in flight. */
function GridLoadingFrame({ status }: { status: FetchStatus }) {
    return (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
            {status === 'locked' ? (
                <ConfirmToView className="h-full" />
            ) : status === 'failed' ? (
                <p className="text-sm text-destructive">
                    Failed to load grid schema.
                </p>
            ) : (
                <Skeleton className="h-full w-full" />
            )}
        </div>
    );
}

type SchemaFetchingGridProps<Row extends GridRow = GridRow> = Omit<
    ManagedDataGridTableProps<Row>,
    'schema'
> & {
    schemaUrl: string;
};

/**
 * Fetches the schema over XHR, then hands off to `ManagedDataGridTable`. Its
 * handle exists from the first render: `refetch()` reloads the table's rows
 * once the schema has arrived, and before that settles without a request,
 * since the first rows the grid asks for will be fresh. `deselect()` does
 * nothing before the schema arrives, as no row can be selected yet.
 */
function SchemaFetchingGrid<Row extends GridRow = GridRow>({
    schemaUrl,
    ref,
    ...rest
}: SchemaFetchingGridProps<Row>) {
    const { schema, status } = useVisualizationSchema<GridSchema>(schemaUrl);
    const table = useRef<ManagedDataGridHandle>(null);

    useImperativeHandle(
        ref,
        () => ({
            refetch: () => table.current?.refetch() ?? Promise.resolve(),
            deselect: (rows) => table.current?.deselect(rows),
        }),
        [],
    );

    if (!schema) {
        return <GridLoadingFrame status={status} />;
    }

    return <ManagedDataGridTable schema={schema} ref={table} {...rest} />;
}

/**
 * A grid bound to a schema and a data endpoint.
 *
 * Pass `schema` when it's already available (e.g. pushed as an Inertia prop for
 * a single-grid page). Pass `schemaUrl` instead when the grid's existence isn't
 * known until render time (e.g. a dashboard widget) — the schema is then fetched
 * over XHR. If both are given, `schema` wins and `schemaUrl` is ignored.
 */
export function ManagedDataGrid<Row extends GridRow = GridRow>({
    schema,
    schemaUrl,
    variant = 'page',
    ...rest
}: ManagedDataGridProps<Row>) {
    if (schema) {
        return (
            <ManagedDataGridTable schema={schema} variant={variant} {...rest} />
        );
    }

    if (schemaUrl) {
        return (
            <SchemaFetchingGrid
                schemaUrl={schemaUrl}
                variant={variant}
                {...rest}
            />
        );
    }

    return <MissingSchemaWarning />;
}

let warnedMissingSchema = false;

/**
 * Neither `schema` nor `schemaUrl` was given — a programming error, not a
 * runtime state to render around. Logs once (module-level, so it survives
 * remounts) and renders nothing. The mutation happens inside an effect, not
 * during render, to stay a pure render per React's rules.
 */
function MissingSchemaWarning() {
    useEffect(() => {
        if (warnedMissingSchema) {
            return;
        }

        warnedMissingSchema = true;
        console.error(
            'ManagedDataGrid requires either `schema` or `schemaUrl`.',
        );
    }, []);

    return null;
}
