import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { RequestOutcome, Route } from '../../adapter';
import { FilterOperator, FilterSetOperator } from '../../headless';
import { GRID_SEARCH_MAX_LENGTH } from '../../lib/grid/filter-set-ownership';
import type { GridDataResponse, GridRequestBody, GridSchema, GridSearch } from '../../lib/grid/types';
import { firstNameOf, SAMPLE_PEOPLE } from '../../sample-people';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { GRID_SEARCH_DEBOUNCE_MS } from './grid-search';
import { ManagedDataGrid } from './managed-data-grid';

const DATA_URL = '/grids/people/data';
const FIELDS = ['column_name', 'column_email'];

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
    columns: [
        column('column_id', 'Id', 'number'),
        column('column_name', 'Name', 'text'),
        column('column_email', 'Email', 'text'),
        column('column_role', 'Role', 'chip'),
    ],
    floating_filters: [],
    default_sorts: [],
};

const SEARCH: GridSearch = { label: 'Search people', placeholder: 'Search name or email', fields: FIELDS };

const rows = SAMPLE_PEOPLE.slice(0, 3).map((name, index) => ({
    column_id: index + 1,
    column_name: name,
    column_email: `${firstNameOf(name).toLowerCase()}@example.com`,
    column_role: 'member',
}));

/** The set the search sends for `text`: one OR set, `contains` the text on each field. */
const searchSet = (text: string) => ({
    filter_set_operator: FilterSetOperator.Or,
    filters: FIELDS.map((field) => ({ field, value: text, filter_operator: FilterOperator.Contains })),
});

/** Renders a page grid with the quick search, whose data requests answer three pages of the same rows. */
function renderGrid(props: Partial<Parameters<typeof ManagedDataGrid>[0]> = {}) {
    const adapter = testAdapter({
        request: (_route: Route, body?: object): Promise<RequestOutcome<GridDataResponse>> => {
            const page = (body as GridRequestBody | undefined)?.page ?? 1;

            return Promise.resolve({
                status: 'ok',
                data: { data: rows, current_page: page, per_page: 25, total: 75, last_page: 3, from: 1, to: 3 },
            });
        },
    });

    renderWithAdapter(<ManagedDataGrid schema={schema} dataUrl={DATA_URL} search={SEARCH} {...props} />, adapter);

    const bodies = () =>
        adapter.request.mock.calls.filter(([route]) => route.url === DATA_URL).map(([, body]) => body as GridRequestBody);

    return { adapter, bodies, lastBody: () => bodies().at(-1) as GridRequestBody, user: userEvent.setup() };
}

const box = () => screen.getByRole('searchbox', { name: 'Search people' });

