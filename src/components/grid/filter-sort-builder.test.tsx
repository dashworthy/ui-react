import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
    FilterOperator,
    FilterSetOperator,
    SortOperator,
} from '@dashworthy/visualizations-react';
import { describe, expect, it, vi } from 'vitest';
import type { FloatingFilterSchema, GridColumnSchema } from '../../lib/grid/types';
import { renderWithAdapter } from '../../test-support';
import { FilterSortBuilder } from './filter-sort-builder';
import type { FilterSortValue } from './filter-sort-builder';

const CREATED = 'floating_filter_Created At';

const column = (field: string, header: string, type: GridColumnSchema['type']): GridColumnSchema => ({
    field,
    header,
    type,
    pin: 'none',
    is_row_key: false,
    is_sortable: true,
    is_filterable: true,
    is_hidden: false,
    meta: {},
});

const columns = [
    column('column_name', 'Name', 'text'),
    column('column_role', 'Role', 'text'),
    column('column_logins', 'Logins', 'number'),
];

const floatingFilters: FloatingFilterSchema[] = [
    { field: CREATED, header: 'Created At', type: 'date_range', meta: {} },
];

const EMPTY: FilterSortValue = { filterSets: [], sorts: [] };

function renderBuilder(value: FilterSortValue = EMPTY, initialTab?: 'filters' | 'sort') {
    const onApply = vi.fn();
    const onCancel = vi.fn();

    renderWithAdapter(
        <FilterSortBuilder
            columns={columns}
            floatingFilters={floatingFilters}
            value={value}
            onApply={onApply}
            onCancel={onCancel}
            initialTab={initialTab}
        />,
    );

    return { onApply, onCancel };
}

async function pick(combobox: HTMLElement, option: string | RegExp) {
    await userEvent.click(combobox);
    await userEvent.click(await screen.findByRole('option', { name: option }));
}

const apply = () => userEvent.click(screen.getByRole('button', { name: 'Apply' }));

