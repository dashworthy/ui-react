import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestOutcome, Route } from '../../adapter';
import { UiAdapterProvider } from '../../adapter';
import { FilterOperator, FilterSetOperator } from '../../headless';
import type { GridDataResponse, GridQuickFilter, GridRequestBody, GridSchema } from '../../lib/grid/types';
import { SAMPLE_PEOPLE } from '../../sample-people';
import { testAdapter } from '../../test-support';
import { inShadow } from '../../test-shadow';
import { TooltipProvider } from '../tooltip';
import { ManagedDataGrid } from './managed-data-grid';

const DATA_URL = '/grids/members/data';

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
    visualization_key: 'grids.members',
    columns: [column('column_id', 'Id', 'number'), column('column_name', 'Name', 'text'), column('column_status', 'Status', 'chip')],
    floating_filters: [],
    default_sorts: [],
};

const STATUS: GridQuickFilter = {
    label: 'Status',
    field: 'column_status',
    options: [
        { label: 'All', filter: null },
        { label: 'Active', filter: { operator: FilterOperator.In, value: ['active'] } },
        { label: 'Invited', filter: { operator: FilterOperator.In, value: ['invited'] } },
        { label: 'No status', filter: { operator: FilterOperator.In, value: [null] } },
        { label: 'Any status', filter: { operator: FilterOperator.NotIn, value: [null] } },
    ],
};

const rows = SAMPLE_PEOPLE.slice(0, 3).map((name, index) => ({ column_id: index + 1, column_name: name, column_status: 'active' }));

/** The one set a chip sends: its filter on the field, in an AND set. */
const chipSet = (operator: FilterOperator, value: unknown) => ({
    filter_set_operator: FilterSetOperator.And,
    filters: [{ field: 'column_status', value, filter_operator: operator }],
});

/** A page grid with the quick filter (and a search before it), in the document or in `container`. */
function renderGrid(props: Partial<Parameters<typeof ManagedDataGrid>[0]> = {}, container?: HTMLElement) {
    const adapter = testAdapter({
        request: (_route: Route, body?: object): Promise<RequestOutcome<GridDataResponse>> => {
            const page = (body as GridRequestBody | undefined)?.page ?? 1;

            return Promise.resolve({
                status: 'ok',
                data: { data: rows, current_page: page, per_page: 25, total: 75, last_page: 3, from: 1, to: 3 },
            });
        },
    });

    render(
        <UiAdapterProvider adapter={adapter}>
            <TooltipProvider>
                <ManagedDataGrid
                    schema={schema}
                    dataUrl={DATA_URL}
                    search={{ label: 'Search members', fields: ['column_name'] }}
                    quickFilter={STATUS}
                    toolbarStartItems={[]}
                    {...props}
                />
            </TooltipProvider>
        </UiAdapterProvider>,
        container ? { container } : undefined,
    );

    const bodies = () =>
        adapter.request.mock.calls.filter(([route]) => route.url === DATA_URL).map(([, body]) => body as GridRequestBody);

    return { adapter, bodies, lastBody: () => bodies().at(-1) as GridRequestBody, user: userEvent.setup() };
}

const group = () => screen.getByRole('toolbar', { name: 'Status' });
const chip = (name: string) => within(group()).getByRole('button', { name });
const pressed = () =>
    within(group())
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true')
        .map((button) => button.textContent);

afterEach(() => {
    cleanup();
    document.body.replaceChildren();
});

