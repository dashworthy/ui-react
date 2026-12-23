import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
    FilterOperator,
    FilterSetOperator,
} from '../../headless';
import { withColumnFilter, withFloatingValue } from './filter-set-ownership';
import type { GridSchema } from './types';
import { useGridTableState } from './use-grid-table-state';

const schema: GridSchema = {
    visualization_key: 'grids.users',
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
    ],
    floating_filters: [],
    default_sorts: [],
};

function render(baseFilterKey = '[]') {
    return renderHook(
        (props: { baseFilterKey: string }) =>
            useGridTableState({ schema, pageSize: 25, ...props }),
        {
            initialProps: { baseFilterKey },
        },
    );
}

describe('useGridTableState', () => {
    it('keeps the page while the query stays the same', () => {
        const { result } = render();

        act(() => result.current.setPage(3));

        expect(result.current.page).toBe(3);
    });

    it.each([
        [
            'the sort',
            (s: ReturnType<typeof useGridTableState>) =>
                s.setSorting([{ id: 'column_name', desc: false }]),
        ],
        [
            'the page size',
            (s: ReturnType<typeof useGridTableState>) => s.setPerPage(10),
        ],
        [
            'a date range',
            (s: ReturnType<typeof useGridTableState>) =>
                s.setFilterSets(
                    withFloatingValue(s.filterSets, 'f', { days: 7 }),
                ),
        ],
        [
            'a column filter',
            (s: ReturnType<typeof useGridTableState>) =>
                s.setFilterSets(
                    withColumnFilter(s.filterSets, 'column_name', {
                        setOperator: FilterSetOperator.And,
                        filters: [
                            { operator: FilterOperator.Contains, value: 'a' },
                        ],
                    }),
                ),
        ],
    ])('reads as page 1 once %s changes', (_part, change) => {
        const { result } = render();

        act(() => result.current.setPage(3));
        act(() => change(result.current));

        expect(result.current.page).toBe(1);
    });

    it('stays on page 1 when the query changes back to the one the page was picked on', () => {
        const { result } = render();

        act(() => result.current.setPage(3));
        act(() => result.current.setPerPage(50));
        act(() => result.current.setPerPage(25));

        expect(result.current.page).toBe(1);
    });

    it('reads as page 1 when the base filters change', () => {
        const { result, rerender } = render();

        act(() => result.current.setPage(3));
        rerender({ baseFilterKey: '[{"x":1}]' });

        expect(result.current.page).toBe(1);
    });

    it('goes back to page 1 when a view is applied, even one equal to the grid', () => {
        const { result } = render();

        act(() => result.current.setPage(3));
        act(() => {
            result.current.applyView(null);
        });

        expect(result.current.page).toBe(1);
    });

    it("opens with the page's own filter sets, and goes back to them for the Default view", () => {
        const own = withColumnFilter([], 'column_name', {
            setOperator: FilterSetOperator.And,
            filters: [{ operator: FilterOperator.Contains, value: 'own' }],
        });
        const { result } = renderHook(() =>
            useGridTableState({ schema, pageSize: 25, baseFilterKey: '[]', openingFilterSets: own }),
        );

        expect(result.current.filterSets).toEqual(own);
        expect(result.current.openingViewState.filter_sets).toEqual(own);

        act(() => result.current.setFilterSets([]));
        act(() => {
            result.current.applyView(null);
        });

        expect(result.current.filterSets).toEqual(own);
    });

    it('does not count showing or hiding a column as a new query', () => {
        const { result } = render();

        act(() => result.current.setPage(3));
        act(() => result.current.setColumnVisibility({ column_name: false }));

        expect(result.current.page).toBe(3);
    });
});
