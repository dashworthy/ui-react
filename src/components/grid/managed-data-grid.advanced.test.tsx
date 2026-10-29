import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
    FilterOperator,
    FilterSetOperator,
    SortOperator,
} from '@dashworthy/visualizations-react';
import { describe, expect, it } from 'vitest';
import type { GridRequestBody, GridSchema } from '../../lib/grid/types';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { ManagedDataGrid } from './managed-data-grid';

const CREATED = 'floating_filter_Created At';

const column = (field: string, header: string, type: 'text' | 'number'): GridSchema['columns'][number] => ({
    field,
    header,
    type,
    pin: 'none',
    is_row_key: field === 'column_id',
    is_sortable: true,
    is_filterable: field !== 'column_id',
    is_hidden: false,
    meta: {},
});

const schema: GridSchema = {
    visualization_key: 'grids.users',
    columns: [
        column('column_id', 'Id', 'number'),
        column('column_name', 'Name', 'text'),
        column('column_role', 'Role', 'text'),
    ],
    floating_filters: [{ field: CREATED, header: 'Created At', type: 'date_range', meta: {} }],
    default_sorts: [],
};

/** Renders a page grid whose data requests are recorded; answers one empty page. */
function renderGrid() {
    const adapter = testAdapter({
        request: () =>
            Promise.resolve({
                status: 'ok',
                data: { data: [], current_page: 1, per_page: 25, total: 0, last_page: 1, from: null, to: null },
            }),
    });

    renderWithAdapter(<ManagedDataGrid schema={schema} dataUrl="/grids/users/data" />, adapter);

    const lastBody = () => adapter.request.mock.calls.at(-1)?.[1] as GridRequestBody;

    return { adapter, lastBody };
}

async function pick(combobox: HTMLElement, option: string | RegExp) {
    await userEvent.click(combobox);
    await userEvent.click(await screen.findByRole('option', { name: option }));
}