describe('ManagedDataGrid quick search', () => {
    it('draws a box named by its label, with its placeholder, first in the toolbar', async () => {
        renderGrid();
        await screen.findByText(SAMPLE_PEOPLE[0]);

        const start = screen.getByTestId('grid-toolbar-page').querySelector('[data-slot="toolbar-start"]') as HTMLElement;

        expect(box()).toHaveAttribute('placeholder', 'Search name or email');
        expect(within(start).getAllByRole('searchbox')).toEqual([box()]);
        expect(start.querySelector('input, button')).toBe(box());
    });

    it('uses its label as the placeholder when it has none', async () => {
        renderGrid({ search: { label: 'Search people', fields: FIELDS } });

        expect(await screen.findByRole('searchbox', { name: 'Search people' })).toHaveAttribute('placeholder', 'Search people');
    });

    it('draws no box for a grid without a search', async () => {
        renderGrid({ search: undefined });
        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    });

    it('sends the text once typing pauses, as one OR set of contains on each field, from page 1', async () => {
        const { bodies, lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(screen.getByRole('button', { name: 'Next page' }));
        await waitFor(() => expect(lastBody().page).toBe(2));

        const before = bodies().length;

        await user.type(box(), 'mira');

        // Not yet: the search waits for the typing to pause.
        expect(bodies().length).toBe(before);

        await waitFor(() => expect(lastBody().filter_sets).toEqual([searchSet('mira')]));
        expect(lastBody().page).toBe(1);
        // One request for the whole word, none for each letter.
        expect(bodies().slice(before)).toHaveLength(1);
        expect(GRID_SEARCH_DEBOUNCE_MS).toBeGreaterThan(0);
    });

    it('trims the text, and sends no search for blank text', async () => {
        const { bodies, lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.type(box(), '  mira ');
        await waitFor(() => expect(lastBody().filter_sets).toEqual([searchSet('mira')]));

        await user.clear(box());
        await user.type(box(), '   ');
        await waitFor(() => expect(lastBody().filter_sets).toEqual([]));
        expect(bodies().filter((body) => JSON.stringify(body).includes('"   "'))).toEqual([]);
    });

    it(`keeps at most ${GRID_SEARCH_MAX_LENGTH} characters of a long paste`, async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(box());
        await user.paste('x'.repeat(GRID_SEARCH_MAX_LENGTH * 100));

        expect(box()).toHaveValue('x'.repeat(GRID_SEARCH_MAX_LENGTH));
        await waitFor(() => expect(lastBody().filter_sets).toEqual([searchSet('x'.repeat(GRID_SEARCH_MAX_LENGTH))]));
    });

    it('clears at once with its clear button, and keeps the focus in the box', async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();

        await user.type(box(), 'mira');
        await waitFor(() => expect(lastBody().filter_sets).toEqual([searchSet('mira')]));

        await user.click(screen.getByRole('button', { name: 'Clear search' }));

        expect(box()).toHaveValue('');
        expect(box()).toHaveFocus();
        expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
        await waitFor(() => expect(lastBody().filter_sets).toEqual([]));
    });

    it('clears at once with Escape, before the typing has been sent', async () => {
        const { bodies, lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);

        const before = bodies().length;

        await user.type(box(), 'mira');
        await user.keyboard('{Escape}');

        expect(box()).toHaveValue('');
        await new Promise((resolve) => setTimeout(resolve, GRID_SEARCH_DEBOUNCE_MS * 2));
        // The text typed is never sent: Escape stops the send it was waiting for.
        expect(bodies().slice(before).filter((body) => body.filter_sets.length > 0)).toEqual([]);
        expect(lastBody().filter_sets).toEqual([]);
    });

    it('clears a sent search with Escape', async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.type(box(), 'mira');
        await waitFor(() => expect(lastBody().filter_sets).toEqual([searchSet('mira')]));

        await user.keyboard('{Escape}');

        expect(box()).toHaveValue('');
        await waitFor(() => expect(lastBody().filter_sets).toEqual([]));
    });

    it('keeps a column filter beside the search, and its popover does not call the search Advanced', async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(screen.getByRole('button', { name: 'Filter Name' }));
        await user.type(screen.getByPlaceholderText(/value/i), 'Tob');
        await user.click(screen.getByRole('button', { name: /^apply$/i }));
        await user.type(box(), 'mira');

        const nameSet = {
            filter_set_operator: FilterSetOperator.And,
            filters: [{ field: 'column_name', value: 'Tob', filter_operator: FilterOperator.Contains }],
        };

        await waitFor(() => expect(lastBody().filter_sets).toEqual([nameSet, searchSet('mira')]));

        await user.click(screen.getByRole('button', { name: 'Filter Name' }));
        expect(await screen.findByPlaceholderText(/value/i)).toHaveValue('Tob');
        expect(screen.queryByText('Also filtered in Advanced.')).not.toBeInTheDocument();
    });

    it("shows a search that comes from Advanced, and follows it when it is removed there", async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.type(box(), 'mira');
        await waitFor(() => expect(lastBody().filter_sets).toEqual([searchSet('mira')]));

        await user.click(screen.getByRole('button', { name: /advanced \(1\)/i }));
        const sheet = await screen.findByRole('dialog', { name: /advanced filter and sort/i });

        await user.click(within(sheet).getByRole('button', { name: 'Remove set 1' }));
        await user.click(within(sheet).getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(lastBody().filter_sets).toEqual([]));
        expect(box()).toHaveValue('');
    });
});
