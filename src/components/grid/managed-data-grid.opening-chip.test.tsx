import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { RequestOutcome, Route } from '../../adapter';
import { FilterOperator, FilterSetOperator } from '../../headless';
import type { DatagridView, DatagridViewRoutes } from '../../lib/grid/datagrid-views';
import type { GridQuickFilter, GridRequestBody, GridRow, GridSchema } from '../../lib/grid/types';
import { SAMPLE_PEOPLE } from '../../sample-people';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { ManagedDataGrid } from './managed-data-grid';

const DATA_URL = '/grids/workers/data';
const VIEWS_URL = '/grids/workers/views';

const column = (field: string, header: string, type: 'text' | 'number' | 'chip'): GridSchema['columns'][number] => ({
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
    visualization_key: 'grids.workers',
    columns: [column('column_id', 'Id', 'number'), column('column_name', 'Name', 'text'), column('column_status', 'Status', 'chip')],
    floating_filters: [],
    default_sorts: [],
    views: true,
};

const STATUS: GridQuickFilter = {
    label: 'Status',
    field: 'column_status',
    options: [
        { label: 'All', filter: null },
        { label: 'Active', filter: { operator: FilterOperator.In, value: ['active'] } },
        { label: 'Retired', filter: { operator: FilterOperator.In, value: ['retired'] } },
    ],
};

/** The set a status chip sends. */
const chipSet = (status: string) => ({
    filter_set_operator: FilterSetOperator.And,
    filters: [{ field: 'column_status', value: [status], filter_operator: FilterOperator.In }],
});

const views: DatagridViewRoutes = Object.assign(() => ({ url: VIEWS_URL, method: 'get' as const }), {
    store: () => ({ url: VIEWS_URL, method: 'post' as const }),
    update: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}`, method: 'patch' as const }),
    destroy: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}`, method: 'delete' as const }),
    default: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}/default`, method: 'put' as const }),
    clearDefault: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}/default`, method: 'delete' as const }),
});

function savedView(overrides: Partial<DatagridView>): DatagridView {
    return {
        id: 1,
        grid_key: 'grids.workers',
        name: 'Saved',
        filter_sets: null,
        sorts: null,
        visibility: null,
        page_size: null,
        is_default: false,
        updated_at: null,
        ...overrides,
    };
}

const rows: GridRow[] = SAMPLE_PEOPLE.slice(0, 2).map((name, index) => ({
    column_id: index + 1,
    column_name: `${name}'s worker`,
    column_status: 'active',
}));

type GridProps = Parameters<typeof ManagedDataGrid>[0];

/** A page grid with the status chips; its views routes, when given, list `listed`. */
function renderGrid(props: Partial<GridProps> = {}, listed: DatagridView[] = []) {
    const adapter = testAdapter({
        request: (route: Route): Promise<RequestOutcome<unknown>> =>
            route.url === VIEWS_URL
                ? Promise.resolve({ status: 'ok', data: { data: listed } })
                : Promise.resolve({
                      status: 'ok',
                      data: { data: rows, current_page: 1, per_page: 25, total: rows.length, last_page: 1, from: 1, to: rows.length },
                  }),
    });

    renderWithAdapter(<ManagedDataGrid schema={schema} dataUrl={DATA_URL} quickFilter={STATUS} {...props} />, adapter);

    const bodies = () =>
        adapter.request.mock.calls.filter(([route]) => route.url === DATA_URL).map(([, body]) => body as GridRequestBody);

    return { bodies, user: userEvent.setup() };
}

const chips = () => within(screen.getByRole('toolbar', { name: 'Status' }));
const pressed = () =>
    chips()
        .getAllByRole('button')
        .filter((chip) => chip.getAttribute('aria-pressed') === 'true')
        .map((chip) => chip.textContent);
const picker = () => screen.getByTestId('grid-view-picker');

async function pickView(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(picker());
    await user.click(await screen.findByRole('menuitemradio', { name }));
}

