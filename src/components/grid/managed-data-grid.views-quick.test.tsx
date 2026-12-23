import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { RequestOutcome, Route } from '../../adapter';
import { FilterOperator, FilterSetOperator } from '../../headless';
import type { FilterSetPayload } from '../../headless';
import type { DatagridView, DatagridViewRoutes } from '../../lib/grid/datagrid-views';
import type { GridQuickFilter, GridRequestBody, GridSchema, GridSearch } from '../../lib/grid/types';
import { SAMPLE_PEOPLE } from '../../sample-people';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { ManagedDataGrid } from './managed-data-grid';

const DATA_URL = '/grids/projects/data';
const VIEWS_URL = '/grids/projects/views';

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
    visualization_key: 'grids.projects',
    views: true,
    columns: [
        column('column_id', 'Id', 'number'),
        column('column_name', 'Name', 'text'),
        column('column_slug', 'Slug', 'text'),
        column('column_mine', 'Your part', 'chip'),
    ],
    floating_filters: [],
    default_sorts: [],
};

const SEARCH: GridSearch = { label: 'Search projects', fields: ['column_name', 'column_slug'] };

const PART: GridQuickFilter = {
    label: 'Your part',
    field: 'column_mine',
    options: [
        { label: 'All', filter: null },
        { label: 'Joined', filter: { operator: FilterOperator.NotIn, value: [null] } },
        { label: 'Leading', filter: { operator: FilterOperator.In, value: ['lead'] } },
    ],
};

const views: DatagridViewRoutes = Object.assign(() => ({ url: VIEWS_URL, method: 'get' as const }), {
    store: () => ({ url: VIEWS_URL, method: 'post' as const }),
    update: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}`, method: 'patch' as const }),
    destroy: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}`, method: 'delete' as const }),
    default: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}/default`, method: 'put' as const }),
    clearDefault: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}/default`, method: 'delete' as const }),
});

const searchSet = (text: string): FilterSetPayload => ({
    filter_set_operator: FilterSetOperator.Or,
    filters: ['column_name', 'column_slug'].map((field) => ({ field, value: text, filter_operator: FilterOperator.Contains })),
});

const chipSet = (operator: FilterOperator, value: unknown): FilterSetPayload => ({
    filter_set_operator: FilterSetOperator.And,
    filters: [{ field: 'column_mine', value, filter_operator: operator }],
});

