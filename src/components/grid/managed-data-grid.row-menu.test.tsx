import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestOutcome } from '../../adapter';
import { UiAdapterProvider } from '../../adapter';
import type { GridDataResponse, GridRow, GridSchema, RowMenuItem } from '../../lib/grid/types';
import { firstNameOf, SAMPLE_PEOPLE } from '../../sample-people';
import { testAdapter } from '../../test-support';
import { inShadow } from '../../test-shadow';
import { TooltipProvider } from '../tooltip';
import { ManagedDataGrid } from './managed-data-grid';

const DATA_URL = '/grids/members/data';

const column = (field: string, header: string, type: 'text' | 'number'): GridSchema['columns'][number] => ({
    field,
    header,
    type,
    pin: 'none',
    is_row_key: field === 'column_id',
    is_sortable: true,
    is_filterable: false,
    is_hidden: false,
    meta: {},
});

const schema: GridSchema = {
    visualization_key: 'grids.members',
    columns: [column('column_id', 'Id', 'number'), column('column_name', 'Name', 'text'), column('column_email', 'Email', 'text')],
    floating_filters: [],
    default_sorts: [],
};

const people = (count: number): GridRow[] =>
    Array.from({ length: count }, (_, index) => {
        const name = SAMPLE_PEOPLE[index % SAMPLE_PEOPLE.length];

        return { column_id: index + 1, column_name: name, column_email: `${firstNameOf(name).toLowerCase()}${index + 1}@example.com` };
    });

const page = (rows: GridRow[]): RequestOutcome<GridDataResponse> => ({
    status: 'ok',
    data: { data: rows, current_page: 1, per_page: 25, total: rows.length, last_page: 1, from: rows.length ? 1 : null, to: rows.length || null },
});

/** Host handlers, and the items a row's menu holds: two, then a destructive one. */
function handlers() {
    const send = vi.fn();
    const rename = vi.fn();
    const remove = vi.fn();
    const rowActions = vi.fn((_row: GridRow): RowMenuItem[] => [
        { label: 'Send link', run: send },
        { label: 'Rename', run: rename },
        { label: 'Remove', destructive: true, run: remove },
    ]);

    return { send, rename, remove, rowActions };
}

/** A page grid with a row menu, whose data request answers `answer`, in the document or in `container`. */
function renderGrid(
    props: Partial<Parameters<typeof ManagedDataGrid>[0]> = {},
    { answer = () => Promise.resolve(page(people(3))), container }: { answer?: () => Promise<RequestOutcome<unknown>>; container?: HTMLElement } = {},
) {
    const host = handlers();
    const onRowClick = vi.fn();
    const adapter = testAdapter({ request: answer });

    render(
        <UiAdapterProvider adapter={adapter}>
            <TooltipProvider>
                <ManagedDataGrid
                    schema={schema}
                    dataUrl={DATA_URL}
                    selectable
                    onRowClick={onRowClick}
                    rowActions={host.rowActions}
                    rowLabel={(row) => String(row.column_name)}
                    {...props}
                />
            </TooltipProvider>
        </UiAdapterProvider>,
        container ? { container } : undefined,
    );

    return { ...host, onRowClick, user: userEvent.setup() };
}

const trigger = (name: string) => screen.getByRole('button', { name: `Actions for ${name}` });

afterEach(() => {
    cleanup();
    document.body.replaceChildren();
});

