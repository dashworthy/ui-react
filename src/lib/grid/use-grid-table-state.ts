import type { SortingState, VisibilityState } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { tableStateOf, viewStateOf } from './datagrid-views';
import type { DatagridView, GridViewState } from './datagrid-views';
import type { GridSchema } from './types';
import type { FilterOperator, FilterSetPayload } from '../../headless';

type Options = {
    schema: GridSchema;
    /** The page's own page size, which a view without one keeps. */
    pageSize: number;
    /** The caller's base filter sets, serialized: part of the query. */
    baseFilterKey: string;
    /**
     * Operators the page sends on a field beyond its type's own (its quick
     * search's and quick filter's), which a view applied keeps.
     */
    addedOperators?: ReadonlyMap<string, readonly FilterOperator[]>;
    /**
     * The page's own filter sets, such as a chip pressed at start: read once.
     * The grid opens with them, a view that leaves its filters null keeps
     * them, and Default (no view) goes back to them.
     */
    openingFilterSets?: FilterSetPayload[];
};

/**
 * A page grid's own state (sort, visibility, filter sets, page size and
 * page) and the view-state it stands for.
 *
 * The page belongs to the query it was picked on: change the filter sets,
 * sort, page size or base filters, or apply a view, and the page
 * reads as 1 in that same render, so the grid sends one request, for page 1,
 * never the old page with the new query first. Showing or hiding a column is
 * not part of the query. A query change also stores page 1 for the new
 * query during render, so going back to an earlier query never brings its
 * old page back.
 */
export function useGridTableState({
    schema,
    pageSize,
    baseFilterKey,
    addedOperators,
    openingFilterSets = [],
}: Options) {
    const [opening] = useState(() => {
        const state = tableStateOf(schema, null, pageSize, addedOperators, openingFilterSets);

        return { state, viewState: viewStateOf(schema, state) };
    });
    const [sorting, setSorting] = useState<SortingState>(opening.state.sorting);
    const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(
        opening.state.columnVisibility,
    );
    const [filterSets, setFilterSets] = useState<FilterSetPayload[]>(
        opening.state.filterSets,
    );
    const [perPage, setPerPage] = useState(opening.state.pageSize);

    const queryKey = JSON.stringify([
        filterSets,
        sorting,
        perPage,
        baseFilterKey,
    ]);
    const [pageOfQuery, setPageOfQuery] = useState({ queryKey, page: 1 });

    if (pageOfQuery.queryKey !== queryKey) {
        setPageOfQuery({ queryKey, page: 1 });
    }

    const page = pageOfQuery.queryKey === queryKey ? pageOfQuery.page : 1;

    const viewState = useMemo(
        () =>
            viewStateOf(schema, {
                sorting,
                columnVisibility,
                filterSets,
                pageSize: perPage,
            }),
        [schema, sorting, columnVisibility, filterSets, perPage],
    );

    /** Lays a view (null: the page's own setup) over the grid and answers the state it then shows. */
    const applyView = (view: DatagridView | null): GridViewState => {
        const next = tableStateOf(schema, view, pageSize, addedOperators, opening.state.filterSets);

        setSorting(next.sorting);
        setColumnVisibility(next.columnVisibility);
        setFilterSets(next.filterSets);
        setPerPage(next.pageSize);
        setPageOfQuery((current) => ({ ...current, page: 1 }));

        return viewStateOf(schema, next);
    };

    return {
        sorting,
        setSorting,
        columnVisibility,
        setColumnVisibility,
        filterSets,
        setFilterSets,
        perPage,
        setPerPage,
        page,
        setPage: (next: number) => setPageOfQuery({ queryKey, page: next }),
        openingViewState: opening.viewState,
        viewState,
        applyView,
    };
}