describe('ManagedDataGrid advanced filter and sort', () => {
    it('shows column popover filters in the builder, and applies a mixed set back to the grid', async () => {
        const { lastBody } = renderGrid();

        await userEvent.click(screen.getByRole('button', { name: 'Filter Name' }));
        await userEvent.type(screen.getByPlaceholderText(/value/i), 'Ada');
        await userEvent.click(screen.getByRole('button', { name: /^apply$/i }));
        await waitFor(() => expect(lastBody().filter_sets).toHaveLength(1));

        await userEvent.click(screen.getByRole('button', { name: /advanced \(1\)/i }));
        const sheet = await screen.findByRole('dialog', { name: /advanced filter and sort/i });

        expect(within(sheet).getByRole('region', { name: 'Filter set 1' })).toBeInTheDocument();

        await userEvent.click(within(sheet).getByRole('button', { name: /filter set/i }));
        const second = within(sheet).getByRole('region', { name: 'Filter set 2' });
        await pick(within(second).getByRole('combobox', { name: 'Set 2 match' }), 'Match any');
        await pick(within(second).getByRole('combobox', { name: 'Filter field' }), 'Role');
        await pick(within(second).getByRole('combobox', { name: 'Filter operator' }), FilterOperator.Contains);
        await userEvent.type(within(second).getByRole('textbox', { name: 'Filter value' }), 'Admin');
        await userEvent.click(within(second).getByRole('button', { name: 'Condition' }));
        await pick(within(second).getAllByRole('combobox', { name: 'Filter field' })[1], 'Name');
        await pick(within(second).getAllByRole('combobox', { name: 'Filter operator' })[1], FilterOperator.Contains);
        await userEvent.type(within(second).getAllByRole('textbox', { name: 'Filter value' })[1], 'Lin');
        await userEvent.click(within(sheet).getByRole('button', { name: 'Apply' }));

        await waitFor(() =>
            expect(lastBody().filter_sets).toEqual([
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [{ field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains }],
                },
                {
                    filter_set_operator: FilterSetOperator.Or,
                    filters: [
                        { field: 'column_role', value: 'Admin', filter_operator: FilterOperator.Contains },
                        { field: 'column_name', value: 'Lin', filter_operator: FilterOperator.Contains },
                    ],
                },
            ]),
        );
        expect(lastBody().page).toBe(1);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        // Role is only used in the mixed set: its popover says so and starts empty.
        await userEvent.click(screen.getByRole('button', { name: 'Filter Role' }));
        expect(await screen.findByText('Also filtered in Advanced.')).toBeInTheDocument();
    });

    it("keeps a mixed set when a column's own filter is changed from its popover", async () => {
        const { lastBody } = renderGrid();

        await userEvent.click(screen.getByRole('button', { name: /advanced/i }));
        const sheet = await screen.findByRole('dialog');
        await userEvent.click(within(sheet).getByRole('button', { name: /filter set/i }));
        await pick(within(sheet).getByRole('combobox', { name: 'Set 1 match' }), 'Match any');
        await pick(within(sheet).getByRole('combobox', { name: 'Filter field' }), 'Name');
        await pick(within(sheet).getByRole('combobox', { name: 'Filter operator' }), FilterOperator.Contains);
        await userEvent.type(within(sheet).getByRole('textbox', { name: 'Filter value' }), 'Ada');
        await userEvent.click(within(sheet).getByRole('button', { name: 'Condition' }));
        await pick(within(sheet).getAllByRole('combobox', { name: 'Filter field' })[1], 'Role');
        await pick(within(sheet).getAllByRole('combobox', { name: 'Filter operator' })[1], FilterOperator.Contains);
        await userEvent.type(within(sheet).getAllByRole('textbox', { name: 'Filter value' })[1], 'Owner');
        await userEvent.click(within(sheet).getByRole('button', { name: 'Apply' }));

        await userEvent.click(screen.getByRole('button', { name: 'Filter Name' }));
        await userEvent.type(screen.getByPlaceholderText(/value/i), 'Grace');
        await userEvent.click(screen.getByRole('button', { name: /^apply$/i }));

        await waitFor(() => expect(lastBody().filter_sets).toHaveLength(2));
        expect(lastBody().filter_sets[0].filter_set_operator).toBe(FilterSetOperator.Or);
        expect(lastBody().filter_sets[1].filters).toEqual([
            { field: 'column_name', value: 'Grace', filter_operator: FilterOperator.Contains },
        ]);
    });

    it('applies sorts from the builder in their order', async () => {
        const { lastBody } = renderGrid();

        await userEvent.click(screen.getByRole('button', { name: /advanced/i }));
        const sheet = await screen.findByRole('dialog');
        await userEvent.click(within(sheet).getByRole('radio', { name: /sort/i }));
        await pick(within(sheet).getByRole('combobox', { name: 'Sort by field' }), 'Role');
        await userEvent.click(within(sheet).getByRole('button', { name: /^sort$/i }));
        await pick(within(sheet).getByRole('combobox', { name: 'Sort by field' }), 'Name');
        await userEvent.click(within(sheet).getByRole('button', { name: /^sort$/i }));
        await pick(within(sheet).getByRole('combobox', { name: 'Name direction' }), 'Descending');
        await userEvent.click(within(sheet).getByRole('button', { name: 'Apply' }));

        await waitFor(() =>
            expect(lastBody().sorts).toEqual([
                { field: 'column_role', sort_operator: SortOperator.Asc },
                { field: 'column_name', sort_operator: SortOperator.Desc },
            ]),
        );
    });

    it('closes on Cancel and requests nothing', async () => {
        const { adapter } = renderGrid();

        await userEvent.click(screen.getByRole('button', { name: /advanced/i }));
        const sheet = await screen.findByRole('dialog');
        await userEvent.click(within(sheet).getByRole('button', { name: /filter set/i }));
        await userEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));

        const calls = adapter.request.mock.calls.length;

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^advanced$/i })).toBeInTheDocument();
        expect(adapter.request.mock.calls.length).toBe(calls);
    });
});