describe('ManagedDataGrid quick filter', () => {
    it('draws a group named by its label, a toggle button per option, with the option with no filter pressed', async () => {
        renderGrid();
        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(within(group()).getAllByRole('button').map((button) => button.textContent)).toEqual([
            'All',
            'Active',
            'Invited',
            'No status',
            'Any status',
        ]);
        expect(within(group()).getAllByRole('button').map((button) => button.getAttribute('aria-pressed'))).toEqual([
            'true',
            'false',
            'false',
            'false',
            'false',
        ]);
        expect(pressed()).toEqual(['All']);
    });

    it('sits after the search box, first in the toolbar', async () => {
        renderGrid();
        await screen.findByText(SAMPLE_PEOPLE[0]);

        const search = screen.getByRole('searchbox', { name: 'Search members' });

        expect(search.compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(
            group().compareDocumentPosition(screen.getByRole('button', { name: /advanced/i })) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    it('draws no chips for a grid without a quick filter', async () => {
        renderGrid({ quickFilter: undefined });
        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(screen.queryByRole('toolbar', { name: 'Status' })).not.toBeInTheDocument();
    });

    it("presses one chip at a time, each sending its one filter on the field, from page 1", async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(screen.getByRole('button', { name: 'Next page' }));
        await waitFor(() => expect(lastBody().page).toBe(2));

        await user.click(chip('Active'));

        expect(pressed()).toEqual(['Active']);
        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(FilterOperator.In, ['active'])]));
        expect(lastBody().page).toBe(1);

        await user.click(chip('Any status'));

        expect(pressed()).toEqual(['Any status']);
        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(FilterOperator.NotIn, [null])]));

        await user.click(chip('No status'));

        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(FilterOperator.In, [null])]));
    });

    it("clears the field's filter with the option with no filter", async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(chip('Invited'));
        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(FilterOperator.In, ['invited'])]));

        await user.click(chip('All'));

        expect(pressed()).toEqual(['All']);
        await waitFor(() => expect(lastBody().filter_sets).toEqual([]));
    });

    it('goes back to All when the pressed chip is pressed again, and keeps All pressed when it is', async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(chip('Active'));
        await user.click(chip('Active'));

        expect(pressed()).toEqual(['All']);
        await waitFor(() => expect(lastBody().filter_sets).toEqual([]));

        await user.click(chip('All'));

        expect(pressed()).toEqual(['All']);
    });

    it('keeps the search beside the chip, each in its own set, in the order they were set', async () => {
        const { lastBody, user } = renderGrid();
        const searchSet = {
            filter_set_operator: FilterSetOperator.Or,
            filters: [{ field: 'column_name', value: 'mira', filter_operator: FilterOperator.Contains }],
        };

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(chip('Active'));
        await user.type(screen.getByRole('searchbox', { name: 'Search members' }), 'mira');
        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(FilterOperator.In, ['active']), searchSet]));

        await user.click(chip('Invited'));

        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(FilterOperator.In, ['invited']), searchSet]));
        expect(screen.getByRole('searchbox', { name: 'Search members' })).toHaveValue('mira');
    });

    it("shows a chip's label as text, whatever it holds", async () => {
        const label = '<img src=x onerror=alert(1)>';

        renderGrid({ quickFilter: { ...STATUS, options: [{ label, filter: null }] } });
        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(chip(label)).toHaveTextContent(label);
        expect(document.querySelector('img')).toBeNull();
    });

    it('draws many chips, each sending its own filter', async () => {
        const options = Array.from({ length: 300 }, (_, index) => ({
            label: `Status ${index}`,
            filter: { operator: FilterOperator.In, value: [`status-${index}`] },
        }));
        const { lastBody, user } = renderGrid({ quickFilter: { ...STATUS, options } });

        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(within(group()).getAllByRole('button')).toHaveLength(300);
        expect(pressed()).toEqual([]);

        await user.click(chip('Status 299'));

        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(FilterOperator.In, ['status-299'])]));
    });

    it('is reached with Tab from the search box, on the pressed chip, and presses one with Space', async () => {
        const { lastBody, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(chip('Invited'));
        await user.click(screen.getByRole('searchbox', { name: 'Search members' }));
        await user.tab();

        expect(chip('Invited')).toHaveFocus();

        await user.keyboard('{ArrowRight}');

        expect(chip('No status')).toHaveFocus();

        await user.keyboard(' ');

        expect(pressed()).toEqual(['No status']);
        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(FilterOperator.In, [null])]));
    });
});

/*
 | A chip whose filter holds null (People's "No role", in [null]; Projects'
 | "Mine", notIn [null]) goes through the grid's own editors: the column's
 | popover and Advanced keep it while its condition is not edited. Active is
 | the control, whose value the editors show as text.
 */