function savedView(overrides: Partial<DatagridView>): DatagridView {
    return {
        id: 1,
        grid_key: 'grids.projects',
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

const rows = SAMPLE_PEOPLE.slice(0, 2).map((name, index) => ({ column_id: index + 1, column_name: `${name}'s project`, column_slug: `p-${index}`, column_mine: null }));

/** A page grid with saved views, a search and chips; the views routes answer `listed`, and a save answers the view saved. */
function renderGrid(listed: DatagridView[]) {
    const adapter = testAdapter({
        request: (route: Route, body?: object): Promise<RequestOutcome<unknown>> => {
            if (route.url === VIEWS_URL && route.method === 'get') {
                return Promise.resolve({ status: 'ok', data: { data: listed } });
            }

            if (route.url === VIEWS_URL && route.method === 'post') {
                return Promise.resolve({ status: 'ok', data: { data: savedView({ ...(body as Partial<DatagridView>), id: 7 }) } });
            }

            return Promise.resolve({
                status: 'ok',
                data: { data: rows, current_page: 1, per_page: 25, total: 2, last_page: 1, from: 1, to: 2 },
            });
        },
    });

    renderWithAdapter(
        <ManagedDataGrid schema={schema} dataUrl={DATA_URL} views={views} search={SEARCH} quickFilter={PART} />,
        adapter,
    );

    const calls = (url: string, method: string) =>
        adapter.request.mock.calls.filter(([route]) => route.url === url && route.method === method).map(([, body]) => body);

    return {
        lastBody: () => calls(DATA_URL, 'post').at(-1) as GridRequestBody,
        firstBody: () => calls(DATA_URL, 'post')[0] as GridRequestBody,
        saved: () => calls(VIEWS_URL, 'post') as Partial<DatagridView>[],
        user: userEvent.setup(),
    };
}

const box = () => screen.getByRole('searchbox', { name: 'Search projects' });
const chips = () => screen.getByRole('toolbar', { name: 'Your part' });
const pressed = () =>
    within(chips())
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true')
        .map((button) => button.textContent);

async function pickView(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByTestId('grid-view-picker'));
    await user.click(await screen.findByRole('menuitemradio', { name }));
}

describe('ManagedDataGrid saved views with a search and chips', () => {
    it('saves the search and the chip with the view', async () => {
        const { lastBody, saved, user } = renderGrid([]);

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s project`);
        await user.type(box(), 'acme');
        await waitFor(() => expect(lastBody().filter_sets).toEqual([searchSet('acme')]));
        await user.click(within(chips()).getByRole('button', { name: 'Leading' }));

        expect(screen.getByTestId('grid-view-picker')).toHaveTextContent('(unsaved changes)');

        await user.click(screen.getByTestId('grid-view-picker'));
        await user.click(await screen.findByRole('menuitem', { name: 'Save as new view…' }));
        await user.type(await screen.findByLabelText('Name'), 'Acme I lead');
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(saved()).toHaveLength(1));
        expect(saved()[0]).toEqual(
            expect.objectContaining({
                name: 'Acme I lead',
                filter_sets: [searchSet('acme'), chipSet(FilterOperator.In, ['lead'])],
            }),
        );
    });

    it("shows a view's search and presses its chip when it is applied, and Default clears both", async () => {
        const view = savedView({ name: 'Acme I joined', filter_sets: [searchSet('acme'), chipSet(FilterOperator.NotIn, [null])] });
        const { lastBody, user } = renderGrid([view]);

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s project`);
        expect(pressed()).toEqual(['All']);

        await pickView(user, 'Acme I joined');

        expect(box()).toHaveValue('acme');
        expect(pressed()).toEqual(['Joined']);
        await waitFor(() => expect(lastBody().filter_sets).toEqual(view.filter_sets));
        expect(screen.getByTestId('grid-view-picker')).toHaveTextContent('View: Acme I joined');
        expect(screen.getByTestId('grid-view-picker')).not.toHaveTextContent('(unsaved changes)');

        await pickView(user, 'Default');

        expect(box()).toHaveValue('');
        expect(pressed()).toEqual(['All']);
        await waitFor(() => expect(lastBody().filter_sets).toEqual([]));
    });

    it('opens on a default view with its search and chip, in its first data request', async () => {
        const view = savedView({ name: 'Mine', is_default: true, filter_sets: [chipSet(FilterOperator.NotIn, [null]), searchSet('api')] });
        const { firstBody } = renderGrid([view]);

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s project`);

        expect(firstBody().filter_sets).toEqual(view.filter_sets);
        expect(box()).toHaveValue('api');
        expect(pressed()).toEqual(['Joined']);
    });

    it('marks the view changed when its chip or search changes', async () => {
        const view = savedView({ name: 'Leading', filter_sets: [chipSet(FilterOperator.In, ['lead'])] });
        const { user } = renderGrid([view]);

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s project`);
        await pickView(user, 'Leading');
        expect(pressed()).toEqual(['Leading']);

        await user.click(within(chips()).getByRole('button', { name: 'All' }));

        expect(screen.getByTestId('grid-view-picker')).toHaveTextContent('(unsaved changes)');
    });

    it("presses no chip for a view whose filter on the field no chip names", async () => {
        const view = savedView({ name: 'Two parts', filter_sets: [chipSet(FilterOperator.In, ['lead', 'member'])] });
        const { user } = renderGrid([view]);

        await screen.findByText(`${SAMPLE_PEOPLE[0]}'s project`);
        await pickView(user, 'Two parts');

        expect(pressed()).toEqual([]);
    });
});