describe('ManagedDataGrid row menu', () => {
    it('draws a ⋯ button on each row, named for the row, in a last column whose header says Actions', async () => {
        const { rowActions } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);

        const headers = screen.getAllByRole('columnheader');

        expect(headers.at(-1)).toHaveAccessibleName('Actions');
        expect(screen.getAllByRole('button', { name: /^Actions for / }).map((button) => button.getAttribute('aria-label'))).toEqual(
            SAMPLE_PEOPLE.slice(0, 3).map((name) => `Actions for ${name}`),
        );

        for (const row of screen.getAllByRole('row').slice(1)) {
            const cells = within(row).getAllByRole('cell');

            expect(within(cells.at(-1)!).getByRole('button', { name: /^Actions for / })).toHaveAttribute('aria-haspopup', 'menu');
        }

        // The items are asked for when a menu opens, never for every row up front.
        expect(rowActions).not.toHaveBeenCalled();
    });

    it("names the button by the row's key without a rowLabel", async () => {
        renderGrid({ rowLabel: undefined });
        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(screen.getByRole('button', { name: 'Actions for 2' })).toBeInTheDocument();
    });

    it.each([
        ['null', null],
        ['a number', 42],
        ['an object', { name: 'x' }],
        ['blank text', '  '],
    ])("names the button by the row's key when rowLabel gives %s, and never throws", async (_label, given) => {
        renderGrid({ rowLabel: () => given as unknown as string });
        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(screen.getAllByRole('button', { name: /^Actions for / }).map((button) => button.getAttribute('aria-label'))).toEqual([
            'Actions for 1',
            'Actions for 2',
            'Actions for 3',
        ]);
    });

    it('keeps the menu out of the Columns menu, and draws no button for a grid without rowActions', async () => {
        const { user } = renderGrid({ rowActions: undefined });

        await screen.findByText(SAMPLE_PEOPLE[0]);

        expect(screen.queryByRole('button', { name: /^Actions for / })).not.toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();

        cleanup();
        renderGrid();
        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(screen.getByRole('button', { name: 'Columns' }));

        expect(within(await screen.findByRole('menu')).queryByRole('menuitemcheckbox', { name: /actions/i })).not.toBeInTheDocument();
    });

    it("lists the host's items for that row, and runs the one picked with the row, without opening or selecting it", async () => {
        const { rowActions, rename, send, onRowClick, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(trigger(SAMPLE_PEOPLE[1]));

        const menu = await screen.findByRole('menu', { name: `Actions for ${SAMPLE_PEOPLE[1]}` });

        expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Send link', 'Rename', 'Remove']);
        expect(rowActions).toHaveBeenCalledWith(expect.objectContaining({ column_id: 2 }));
        expect(rowActions.mock.calls.every(([row]) => (row as GridRow).column_id === 2)).toBe(true);

        await user.click(within(menu).getByRole('menuitem', { name: 'Rename' }));

        expect(rename).toHaveBeenCalledTimes(1);
        expect(rename).toHaveBeenCalledWith(expect.objectContaining({ column_id: 2, column_name: SAMPLE_PEOPLE[1] }));
        expect(send).not.toHaveBeenCalled();
        expect(onRowClick).not.toHaveBeenCalled();
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(screen.getAllByRole('checkbox', { name: 'Select row' }).every((box) => box.getAttribute('aria-checked') === 'false')).toBe(true);
        expect(trigger(SAMPLE_PEOPLE[1])).toHaveFocus();
    });

    it('opens and picks from the keyboard without opening the row', async () => {
        const { send, onRowClick, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        trigger(SAMPLE_PEOPLE[0]).focus();
        await user.keyboard('{Enter}');

        const menu = await screen.findByRole('menu');

        await waitFor(() => expect(within(menu).getByRole('menuitem', { name: 'Send link' })).toHaveFocus());
        expect(trigger(SAMPLE_PEOPLE[0])).toHaveAttribute('aria-expanded', 'true');

        await user.keyboard('{Enter}');

        expect(send).toHaveBeenCalledWith(expect.objectContaining({ column_id: 1 }));
        expect(onRowClick).not.toHaveBeenCalled();

        await user.keyboard(' ');
        expect(screen.getByRole('menu')).toBeInTheDocument();
        await user.keyboard('{Escape}');
        expect(onRowClick).not.toHaveBeenCalled();
    });

    it('closes on Escape, giving the focus back to its button, and still opens a row clicked elsewhere', async () => {
        const { onRowClick, user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(trigger(SAMPLE_PEOPLE[2]));
        await screen.findByRole('menu');
        await user.keyboard('{Escape}');

        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(trigger(SAMPLE_PEOPLE[2])).toHaveFocus();
        expect(onRowClick).not.toHaveBeenCalled();

        await user.click(screen.getByText(SAMPLE_PEOPLE[2]));

        expect(onRowClick).toHaveBeenCalledWith(expect.objectContaining({ column_id: 3 }));
    });

    it('sets a destructive item apart with a separator, in the destructive colour', async () => {
        const { user } = renderGrid();

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(trigger(SAMPLE_PEOPLE[0]));

        const menu = await screen.findByRole('menu');
        const remove = within(menu).getByRole('menuitem', { name: 'Remove' });

        expect(within(menu).getAllByRole('separator')).toHaveLength(1);
        expect(remove.previousElementSibling).toHaveAttribute('role', 'separator');
        expect(remove).toHaveAttribute('data-variant', 'destructive');
        expect(within(menu).getByRole('menuitem', { name: 'Rename' })).toHaveAttribute('data-variant', 'default');
    });

    it("shows the host's labels as text, and bounds a huge row label", async () => {
        const label = '<img src=x onerror=alert(1)>';
        const huge = 'long label '.repeat(10_000);

        renderGrid({ rowActions: () => [{ label, run: vi.fn() }], rowLabel: () => huge });
        await screen.findByText(SAMPLE_PEOPLE[0]);

        const [button] = screen.getAllByRole('button', { name: /^Actions for / });

        expect(button.getAttribute('aria-label')!.length).toBeLessThanOrEqual(300);
        expect(button.getAttribute('aria-label')).toMatch(/^Actions for long label long label .*…$/);

        await userEvent.setup().click(button);

        expect(await screen.findByRole('menuitem', { name: label })).toHaveTextContent(label);
        expect(document.querySelector('img')).toBeNull();
    });

    it('draws a button on each of many rows, and asks for the items of none of them', async () => {
        const { rowActions } = renderGrid({}, { answer: () => Promise.resolve(page(people(400))) });

        await waitFor(() => expect(screen.getAllByRole('button', { name: /^Actions for / })).toHaveLength(400));
        expect(rowActions).not.toHaveBeenCalled();
    });

    it('shows a menu with no items when the host gives none, with nothing to pick', async () => {
        const { user } = renderGrid({ rowActions: () => [] });

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(trigger(SAMPLE_PEOPLE[0]));

        expect(within(await screen.findByRole('menu')).queryAllByRole('menuitem')).toEqual([]);
    });
});

describe('ManagedDataGrid row menu beside the body states', () => {
    const states: [string, () => Promise<RequestOutcome<unknown>>, (cells: number) => void][] = [
        [
            'empty',
            () => Promise.resolve(page([])),
            (cells) => expect(screen.getByText('No results.').closest('td')).toHaveAttribute('colspan', String(cells)),
        ],
        [
            'failed',
            () => Promise.resolve({ status: 'failed' }),
            (cells) => {
                expect(screen.getByText('Failed to load data.').closest('td')).toHaveAttribute('colspan', String(cells));
                expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
            },
        ],
        [
            'refused for want of a confirmation',
            () => Promise.resolve({ status: 'locked' }),
            (cells) => expect(screen.getByText('Confirm your password to see this.').closest('td')).toHaveAttribute('colspan', String(cells)),
        ],
        [
            'loading',
            () => new Promise(() => {}),
            (cells) => {
                const skeletonRows = screen.getAllByRole('row').slice(1);

                expect(skeletonRows).toHaveLength(5);
                expect(skeletonRows.every((row) => within(row).getAllByRole('cell').length === cells)).toBe(true);
            },
        ],
    ];

    it.each(states)('draws the %s body across every column, the menu column too, with no ⋯ button', async (_name, answer, check) => {
        renderGrid({}, { answer });

        await waitFor(() => check(screen.getAllByRole('columnheader').length));
        // A checkbox, the schema's three columns, and the menu's.
        expect(screen.getAllByRole('columnheader')).toHaveLength(5);
        expect(screen.queryByRole('button', { name: /^Actions for / })).not.toBeInTheDocument();
    });
});

/** Waits out the timers Radix moves focus in. */
const settle = (ms = 30) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

/** Renders the grid in the document or in a shadow root, and opens the first row's menu from the keyboard with `key`. */
async function openFromKeyboard(
    where: 'light' | 'shadow',
    { key = 'Enter', props = {} }: { key?: string; props?: Partial<Parameters<typeof ManagedDataGrid>[0]> } = {},
) {
    let root: Document | ShadowRoot = document;
    let container: HTMLElement | undefined;

    if (where === 'shadow') {
        const shadowed = inShadow();

        root = shadowed.shadow;
        container = shadowed.mount;
    }

    const host = renderGrid(props, { container });
    const scope = within(container ?? document.body);

    await scope.findByText(SAMPLE_PEOPLE[0]);

    const button = scope.getByRole('button', { name: `Actions for ${SAMPLE_PEOPLE[0]}` });

    button.focus();
    fireEvent.keyDown(button, { key });
    await settle();

    const menu = (root as ParentNode).querySelector<HTMLElement>('[role="menu"]')!;
    const item = (name: string) => within(menu).getByRole('menuitem', { name });
    const press = async (pressed: string) => {
        fireEvent.keyDown(root.activeElement!, { key: pressed });
        await settle();
    };

    return { ...host, root, button, menu, item, press };
}

describe.each(['light', 'shadow'] as const)('the row menu from the keyboard, in the %s DOM', (where) => {
    const opened = (key?: string) => openFromKeyboard(where, { key });

    it('opens in the root its button is in, with the focus on the first item', async () => {
        const { root, menu, item } = await opened();

        expect(menu.getRootNode()).toBe(root);
        expect(root.activeElement).toBe(item('Send link'));
    });

    it('opens on the first item with ↓ too', async () => {
        const { root, item } = await opened('ArrowDown');

        expect(root.activeElement).toBe(item('Send link'));
    });

    it('moves one item at a time with ↑ and ↓, stops at the ends, and goes to them with Home and End', async () => {
        const { root, item, press } = await opened();

        await press('ArrowDown');
        expect(root.activeElement).toBe(item('Rename'));

        await press('ArrowDown');
        await press('ArrowDown');
        expect(root.activeElement).toBe(item('Remove'));

        await press('ArrowUp');
        expect(root.activeElement).toBe(item('Rename'));

        await press('Home');
        expect(root.activeElement).toBe(item('Send link'));

        await press('End');
        expect(root.activeElement).toBe(item('Remove'));

        await press('ArrowUp');
        await press('ArrowUp');
        await press('ArrowUp');
        expect(root.activeElement).toBe(item('Send link'));
    });

    it('runs the item with the focus on Enter, with the row, and opens no row', async () => {
        const { item, press, rename, onRowClick } = await opened();

        await press('ArrowDown');
        expect(item('Rename')).toBeTruthy();
        await press('Enter');

        expect(rename).toHaveBeenCalledWith(expect.objectContaining({ column_id: 1 }));
        expect(onRowClick).not.toHaveBeenCalled();
    });

    it('closes on Escape and gives the focus back to its button', async () => {
        const { root, button, press } = await opened();

        await press('Escape');

        expect((root as ParentNode).querySelector('[role="menu"]')).toBeNull();
        expect(root.activeElement).toBe(button);
    });
});

const REASON = 'Only an owner can rename a member';

/** A row's items with a disabled one between two that run: Rename, said why by `reason` (null: no reason). */
function withDisabled(reason: string | null = REASON) {
    const send = vi.fn();
    const rename = vi.fn();
    const remove = vi.fn();
    const rowActions = (_row: GridRow): RowMenuItem[] => [
        { label: 'Send link', run: send },
        { label: 'Rename', disabled: true, disabledReason: reason ?? undefined, run: rename },
        { label: 'Remove', destructive: true, run: remove },
    ];

    return { send, rename, remove, rowActions };
}

describe('a disabled row menu item', () => {
    /** Opens the first row's menu with the pointer. */
    async function openWith(items: ReturnType<typeof withDisabled>) {
        const host = renderGrid({ rowActions: items.rowActions });

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await host.user.click(trigger(SAMPLE_PEOPLE[0]));

        return { ...host, menu: await screen.findByRole('menu') };
    }

    it('stays in its place, marked aria-disabled, and is described by its reason', async () => {
        const { menu } = await openWith(withDisabled());
        const entries = within(menu).getAllByRole('menuitem');

        expect(entries.map((entry) => entry.textContent)).toEqual(['Send link', 'Rename', 'Remove']);
        expect(entries[1]).toHaveAttribute('aria-disabled', 'true');
        expect(entries[1]).toHaveAccessibleDescription(REASON);
        expect(entries[0]).not.toHaveAttribute('aria-disabled');
        expect(entries[2]).not.toHaveAttribute('aria-disabled');
    });

    it('runs nothing and keeps the menu open when clicked, while the items around it still run', async () => {
        const items = withDisabled();
        const { user, onRowClick } = await openWith(items);

        await user.click(screen.getByRole('menuitem', { name: 'Rename' }));

        expect(items.rename).not.toHaveBeenCalled();
        expect(onRowClick).not.toHaveBeenCalled();
        expect(screen.getByRole('menu')).toBeInTheDocument();

        await user.click(screen.getByRole('menuitem', { name: 'Send link' }));

        expect(items.send).toHaveBeenCalledWith(expect.objectContaining({ column_id: 1 }));
        await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    });

    it('shows its reason as a tooltip while the pointer is over it', async () => {
        const { user } = await openWith(withDisabled());

        await user.hover(screen.getByRole('menuitem', { name: 'Rename' }));

        expect(await screen.findByRole('tooltip')).toHaveTextContent(REASON);
    });

    it('keeps its reason showing when it is clicked', async () => {
        const { user } = await openWith(withDisabled());
        const rename = screen.getByRole('menuitem', { name: 'Rename' });

        await user.hover(rename);
        await screen.findByRole('tooltip');
        await user.click(rename);

        expect(screen.getByRole('tooltip')).toHaveTextContent(REASON);
    });

    it('closes its reason, and not the menu, when the pointer goes down on another item', async () => {
        await openWith(withDisabled());

        act(() => screen.getByRole('menuitem', { name: 'Rename' }).focus());
        await screen.findByRole('tooltip');
        await settle();
        fireEvent.pointerDown(screen.getByRole('menuitem', { name: 'Send link' }));

        await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
        expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    it('shows a reason as text, never as markup', async () => {
        const markup = '<b>Owners</b> only';
        const { user } = await openWith(withDisabled(markup));

        await user.hover(screen.getByRole('menuitem', { name: 'Rename' }));

        expect((await screen.findByRole('tooltip')).textContent).toBe(markup);
        expect(document.querySelector('b')).toBeNull();
    });

    it('a reason that is not text does not throw', async () => {
        const { menu } = await openWith(withDisabled(42 as unknown as string));
        const rename = within(menu).getByRole('menuitem', { name: 'Rename' });

        expect(rename).toHaveAttribute('aria-disabled', 'true');
        expect(rename).not.toHaveAccessibleDescription();
    });

    it('shows no reason that is blank: no description and no tooltip', async () => {
        const { user } = await openWith(withDisabled('   '));
        const rename = screen.getByRole('menuitem', { name: 'Rename' });

        await user.hover(rename);
        await settle();

        expect(rename).not.toHaveAttribute('aria-describedby');
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('shows no reason on an item that is not disabled, which still runs', async () => {
        const run = vi.fn();
        const { user } = renderGrid({ rowActions: () => [{ label: 'Rename', disabledReason: 'Owners only', run }] });

        await screen.findByText(SAMPLE_PEOPLE[0]);
        await user.click(trigger(SAMPLE_PEOPLE[0]));

        const rename = await screen.findByRole('menuitem', { name: 'Rename' });

        await user.hover(rename);
        await settle();

        expect(rename).not.toHaveAttribute('aria-disabled');
        expect(rename).not.toHaveAccessibleDescription();
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

        await user.click(rename);

        expect(run).toHaveBeenCalledWith(expect.objectContaining({ column_id: 1 }));
    });

    it('has no description and no tooltip without a reason, and still runs nothing', async () => {
        const items = withDisabled(null);
        const { user } = await openWith(items);
        const rename = screen.getByRole('menuitem', { name: 'Rename' });

        await user.hover(rename);
        await user.click(rename);

        expect(rename).toHaveAttribute('aria-disabled', 'true');
        expect(rename).not.toHaveAccessibleDescription();
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
        expect(items.rename).not.toHaveBeenCalled();
    });
});

describe.each(['light', 'shadow'] as const)('a disabled row menu item from the keyboard, in the %s DOM', (where) => {
    it('is reached by the arrow keys, shows its reason in a tooltip in the same root, and runs nothing on Enter or Space', async () => {
        const items = withDisabled();
        const { root, item, press, onRowClick } = await openFromKeyboard(where, { props: { rowActions: items.rowActions } });

        await press('ArrowDown');

        expect(root.activeElement).toBe(item('Rename'));

        const tooltip = await waitFor(() => {
            const shown = (root as ParentNode).querySelector('[role="tooltip"]');

            expect(shown).not.toBeNull();

            return shown as HTMLElement;
        });

        expect(tooltip).toHaveTextContent(REASON);

        await press('Enter');
        await press(' ');

        expect(items.rename).not.toHaveBeenCalled();
        expect(onRowClick).not.toHaveBeenCalled();
        expect((root as ParentNode).querySelector('[role="menu"]')).not.toBeNull();

        await press('ArrowDown');

        expect(root.activeElement).toBe(item('Remove'));
    });

    it('keeps its reason showing in the same root when it is clicked, and runs nothing', async () => {
        const items = withDisabled();
        const { root, item, press } = await openFromKeyboard(where, { props: { rowActions: items.rowActions } });
        const user = userEvent.setup();

        await press('ArrowDown');
        await waitFor(() => expect((root as ParentNode).querySelector('[role="tooltip"]')).not.toBeNull());
        await user.click(item('Rename'));
        await settle();

        expect((root as ParentNode).querySelector('[role="tooltip"]')).not.toBeNull();
        expect(items.rename).not.toHaveBeenCalled();
    });

    it('closes the menu on Escape while its reason shows, and gives the focus back to the button', async () => {
        const items = withDisabled();
        const { root, button, press } = await openFromKeyboard(where, { props: { rowActions: items.rowActions } });

        await press('ArrowDown');
        await press('Escape');

        expect((root as ParentNode).querySelector('[role="menu"]')).toBeNull();
        expect(root.activeElement).toBe(button);
    });
});
