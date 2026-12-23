import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { RequestOutcome, Route } from '../../adapter';
import { FilterOperator, FilterSetOperator, SortOperator } from '../../headless';
import type { DatagridView, DatagridViewRoutes } from '../../lib/grid/datagrid-views';
import type {
    GridDataResponse,
    GridQuickFilter,
    GridRequestBody,
    GridRow,
    GridSchema,
    GridSearch,
} from '../../lib/grid/types';
import { SAMPLE_PEOPLE } from '../../sample-people';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { ManagedDataGrid } from './managed-data-grid';
import type { ManagedDataGridHandle } from './managed-data-grid';

const DATA_URL = '/grids/people/data';
const VIEWS_URL = '/grids/people/views';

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
    visualization_key: 'grids.people',
    columns: [column('column_id', 'Id', 'number'), column('column_name', 'Name', 'text'), column('column_role', 'Role', 'chip')],
    floating_filters: [],
    default_sorts: [],
    views: true,
};

const SEARCH: GridSearch = { label: 'Search people', placeholder: 'Search name', fields: ['column_name'] };

const ROLE: GridQuickFilter = {
    label: 'Role',
    field: 'column_role',
    options: [
        { label: 'All', filter: null },
        { label: 'Admin', filter: { operator: FilterOperator.In, value: ['admin'] } },
        { label: 'Member', filter: { operator: FilterOperator.In, value: ['member'] } },
    ],
};

const views: DatagridViewRoutes = Object.assign(() => ({ url: VIEWS_URL, method: 'get' as const }), {
    store: () => ({ url: VIEWS_URL, method: 'post' as const }),
    update: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}`, method: 'patch' as const }),
    destroy: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}`, method: 'delete' as const }),
    default: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}/default`, method: 'put' as const }),
    clearDefault: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}/default`, method: 'delete' as const }),
});

function defaultView(overrides: Partial<DatagridView>): DatagridView {
    return {
        id: 1,
        grid_key: 'grids.people',
        name: 'Saved',
        filter_sets: null,
        sorts: null,
        visibility: null,
        page_size: null,
        is_default: true,
        updated_at: null,
        ...overrides,
    };
}

const rows: GridRow[] = SAMPLE_PEOPLE.slice(0, 2).map((name, index) => ({
    column_id: index + 1,
    column_name: name,
    column_role: 'member',
}));

/** One page of `data`, counting `total` rows in all. */
const pageOf = (data: GridRow[], total = data.length): RequestOutcome<GridDataResponse> => ({
    status: 'ok',
    data: {
        data,
        current_page: 1,
        per_page: 25,
        total,
        last_page: Math.max(1, Math.ceil(total / 25)),
        from: data.length ? 1 : null,
        to: data.length ? data.length : null,
    },
});

/** A host's empty slot: its words and its own add button. */
const SLOT: ReactNode = (
    <div>
        <p>No people yet</p>
        <button type="button">Add person</button>
    </div>
);

type GridProps = Parameters<typeof ManagedDataGrid>[0];

/**
 * Renders a page grid with the slot. Its data requests answer `answer`
 * (no rows by default), and its views routes, when given, list `listed`.
 */
function renderGrid({
    answer = () => Promise.resolve(pageOf([])),
    listed = [],
    ...props
}: Partial<GridProps> & {
    answer?: (body: GridRequestBody) => Promise<RequestOutcome<GridDataResponse>>;
    listed?: DatagridView[];
} = {}) {
    const adapter = testAdapter({
        request: (route: Route, body?: object): Promise<RequestOutcome<unknown>> =>
            route.url === VIEWS_URL
                ? Promise.resolve({ status: 'ok', data: { data: listed } })
                : answer(body as GridRequestBody),
    });
    const ref = createRef<ManagedDataGridHandle>();

    renderWithAdapter(<ManagedDataGrid schema={schema} dataUrl={DATA_URL} empty={SLOT} ref={ref} {...props} />, adapter);

    const bodies = () =>
        adapter.request.mock.calls.filter(([route]) => route.url === DATA_URL).map(([, body]) => body as GridRequestBody);

    return { bodies, ref, user: userEvent.setup() };
}

const slot = () => screen.queryByText('No people yet');
const noResults = () => screen.queryByText('No results.');

