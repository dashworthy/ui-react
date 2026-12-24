import type { SortingState, VisibilityState } from '@tanstack/react-table';
import { pruneFilterSets } from './filter-set-ownership';
import { applySavedSettings, visibilityDiff } from './saved-state';
import type {
    ColumnVisibility,
    GridRequestBody,
    GridRequestFilterSet,
    GridSchema,
} from './types';
import type { Route } from '../../adapter';
import { SortOperator } from '../../headless';
import type {
    FilterOperator,
    FilterSetPayload,
    SortPayload,
} from '../../headless';

/**
 * A saved view of one grid, as the grid's views routes answer it. Each state
 * field is null when the view keeps the page's own setup for that part, and
 * `[]` when it saves "none".
 */
export type DatagridView = {
    id: number;
    grid_key: string;
    name: string;
    filter_sets: FilterSetPayload[] | null;
    sorts: SortPayload[] | null;
    visibility: ColumnVisibility[] | null;
    page_size: number | null;
    is_default: boolean;
    updated_at: string | null;
};

/** The state a view saves, with a concrete value for every part. */
export type GridViewState = {
    filter_sets: FilterSetPayload[];
    sorts: SortPayload[];
    visibility: ColumnVisibility[];
    page_size: number;
};

/** The parts of a page grid's own state a view sets. */
export type GridTableState = {
    sorting: SortingState;
    columnVisibility: VisibilityState;
    /** Every filter set on the grid, in order: column, floating and Advanced alike. */
    filterSets: FilterSetPayload[];
    pageSize: number;
};

/**
 * How long a page grid waits for its views list before it loads on the page's
 * own setup without a picker, so a hung request never holds back its rows.
 */
export const VIEWS_LIST_TIMEOUT_MS = 3000;

/**
 * A grid's views routes, which a page hands its grid: in a Laravel app with
 * Wayfinder, the `views` export of the grid's generated routes module. Each
 * route is resolved when it is sent, so a host whose urls depend on the
 * address (a tenant) gets the url of that moment.
 */
export type DatagridViewRoutes = {
    (): Route<'get'>;
    store: () => Route<'post'>;
    update: (args: { view: number }) => Route<'patch'>;
    destroy: (args: { view: number }) => Route<'delete'>;
    default: (args: { view: number }) => Route<'put'>;
    clearDefault: (args: { view: number }) => Route<'delete'>;
};

/**
 * Views in the order the list route answers them: the default first, then by
 * name ignoring case, then by id. Applied after every change so a view saved,
 * renamed or made default takes its place without a refetch.
 */
export function sortDatagridViews(views: DatagridView[]): DatagridView[] {
    return [...views].sort((a, b) => {
        if (a.is_default !== b.is_default) {
            return a.is_default ? -1 : 1;
        }

        const left = a.name.toLowerCase();
        const right = b.name.toLowerCase();

        if (left !== right) {
            return left < right ? -1 : 1;
        }

        return a.id - b.id;
    });
}

/**
 * The grid state a view opens with, laid over the page's own setup: the
 * schema's sorts and hidden columns, the page's own filter sets (`own`, such
 * as a chip pressed at start; none by default), and the page's page size.
 * Pass null for the page's own setup alone (the built-in Default view).
 *
 * A part the view leaves null keeps the page's setup, and `[]` clears its
 * sorts or filters. Visibility is a list of differences from the grid's own
 * visibility, so `[]` and null both leave the grid's own visibility. Saved
 * state naming a column or floating filter the grid no longer has (or one
 * that can no longer be sorted or filtered, or a filter whose operator its
 * field no longer takes) is dropped, and only that part (see
 * `pruneFilterSets`).
 * A view whose saved sorts are all stale keeps the schema's sorts, as a
 * dashboard widget does. `added` gives the operators the page sends beyond a
 * field's type (its quick filter's and quick search's), which a view keeps.
 */
export function tableStateOf(
    schema: GridSchema,
    view: Pick<
        DatagridView,
        'filter_sets' | 'sorts' | 'visibility' | 'page_size'
    > | null,
    pageSize: number,
    added?: ReadonlyMap<string, readonly FilterOperator[]>,
    own: FilterSetPayload[] = [],
): GridTableState {
    const sortable = new Set(
        schema.columns.filter((c) => c.is_sortable).map((c) => c.field),
    );
    const savedSorts = (view?.sorts ?? []).filter(
        (sort) =>
            sortable.has(sort.field) &&
            (sort.sort_operator === SortOperator.Asc ||
                sort.sort_operator === SortOperator.Desc),
    );
    const configured = applySavedSettings(
        schema,
        savedSorts,
        view?.visibility ?? null,
    );
    const sorting =
        view?.sorts && view.sorts.length === 0
            ? []
            : configured.default_sorts.map((sort) => ({
                  id: sort.field,
                  desc: sort.sort_operator === SortOperator.Desc,
              }));

    return {
        sorting,
        columnVisibility: Object.fromEntries(
            configured.columns
                .filter((column) => column.is_hidden)
                .map((column) => [column.field, false]),
        ),
        filterSets: view?.filter_sets ? pruneFilterSets(view.filter_sets, schema, added) : own,
        pageSize: view?.page_size ?? pageSize,
    };
}

/**
 * The state a view saves for the grid as it stands, with every part concrete:
 * `[]` where there is none, and visibility as the columns shown or hidden
 * differently from the grid (see `visibilityDiff`). Filter sets keep their
 * order: each editor replaces its own set where it stands, so a filter
 * applied again unchanged never reads as a change.
 */
export function viewStateOf(
    schema: GridSchema,
    state: GridTableState,
): GridViewState {
    return {
        filter_sets: state.filterSets,
        sorts: state.sorting.map((sort) => ({
            field: sort.id,
            sort_operator: sort.desc ? SortOperator.Desc : SortOperator.Asc,
        })),
        // Spans every column: visibilityDiff reads a missing key as the default, TanStack as visible.
        visibility: visibilityDiff(
            schema.columns,
            Object.fromEntries(
                schema.columns.map((column) => [
                    column.field,
                    state.columnVisibility[column.field] === false,
                ]),
            ),
        ),
        page_size: state.pageSize,
    };
}

/**
 * The data request for the grid as it stands: what a view would save, plus
 * its page. `base` is the filter sets the grid always applies, sent ahead of
 * the view's own.
 */
export function requestOf(
    state: GridViewState,
    page: number,
    base: GridRequestFilterSet[],
): GridRequestBody {
    return {
        per_page: state.page_size,
        page,
        sorts: state.sorts,
        filter_sets: [...base, ...state.filter_sets],
    };
}

/** JSON with every object's keys sorted, so key order never matters. */
function canonical(value: unknown): string {
    return JSON.stringify(value, (_key, inner: unknown) =>
        inner !== null && typeof inner === 'object' && !Array.isArray(inner)
            ? Object.fromEntries(
                  Object.entries(inner as Record<string, unknown>).sort(
                      ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
                  ),
              )
            : inner,
    );
}

/**
 * Whether two view states are the same, compared structurally: the order of
 * an object's keys (which the database may change) does not count.
 */
export function isSameViewState(a: GridViewState, b: GridViewState): boolean {
    return canonical(a) === canonical(b);
}