describe.each([
    ['Active', FilterOperator.In, ['active']],
    ['No status', FilterOperator.In, [null]],
    ['Any status', FilterOperator.NotIn, [null]],
] as const)('a pressed chip in the editors (%s)', (name, operator, value) => {
    async function pressedChip() {
        const grid = renderGrid({ search: undefined });

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await grid.user.click(chip(name));
        await waitFor(() => expect(grid.lastBody().filter_sets).toEqual([chipSet(operator, value)]));

        return grid;
    }

    it('lets Advanced apply another change, keeping the chip', async () => {
        const { lastBody, user } = await pressedChip();

        await user.click(screen.getByRole('button', { name: /advanced \(1\)/i }));
        const sheet = await screen.findByRole('dialog', { name: /advanced filter and sort/i });

        expect(within(sheet).queryByRole('status')).toBeNull();
        expect(within(sheet).getByRole('combobox', { name: 'Filter operator' })).toHaveTextContent(operator);
        expect(within(sheet).getByRole('textbox', { name: 'Filter value' })).toHaveAttribute(
            'placeholder',
            value[0] === null ? '(none)' : 'Value',
        );

        await user.click(within(sheet).getByRole('radio', { name: /sort/i }));
        await user.click(within(sheet).getByRole('combobox', { name: 'Sort by field' }));
        await user.click(await screen.findByRole('option', { name: 'Name' }));
        await user.click(within(sheet).getByRole('button', { name: /^sort$/i }));
        await user.click(within(sheet).getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(lastBody().sorts).toEqual([{ field: 'column_name', sort_operator: 'asc' }]));
        expect(lastBody().filter_sets).toEqual([chipSet(operator, value)]);
        expect(pressed()).toEqual([name]);
    });

    it("keeps the chip when its column's popover is applied unchanged, showing its operator and value", async () => {
        const { lastBody, user } = await pressedChip();
        const before = lastBody();

        await user.click(screen.getByRole('button', { name: 'Filter Status' }));

        expect(await screen.findByRole('combobox', { name: 'Filter operator' })).toHaveTextContent(operator);
        expect(screen.getByRole('textbox', { name: 'Filter value' })).toHaveAttribute(
            'placeholder',
            value[0] === null ? '(none)' : 'Value',
        );

        await user.click(screen.getByRole('button', { name: 'Apply' }));

        expect(pressed()).toEqual([name]);
        expect(lastBody().filter_sets).toEqual(before.filter_sets);
    });

    it("replaces the chip's filter once its condition is edited in the popover", async () => {
        const { lastBody, user } = await pressedChip();

        await user.click(screen.getByRole('button', { name: 'Filter Status' }));
        await user.clear(await screen.findByRole('textbox', { name: 'Filter value' }));
        await user.type(screen.getByRole('textbox', { name: 'Filter value' }), 'invited');
        await user.click(screen.getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(lastBody().filter_sets).toEqual([chipSet(operator, ['invited'])]));
        expect(pressed()).toEqual(operator === FilterOperator.In ? ['Invited'] : []);
    });

    it("drops the chip's filter when its condition is removed in the popover", async () => {
        const { lastBody, user } = await pressedChip();

        await user.click(screen.getByRole('button', { name: 'Filter Status' }));
        await user.click(await screen.findByRole('button', { name: 'Remove filter' }));
        await user.click(screen.getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(lastBody().filter_sets).toEqual([]));
        expect(pressed()).toEqual(['All']);
    });
});

/** Waits out the timers Radix moves focus in. */
const settle = (ms = 30) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe.each(['light', 'shadow'] as const)('the chips from the keyboard, in the %s DOM', (where) => {
    async function drawn() {
        let root: Document | ShadowRoot = document;
        let container: HTMLElement | undefined;

        if (where === 'shadow') {
            const shadowed = inShadow();

            root = shadowed.shadow;
            container = shadowed.mount;
        }

        renderGrid({ search: undefined }, container);

        const scope = within(container ?? document.body);

        await scope.findByText(SAMPLE_PEOPLE[0]);

        const box = scope.getByRole('toolbar', { name: 'Status' });
        const named = (name: string) => within(box).getByRole('button', { name });
        const press = async (key: string) => {
            fireEvent.keyDown(root.activeElement!, { key });
            await settle();
        };

        return { root, box, named, press };
    }

    it('enters the group on the pressed chip, not the last', async () => {
        const { root, box, named } = await drawn();

        fireEvent.click(named('Invited'));
        (root.activeElement as HTMLElement | null)?.blur();
        box.focus();
        await settle();

        expect(root.activeElement).toBe(named('Invited'));
    });

    it('moves one chip at a time with the arrows, goes to the ends with Home and End, and goes round', async () => {
        const { root, named, press } = await drawn();

        named('All').focus();

        await press('ArrowRight');
        expect(root.activeElement).toBe(named('Active'));

        await press('ArrowDown');
        expect(root.activeElement).toBe(named('Invited'));

        await press('ArrowLeft');
        expect(root.activeElement).toBe(named('Active'));

        await press('End');
        expect(root.activeElement).toBe(named('Any status'));

        await press('ArrowRight');
        expect(root.activeElement).toBe(named('All'));

        await press('ArrowUp');
        expect(root.activeElement).toBe(named('Any status'));

        await press('Home');
        expect(root.activeElement).toBe(named('All'));
    });

    it('presses the chip with the focus on Enter, and changes nothing on a key it does not use', async () => {
        const { root, named, press } = await drawn();

        named('All').focus();
        await press('ArrowRight');
        await press('x');
        expect(root.activeElement).toBe(named('Active'));

        // A button presses on Enter as a click; jsdom does not, so the click stands for it.
        fireEvent.click(root.activeElement!);
        await settle();

        expect(named('Active')).toHaveAttribute('aria-pressed', 'true');
        expect(vi.isFakeTimers()).toBe(false);
    });
});