describe('ManagedDataGrid with a chip pressed at start', () => {
    it('presses the chip initialState names, and sends its filter in the first request', async () => {
        const { bodies } = renderGrid({ initialState: { quickFilter: 'Active' } });

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s worker`);

        expect(pressed()).toEqual(['Active']);
        expect(bodies()).toHaveLength(1);
        expect(bodies()[0].filter_sets).toEqual([chipSet('active')]);
    });

    it('keeps the page size initialState names beside it', async () => {
        const { bodies } = renderGrid({ initialState: { pageSize: 10, quickFilter: 'Active' } });

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s worker`);

        expect(bodies()[0]).toEqual(expect.objectContaining({ per_page: 10, filter_sets: [chipSet('active')] }));
    });

    it('lets the person press All, or another chip, to see the rest', async () => {
        const { bodies, user } = renderGrid({ initialState: { quickFilter: 'Active' } });

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s worker`);
        await user.click(chips().getByRole('button', { name: 'All' }));

        await waitFor(() => expect(bodies().at(-1)?.filter_sets).toEqual([]));
        expect(pressed()).toEqual(['All']);

        await user.click(chips().getByRole('button', { name: 'Retired' }));

        await waitFor(() => expect(bodies().at(-1)?.filter_sets).toEqual([chipSet('retired')]));
        expect(pressed()).toEqual(['Retired']);
    });

    it("gives way to a default saved view's own chip", async () => {
        const { bodies } = renderGrid({ initialState: { quickFilter: 'Active' }, views }, [
            savedView({ is_default: true, filter_sets: [chipSet('retired')] }),
        ]);

        await waitFor(() => expect(picker()).toHaveTextContent('View: Saved'));
        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s worker`);

        expect(pressed()).toEqual(['Retired']);
        expect(bodies()).toHaveLength(1);
        expect(bodies()[0].filter_sets).toEqual([chipSet('retired')]);
    });

    it('gives way to a default saved view that clears the filters, which shows every row', async () => {
        const { bodies } = renderGrid({ initialState: { quickFilter: 'Active' }, views }, [savedView({ is_default: true, filter_sets: [] })]);

        await waitFor(() => expect(picker()).toHaveTextContent('View: Saved'));
        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s worker`);

        expect(pressed()).toEqual(['All']);
        expect(bodies()[0].filter_sets).toEqual([]);
    });

    it("stays pressed under a default saved view that leaves its filters null, which keeps the page's own", async () => {
        const { bodies } = renderGrid({ initialState: { quickFilter: 'Active' }, views }, [savedView({ is_default: true })]);

        await waitFor(() => expect(picker()).toHaveTextContent('View: Saved'));
        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s worker`);

        expect(pressed()).toEqual(['Active']);
        expect(bodies()[0].filter_sets).toEqual([chipSet('active')]);
    });

    it("is the page's own setup: the grid opens on it unchanged, and Default goes back to it", async () => {
        const { bodies, user } = renderGrid({ initialState: { quickFilter: 'Active' }, views }, [
            savedView({ name: 'Retired ones', filter_sets: [chipSet('retired')] }),
        ]);

        await waitFor(() => expect(picker()).toHaveTextContent('View: Default'));

        expect(picker()).not.toHaveTextContent('(unsaved changes)');

        await pickView(user, 'Retired ones');

        expect(pressed()).toEqual(['Retired']);

        await pickView(user, 'Default');

        expect(pressed()).toEqual(['Active']);
        await waitFor(() => expect(bodies().at(-1)?.filter_sets).toEqual([chipSet('active')]));
        expect(picker()).not.toHaveTextContent('(unsaved changes)');
    });

    it('presses no chip when no option bears the label it names', async () => {
        const { bodies } = renderGrid({ initialState: { quickFilter: 'Archived' } });

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s worker`);

        expect(pressed()).toEqual(['All']);
        expect(bodies()[0].filter_sets).toEqual([]);
    });

    it('is left out by an embedded grid, which has no chips', async () => {
        const { bodies } = renderGrid({ variant: 'embedded', initialState: { quickFilter: 'Active' } });

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s worker`);

        expect(screen.queryByRole('toolbar', { name: 'Status' })).not.toBeInTheDocument();
        expect(bodies()[0].filter_sets).toEqual([]);
    });
});