describe('ManagedDataGrid empty slot', () => {
    it('shows the slot in place of the body when the grid holds no rows and nothing narrows them', async () => {
        renderGrid();

        const words = await screen.findByText('No people yet');
        const cell = words.closest('td');

        expect(screen.getByRole('button', { name: 'Add person' })).toBeInTheDocument();
        expect(noResults()).toBeNull();
        expect(cell?.closest('tbody')).not.toBeNull();
        expect(cell).toHaveAttribute('colspan', '3');
    });

    it('keeps "No results." on an empty grid that passes no slot', async () => {
        renderGrid({ empty: undefined });

        expect(await screen.findByText('No results.')).toBeInTheDocument();
        expect(slot()).toBeNull();
    });

    it.each([
        ['null', null],
        ['false', false],
    ])('keeps "No results." when the slot is %s', async (_name, empty) => {
        renderGrid({ empty });

        expect(await screen.findByText('No results.')).toBeInTheDocument();
    });

    it('keeps "No results." while a search narrows the rows, and shows the slot again once it is cleared', async () => {
        const { bodies, user } = renderGrid({ search: SEARCH });

        await screen.findByText('No people yet');
        await user.type(screen.getByRole('searchbox', { name: 'Search people' }), 'zz');
        await waitFor(() => expect(bodies().at(-1)?.filter_sets).toHaveLength(1));

        expect(await screen.findByText('No results.')).toBeInTheDocument();
        expect(slot()).toBeNull();

        await user.keyboard('{Escape}');

        expect(await screen.findByText('No people yet')).toBeInTheDocument();
        expect(noResults()).toBeNull();
    });

    it('keeps "No results." while a chip narrows the rows, and shows the slot again under All', async () => {
        const { user } = renderGrid({ quickFilter: ROLE });

        await screen.findByText('No people yet');

        const chips = within(screen.getByRole('toolbar', { name: 'Role' }));

        await user.click(chips.getByRole('button', { name: 'Admin' }));

        expect(await screen.findByText('No results.')).toBeInTheDocument();
        expect(slot()).toBeNull();

        await user.click(chips.getByRole('button', { name: 'All' }));

        expect(await screen.findByText('No people yet')).toBeInTheDocument();
    });

    it("shows the slot under the chip pressed at start, the page's own setup, and \"No results.\" under another chip", async () => {
        const { user } = renderGrid({ quickFilter: ROLE, initialState: { quickFilter: 'Admin' } });

        expect(await screen.findByText('No people yet')).toBeInTheDocument();

        const chips = within(screen.getByRole('toolbar', { name: 'Role' }));

        await user.click(chips.getByRole('button', { name: 'Member' }));

        expect(await screen.findByText('No results.')).toBeInTheDocument();
        expect(slot()).toBeNull();

        await user.click(chips.getByRole('button', { name: 'Admin' }));

        expect(await screen.findByText('No people yet')).toBeInTheDocument();
    });

    it('keeps "No results." under a saved view whose filters narrow the rows', async () => {
        renderGrid({
            views,
            listed: [
                defaultView({
                    filter_sets: [
                        {
                            filter_set_operator: FilterSetOperator.And,
                            filters: [{ field: 'column_name', value: 'zz', filter_operator: FilterOperator.Contains }],
                        },
                    ],
                }),
            ],
        });

        await waitFor(() => expect(screen.getByTestId('grid-view-picker')).toHaveTextContent('View: Saved'));

        expect(await screen.findByText('No results.')).toBeInTheDocument();
        expect(slot()).toBeNull();
    });

    it('shows the slot under a saved view that only sorts', async () => {
        renderGrid({
            views,
            listed: [defaultView({ sorts: [{ field: 'column_name', sort_operator: SortOperator.Desc }] })],
        });

        await waitFor(() => expect(screen.getByTestId('grid-view-picker')).toHaveTextContent('View: Saved'));

        expect(await screen.findByText('No people yet')).toBeInTheDocument();
    });

    it('shows skeleton rows, not the slot, while the rows load, then the slot', async () => {
        let settle: (outcome: RequestOutcome<GridDataResponse>) => void = () => {};
        const { bodies } = renderGrid({
            answer: () =>
                new Promise((resolve) => {
                    settle = resolve;
                }),
        });

        await waitFor(() => expect(bodies()).toHaveLength(1));

        expect(slot()).toBeNull();
        expect(noResults()).toBeNull();

        act(() => settle(pageOf([])));

        expect(await screen.findByText('No people yet')).toBeInTheDocument();
    });

    it.each([
        ['failed', 'Failed to load data.'],
        ['locked', 'Confirm your password to see this.'],
    ] as const)('never shows the slot when the request is %s', async (status, shown) => {
        renderGrid({ answer: () => Promise.resolve({ status }) });

        expect(await screen.findByText(shown)).toBeInTheDocument();
        expect(slot()).toBeNull();
    });

    it('keeps "No results." when the page answered has no rows but the grid counts some', async () => {
        renderGrid({ answer: () => Promise.resolve(pageOf([], 30)) });

        expect(await screen.findByText('No results.')).toBeInTheDocument();
        expect(slot()).toBeNull();
    });

    it('shows the rows, not the slot, while there are rows, and the slot once a reload finds none', async () => {
        let held = rows;
        const { ref } = renderGrid({ answer: () => Promise.resolve(pageOf(held)) });

        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(slot()).toBeNull();

        held = [];
        await act(() => ref.current?.refetch() ?? Promise.resolve());

        expect(screen.getByText('No people yet')).toBeInTheDocument();
        expect(screen.queryByText(SAMPLE_PEOPLE[0])).toBeNull();
    });

    it("shows the slot on an embedded grid, whose base filter sets are the page's own", async () => {
        const { bodies } = renderGrid({
            variant: 'embedded',
            baseFilterSets: [
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [{ field: 'column_role', value: ['member'], filter_operator: FilterOperator.In }],
                },
            ],
        });

        expect(await screen.findByText('No people yet')).toBeInTheDocument();
        expect(bodies()[0].filter_sets).toHaveLength(1);
    });
});