describe('FilterSortBuilder', () => {
    it('builds a mixed-column Match any set across columns and applies it', async () => {
        const { onApply } = renderBuilder();

        await userEvent.click(screen.getByRole('button', { name: /filter set/i }));
        const set = screen.getByRole('region', { name: 'Filter set 1' });

        await pick(within(set).getByRole('combobox', { name: 'Set 1 match' }), 'Match any');
        await pick(within(set).getByRole('combobox', { name: 'Filter field' }), 'Name');
        await pick(within(set).getByRole('combobox', { name: 'Filter operator' }), FilterOperator.Contains);
        await userEvent.type(within(set).getByRole('textbox', { name: 'Filter value' }), 'Ada');

        await userEvent.click(within(set).getByRole('button', { name: 'Condition' }));
        const fields = within(set).getAllByRole('combobox', { name: 'Filter field' });
        await pick(fields[1], 'Logins');
        await pick(within(set).getAllByRole('combobox', { name: 'Filter operator' })[1], FilterOperator.GreaterThan);
        await userEvent.type(within(set).getByRole('spinbutton', { name: 'Filter value' }), '10');

        await apply();

        expect(onApply).toHaveBeenCalledWith({
            filterSets: [
                {
                    filter_set_operator: FilterSetOperator.Or,
                    filters: [
                        { field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains },
                        { field: 'column_logins', value: 10, filter_operator: FilterOperator.GreaterThan },
                    ],
                },
            ],
            sorts: [],
        });
    });

    it('keeps Apply disabled while a condition is incomplete', async () => {
        renderBuilder();

        await userEvent.click(screen.getByRole('button', { name: /filter set/i }));

        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
        expect(screen.getByRole('status')).toHaveTextContent('Finish or remove the marked condition.');
    });

    it('takes a floating field in a Match any set as a rolling comparison', async () => {
        const { onApply } = renderBuilder();

        await userEvent.click(screen.getByRole('button', { name: /filter set/i }));
        const set = screen.getByRole('region', { name: 'Filter set 1' });

        await pick(within(set).getByRole('combobox', { name: 'Set 1 match' }), 'Match any');
        await pick(within(set).getByRole('combobox', { name: 'Filter field' }), 'Created At');
        await pick(within(set).getByRole('combobox', { name: 'Filter operator' }), FilterOperator.GreaterThanOrEqualTo);
        await pick(within(set).getByRole('combobox', { name: 'Date kind' }), 'Days ago');
        const days = within(set).getByRole('spinbutton', { name: 'Days ago' });
        await userEvent.clear(days);
        await userEvent.type(days, '30');

        await apply();

        expect(onApply.mock.calls[0][0].filterSets).toEqual([
            {
                filter_set_operator: FilterSetOperator.Or,
                filters: [{ field: CREATED, value: '-30 days', filter_operator: FilterOperator.GreaterThanOrEqualTo }],
            },
        ]);
    });

    it('opens a saved range as one row and will not switch its set to Match any', async () => {
        const { onApply } = renderBuilder({
            filterSets: [
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [
                        { field: CREATED, value: '-7 days', filter_operator: FilterOperator.GreaterThanOrEqualTo },
                    ],
                },
            ],
            sorts: [],
        });
        const set = screen.getByRole('region', { name: 'Filter set 1' });

        expect(within(set).getByRole('group', { name: 'Created At' })).toBeInTheDocument();
        expect(within(set).getByText(/date range needs match all/i)).toBeInTheDocument();

        await userEvent.click(within(set).getByRole('combobox', { name: 'Set 1 match' }));
        expect(await screen.findByRole('option', { name: 'Match any' })).toHaveAttribute('aria-disabled', 'true');
        await userEvent.keyboard('{Escape}');

        await apply();

        expect(onApply.mock.calls[0][0].filterSets).toEqual([
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [{ field: CREATED, value: '-7 days', filter_operator: FilterOperator.GreaterThanOrEqualTo }],
            },
        ]);
    });

    it('offers a date range shortcut only in a Match all set', async () => {
        renderBuilder();

        await userEvent.click(screen.getByRole('button', { name: /filter set/i }));
        const set = screen.getByRole('region', { name: 'Filter set 1' });

        expect(within(set).getByRole('button', { name: /created at range/i })).toBeInTheDocument();

        await pick(within(set).getByRole('combobox', { name: 'Set 1 match' }), 'Match any');

        expect(within(set).queryByRole('button', { name: /created at range/i })).not.toBeInTheDocument();
    });

    it('removes a set, and keeps the others in order', async () => {
        const { onApply } = renderBuilder({
            filterSets: [
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [{ field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains }],
                },
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [{ field: 'column_role', value: 'Admin', filter_operator: FilterOperator.Contains }],
                },
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [{ field: 'column_logins', value: 5, filter_operator: FilterOperator.GreaterThan }],
                },
            ],
            sorts: [],
        });

        await userEvent.click(screen.getByRole('button', { name: 'Remove set 2' }));
        await apply();

        expect(onApply.mock.calls[0][0].filterSets.map((set: { filters: { field: string }[] }) => set.filters[0].field)).toEqual([
            'column_name',
            'column_logins',
        ]);
    });

    it('adds, reorders, flips and removes sorts', async () => {
        const { onApply } = renderBuilder(
            {
                filterSets: [],
                sorts: [
                    { field: 'column_name', sort_operator: SortOperator.Asc },
                    { field: 'column_role', sort_operator: SortOperator.Asc },
                ],
            },
            'sort',
        );

        await pick(screen.getByRole('combobox', { name: 'Sort by field' }), 'Logins');
        await userEvent.click(screen.getByRole('button', { name: /^sort$/i }));
        await userEvent.click(screen.getByRole('button', { name: 'Move Logins up' }));
        await pick(screen.getByRole('combobox', { name: 'Logins direction' }), 'Descending');
        await userEvent.click(screen.getByRole('button', { name: 'Remove Name sort' }));
        await apply();

        expect(onApply.mock.calls[0][0].sorts).toEqual([
            { field: 'column_logins', sort_operator: SortOperator.Desc },
            { field: 'column_role', sort_operator: SortOperator.Asc },
        ]);
    });

    it('clears everything, and Cancel applies nothing', async () => {
        const { onApply, onCancel } = renderBuilder({
            filterSets: [
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [{ field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains }],
                },
            ],
            sorts: [{ field: 'column_name', sort_operator: SortOperator.Asc }],
        });

        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onCancel).toHaveBeenCalledOnce();
        expect(onApply).not.toHaveBeenCalled();

        await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
        await apply();

        expect(onApply).toHaveBeenCalledWith({ filterSets: [], sorts: [] });
    });
});
