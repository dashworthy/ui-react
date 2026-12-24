import {
    act,
    render as rtlRender,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestOptions, RequestOutcome, Route } from '../../adapter';
import { adapterWrapper, testAdapter } from '../../test-support';
import type { TestAdapter } from '../../test-support';
import type {
    DatagridView,
    DatagridViewRoutes,
} from '../../lib/grid/datagrid-views';
import { VIEWS_LIST_TIMEOUT_MS } from '../../lib/grid/datagrid-views';
import { useGridSelection } from '../../lib/grid/grid-selection-context';
import { ToolbarItemKind } from '../../lib/grid/types';
import type {
    GridDataResponse,
    GridSchema,
    GridToolbarItem,
} from '../../lib/grid/types';
import type { FetchStatus } from '../../lib/use-visualization-data';
import { ManagedDataGrid } from './managed-data-grid';

const post = vi.fn();
const transform = vi.fn();

// `state` is a hoisted mutable holder so `useHttp`'s mock can read `response` live on every
// call, letting tests reassign it mid-test (e.g. to simulate a page-2 fetch) and have the
// next render pick up the new value.
const state = vi.hoisted(() => {
    const page1Response: GridDataResponse = {
        data: [
            { column_id: 1, column_name: 'Ada', column_email: 'ada@example.com' },
            { column_id: 2, column_name: 'Bo', column_email: 'bo@example.com' },
        ],
        current_page: 1,
        per_page: 25,
        total: 2,
        last_page: 1,
        from: 1,
        to: 2,
    };

    return {
        page1Response,
        response: page1Response as GridDataResponse | null,
        status: 'ready' as FetchStatus,
    };
});

/** The adapter every render in this file is wrapped in; reset before each test (timezone UTC). */
let adapter: TestAdapter;

/** Renders `ui` under the current test adapter, as the host app supplies one. */
function render(ui: ReactNode) {
    return rtlRender(ui, { wrapper: adapterWrapper(adapter) });
}

/*
 | The grid's data and schema requests, as useVisualizationData sends them:
 | `transform` sets the body and `post` sends it, once per distinct url and
 | body, and every one answers `state.response` with `state.status`. The views requests go
 | through the adapter's `request`, which each test answers.
 */
vi.mock('../../lib/use-visualization-data', async () => {
    const { useEffect, useEffectEvent } = await import('react');

    return {
        useVisualizationData: (
            url: string | null,
            body: object,
            { enabled = true }: { enabled?: boolean } = {},
        ) => {
            const key = JSON.stringify(body);
            const refetch = () => {
                transform(() => body);

                return Promise.resolve(post(url));
            };
            const fetchForChange = useEffectEvent(() => {
                void refetch();
            });

            useEffect(() => {
                if (enabled && url !== null) {
                    fetchForChange();
                }
            }, [key, url, enabled]);

            return {
                status: state.status,
                response: state.response,
                refetch,
            };
        },
    };
});

const schema: GridSchema = {
    visualization_key: 'grids.users',
    columns: [
        {
            field: 'column_id',
            header: 'Id',
            type: 'number',
            pin: 'left',
            is_row_key: true,
            is_sortable: true,
            is_filterable: false,
            is_hidden: false,
            meta: {},
        },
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
        {
            field: 'column_email',
            header: 'Email',
            type: 'text',
            pin: 'none',
            is_row_key: false,
            is_sortable: true,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        },
    ],
    floating_filters: [
        {
            field: 'floating_filter_created_at',
            header: 'Created',
            type: 'date_range',
            meta: {},
        },
    ],
    default_sorts: [
        { field: 'column_created_at', sort_operator: 'desc' as never },
    ],
};

beforeEach(() => {
    adapter = testAdapter();
    post.mockReset().mockResolvedValue(undefined);
    transform.mockReset();
    state.response = state.page1Response;
    state.status = 'ready';
});

describe('ManagedDataGrid', () => {
    it('renders rows from the pushed schema + fetched data', async () => {
        render(<ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />);
        expect(await screen.findByText('Ada')).toBeInTheDocument();
        expect(screen.getByText('bo@example.com')).toBeInTheDocument();
        // header columns present
        expect(
            screen.getByRole('columnheader', { name: /name/i }),
        ).toBeInTheDocument();
    });

    /*
     | The body skeletons only while it has no rows to show: a later request
     | (the next page, a new filter) keeps the rows on screen until the new
     | ones land.
     */
    it('skeletons the body while the first page loads', () => {
        state.response = null;
        state.status = 'loading';

        const { container } = render(
            <ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />,
        );

        expect(
            container.querySelectorAll('tbody [data-slot="skeleton"]').length,
        ).toBeGreaterThan(0);
        expect(screen.queryByText('No results.')).not.toBeInTheDocument();
    });

    it('keeps the rows on screen while a later request loads', () => {
        state.status = 'loading';

        const { container } = render(
            <ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />,
        );

        expect(screen.getByText('Ada')).toBeInTheDocument();
        expect(
            container.querySelector('tbody [data-slot="skeleton"]'),
        ).toBeNull();
    });

    it('shows the failure with a Retry when the data failed', () => {
        state.status = 'failed';

        render(<ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />);

        expect(screen.getByText('Failed to load data.')).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Retry' }),
        ).toBeInTheDocument();
    });

    it('re-syncs the columns-menu checkbox after a toggle without reopening', async () => {
        // Regression: the menu read visibility off the stable `table` ref, so it
        // never re-rendered on toggle — the checkbox stayed checked while the
        // column was hidden, and re-clicking then used that stale value so the
        // column could not be brought back. Passing columnVisibility as a prop
        // makes the open menu re-render and the checkbox re-sync.
        render(<ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />);
        await screen.findByText('Ada');

        expect(
            screen.getByRole('columnheader', { name: /email/i }),
        ).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Columns' }));

        const emailItem = await screen.findByRole('menuitemcheckbox', {
            name: /email/i,
        });
        expect(emailItem).toHaveAttribute('aria-checked', 'true');

        await userEvent.click(emailItem);

        // Column hidden, and — crucially — the still-open menu's checkbox flips to
        // unchecked in sync (on the pre-fix code it stayed 'true').
        expect(
            screen.queryByRole('columnheader', { name: /email/i }),
        ).not.toBeInTheDocument();
        expect(
            await screen.findByRole('menuitemcheckbox', { name: /email/i }),
        ).toHaveAttribute('aria-checked', 'false');
    });

    it('names a column the schema sends without a header by its field in the columns menu, and toggles it', async () => {
        // A schema read from the server is not checked against its type: a column whose header is null or missing
        // is listed by its field, as the menu did when it read the table's columns.
        const headerless: GridSchema = {
            ...schema,
            columns: schema.columns.map((column) =>
                column.field === 'column_email'
                    ? { ...column, header: null as never }
                    : column,
            ),
        };

        render(<ManagedDataGrid dataUrl="/grids/users/data" schema={headerless} />);
        await screen.findByText('Ada');
        await userEvent.click(screen.getByRole('button', { name: 'Columns' }));

        const items = await screen.findAllByRole('menuitemcheckbox');

        expect(items.map((item) => item.textContent)).toEqual(['Name', 'column_email']);

        await userEvent.click(items[1]);

        expect(screen.queryByText('bo@example.com')).not.toBeInTheDocument();
        expect(items[1]).toHaveAttribute('aria-checked', 'false');
    });

    it('applies a column filter set and includes it in the built request', async () => {
        render(<ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />);
        await screen.findByText('Ada');

        await userEvent.click(
            screen.getByRole('button', { name: /filter name/i }),
        );
        await userEvent.type(
            await screen.findByPlaceholderText(/value/i),
            'acme',
        );
        await userEvent.click(screen.getByRole('button', { name: /apply/i }));

        const lastTransform = transform.mock.calls.at(-1)?.[0];
        expect(lastTransform).toBeDefined();
        expect(lastTransform()).toEqual(
            expect.objectContaining({
                filter_sets: [
                    {
                        filter_set_operator: 'and',
                        filters: [
                            {
                                field: 'column_name',
                                value: 'acme',
                                filter_operator: 'contains',
                            },
                        ],
                    },
                ],
            }),
        );
    });

    it('selects a row and runs a toolbar action with the selected row object', async () => {
        const run = vi.fn();
        const toolbarStartItems: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Deactivate',
                icon: <span aria-hidden>x</span>,
                run,
            },
        ];
        render(
            <ManagedDataGrid
                selectable
                dataUrl="/grids/users/data"
                schema={schema}
                toolbarStartItems={toolbarStartItems}
            />,
        );
        await screen.findByText('Ada');

        const firstRow = screen.getByText('Ada').closest('tr')!;
        await userEvent.click(within(firstRow).getByRole('checkbox'));
        expect(screen.getByText(/1 selected/i)).toBeInTheDocument();

        await userEvent.click(
            screen.getByRole('button', { name: 'Deactivate' }),
        );
        expect(run).toHaveBeenCalledWith([
            expect.objectContaining({ column_name: 'Ada' }),
        ]);
    });

    it('retains a row selected on page 1 after navigating to page 2', async () => {
        state.response = {
            data: [
                { column_id: 1, column_name: 'Ada', column_email: 'ada@example.com' },
                { column_id: 2, column_name: 'Bo', column_email: 'bo@example.com' },
            ],
            current_page: 1,
            per_page: 25,
            total: 4,
            last_page: 2,
            from: 1,
            to: 2,
        };

        const run = vi.fn();
        const toolbarStartItems: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Deactivate',
                icon: <span aria-hidden>x</span>,
                run,
            },
        ];
        render(
            <ManagedDataGrid
                selectable
                dataUrl="/grids/users/data"
                schema={schema}
                toolbarStartItems={toolbarStartItems}
            />,
        );
        await screen.findByText('Ada');

        const firstRow = screen.getByText('Ada').closest('tr')!;
        await userEvent.click(within(firstRow).getByRole('checkbox'));
        expect(screen.getByText(/1 selected/i)).toBeInTheDocument();

        // Simulate the next page's fetch resolving before the "Next page" click is processed.
        state.response = {
            data: [
                { column_id: 3, column_name: 'Cy', column_email: 'cy@example.com' },
                { column_id: 4, column_name: 'Di', column_email: 'di@example.com' },
            ],
            current_page: 2,
            per_page: 25,
            total: 4,
            last_page: 2,
            from: 3,
            to: 4,
        };

        await userEvent.click(
            screen.getByRole('button', { name: 'Next page' }),
        );
        await screen.findByText('Cy');
        expect(screen.queryByText('Ada')).not.toBeInTheDocument();

        // Ada is no longer in `rows`, but the selection ref cache keeps her row object alive.
        expect(screen.getByText(/1 selected/i)).toBeInTheDocument();

        await userEvent.click(
            screen.getByRole('button', { name: 'Deactivate' }),
        );
        expect(run).toHaveBeenCalledWith([
            expect.objectContaining({ column_name: 'Ada' }),
        ]);
    });

    /*
     | A page's add action is the toolbar's first item, before the Actions
     | menu: a plain icon button with the standard Plus icon, named by its
     | label and a tooltip, like the toolbar's other icon buttons. A viewer
     | who may not add does not see it at all.
     */
    describe('primaryAction', () => {
        const actions: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [{ label: 'Resend', run: vi.fn() }],
            },
        ];

        it('renders first on the toolbar, before the Actions menu, as a Plus icon button', async () => {
            const { container } = render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    selectable
                    toolbarStartItems={actions}
                    primaryAction={{ label: 'Invite member', run: vi.fn() }}
                />,
            );
            await screen.findByText('Ada');

            const start = container.querySelector<HTMLElement>(
                '[data-slot="toolbar-start"]',
            )!;
            const buttons = within(start).getAllByRole('button');
            const add = screen.getByRole('button', { name: 'Invite member' });

            expect(buttons[0]).toBe(add);
            expect(buttons[1]).toHaveTextContent('Actions');
            expect(add.querySelector('svg.lucide-plus')).not.toBeNull();
            // Icon only: the label is its accessible name, not visible text.
            expect(add).toHaveTextContent(/^$/);
            expect(add).toHaveAttribute('aria-label', 'Invite member');
            // The toolbar's ghost icon-button style, not a filled primary button.
            expect(add).not.toHaveClass('bg-primary');
        });

        it('names itself with a tooltip on hover', async () => {
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    primaryAction={{ label: 'Create role', run: vi.fn() }}
                />,
            );
            await screen.findByText('Ada');

            await userEvent.hover(
                screen.getByRole('button', { name: 'Create role' }),
            );

            expect(await screen.findByRole('tooltip')).toHaveTextContent(
                'Create role',
            );
        });

        it('runs when clicked', async () => {
            const run = vi.fn();
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    primaryAction={{ label: 'Create role', run }}
                />,
            );
            await screen.findByText('Ada');

            await userEvent.click(
                screen.getByRole('button', { name: 'Create role' }),
            );
            expect(run).toHaveBeenCalledTimes(1);
        });

        it('is not rendered when not visible', async () => {
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    primaryAction={{
                        label: 'Create role',
                        run: vi.fn(),
                        visible: false,
                    }}
                />,
            );
            await screen.findByText('Ada');

            expect(
                screen.queryByRole('button', { name: 'Create role' }),
            ).not.toBeInTheDocument();
        });
    });

    /*
     | Edit and delete actions sit on the toolbar as Pencil and Trash2 icon
     | buttons right after the add action, and the Actions menu keeps only
     | the rest. They are disabled until the selection fits.
     */
    describe('edit and delete actions', () => {
        function renderGrid(items: GridToolbarItem[]) {
            return render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    selectable
                    toolbarStartItems={items}
                    primaryAction={{ label: 'Invite member', run: vi.fn() }}
                />,
            );
        }

        it('orders the toolbar Plus, Pencil, Trash2, Actions, then the selection count', async () => {
            const { container } = renderGrid([
                {
                    kind: ToolbarItemKind.Menu,
                    label: 'Actions',
                    items: [
                        { label: 'Remove', intent: 'delete', run: vi.fn() },
                        { label: 'Resend', run: vi.fn() },
                        { label: 'Change role', intent: 'edit', run: vi.fn() },
                    ],
                },
            ]);
            await screen.findByText('Ada');

            const firstRow = screen.getByText('Ada').closest('tr')!;
            await userEvent.click(within(firstRow).getByRole('checkbox'));

            const start = container.querySelector<HTMLElement>(
                '[data-slot="toolbar-start"]',
            )!;
            const buttons = within(start).getAllByRole('button');

            expect(
                buttons.map(
                    (button) =>
                        button.getAttribute('aria-label') ?? button.textContent,
                ),
            ).toEqual(['Invite member', 'Change role', 'Remove', 'Actions']);
            expect(
                buttons[1].querySelector('svg.lucide-pencil'),
            ).not.toBeNull();
            expect(
                buttons[2].querySelector(
                    'svg.lucide-trash-2, svg.lucide-trash2',
                ),
            ).not.toBeNull();
            expect(start.lastElementChild).toHaveTextContent(/1 selected/i);

            await userEvent.click(buttons[3]);
            const menu = screen.getByRole('menu');
            expect(
                within(menu)
                    .getAllByRole('menuitem')
                    .map((item) => item.textContent),
            ).toEqual(['Resend']);
        });

        it('disables them with nothing selected and runs them with the selected rows', async () => {
            const edit = vi.fn();
            const remove = vi.fn();
            renderGrid([
                {
                    kind: ToolbarItemKind.Menu,
                    label: 'Actions',
                    items: [
                        {
                            label: 'Change role',
                            intent: 'edit',
                            run: edit,
                            enabled: (rows) => rows.length === 1,
                        },
                        { label: 'Remove', intent: 'delete', run: remove },
                    ],
                },
            ]);
            await screen.findByText('Ada');

            const changeRole = screen.getByRole('button', {
                name: 'Change role',
            });
            const removeButton = screen.getByRole('button', { name: 'Remove' });
            expect(changeRole).toBeDisabled();
            expect(removeButton).toBeDisabled();

            const adaRow = screen.getByText('Ada').closest('tr')!;
            await userEvent.click(within(adaRow).getByRole('checkbox'));
            expect(changeRole).toBeEnabled();
            expect(removeButton).toBeEnabled();

            const boRow = screen.getByText('Bo').closest('tr')!;
            await userEvent.click(within(boRow).getByRole('checkbox'));
            expect(changeRole).toBeDisabled();
            expect(removeButton).toBeEnabled();

            await userEvent.click(removeButton);
            expect(remove).toHaveBeenCalledWith([
                expect.objectContaining({ column_name: 'Ada' }),
                expect.objectContaining({ column_name: 'Bo' }),
            ]);
            expect(edit).not.toHaveBeenCalled();
        });

        it('gives the delete button the destructive colour and a tooltip', async () => {
            renderGrid([
                {
                    kind: ToolbarItemKind.Menu,
                    label: 'Actions',
                    items: [
                        { label: 'Revoke', intent: 'delete', run: vi.fn() },
                    ],
                },
            ]);
            await screen.findByText('Ada');

            const revoke = screen.getByRole('button', { name: 'Revoke' });
            expect(revoke).toHaveClass(
                'text-destructive',
                'hover:bg-destructive/10',
            );
            expect(revoke).toHaveTextContent(/^$/);

            const adaRow = screen.getByText('Ada').closest('tr')!;
            await userEvent.click(within(adaRow).getByRole('checkbox'));
            await userEvent.hover(revoke);
            expect(await screen.findByRole('tooltip')).toHaveTextContent(
                'Revoke',
            );
        });

        it('renders no Actions menu when every action is an edit or delete', async () => {
            renderGrid([
                {
                    kind: ToolbarItemKind.Menu,
                    label: 'Actions',
                    items: [
                        { label: 'Revoke', intent: 'delete', run: vi.fn() },
                    ],
                },
            ]);
            await screen.findByText('Ada');

            expect(
                screen.queryByRole('button', { name: /actions/i }),
            ).not.toBeInTheDocument();
        });

        it('offers no Pencil when the page configures no edit, and none for an action that is not visible', async () => {
            const { container } = renderGrid([
                {
                    kind: ToolbarItemKind.Menu,
                    label: 'Actions',
                    items: [
                        { label: 'Resend', run: vi.fn() },
                        {
                            label: 'Remove',
                            intent: 'delete',
                            visible: false,
                            run: vi.fn(),
                        },
                    ],
                },
            ]);
            await screen.findByText('Ada');

            expect(container.querySelector('svg.lucide-pencil')).toBeNull();
            expect(
                screen.queryByRole('button', { name: 'Remove' }),
            ).not.toBeInTheDocument();

            await userEvent.click(
                screen.getByRole('button', { name: /actions/i }),
            );
            expect(
                screen.queryByRole('menuitem', { name: 'Remove' }),
            ).not.toBeInTheDocument();
        });
    });

    it('fills its parent and scrolls rows inside a sticky-header container', async () => {
        const { container } = render(
            <ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />,
        );
        await screen.findByText('Ada');

        const root = container.firstElementChild!;
        expect(root.className).toContain('flex-1');
        expect(root.className).toContain('min-h-0');

        const scroller = container.querySelector(
            '[data-slot="table-container"]',
        )!.parentElement!;
        expect(scroller.className).toContain('overflow-auto');

        const thead = container.querySelector('thead')!;
        expect(thead.className).toContain('sticky');
    });

    it('exposes the current selection to toolbarStart components via useGridSelection', async () => {
        function SelectionProbe() {
            const { selectedRows } = useGridSelection();

            return <span>probe: {selectedRows.length} selected rows</span>;
        }

        render(
            <ManagedDataGrid
                selectable
                dataUrl="/grids/users/data"
                schema={schema}
                toolbarStart={<SelectionProbe />}
            />,
        );
        await screen.findByText('Ada');
        expect(screen.getByText('probe: 0 selected rows')).toBeInTheDocument();

        const firstRow = screen.getByText('Ada').closest('tr')!;
        await userEvent.click(within(firstRow).getByRole('checkbox'));
        expect(screen.getByText('probe: 1 selected rows')).toBeInTheDocument();
    });

    it('throws a descriptive error when useGridSelection is used outside the grid', () => {
        function Orphan() {
            useGridSelection();

            return null;
        }

        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(() => render(<Orphan />)).toThrow(
            /useGridSelection must be used within a ManagedDataGrid/,
        );
        spy.mockRestore();
    });

    it('keeps a number-column filter active after apply (TanStack autoRemove guard)', async () => {
        // Regression: TanStack's inferred inNumberRange.autoRemove treats our
        // ColumnFilterSet object as empty (no [0]/[1]) and would strip it from
        // state on setFilterValue — leaving the data filtered but the icon/editor
        // blank. schemaToColumnDefs sets a plain filterFn to prevent that.
        const numberFilterable: GridSchema = {
            ...schema,
            columns: schema.columns.map((c) =>
                c.field === 'column_id' ? { ...c, is_filterable: true } : c,
            ),
        };
        render(
            <ManagedDataGrid
                dataUrl="/grids/users/data"
                schema={numberFilterable}
            />,
        );
        await screen.findByText('Ada');

        await userEvent.click(
            screen.getByRole('button', { name: /filter id/i }),
        );
        await userEvent.type(await screen.findByPlaceholderText(/value/i), '1');
        await userEvent.click(screen.getByRole('button', { name: /apply/i }));

        expect(
            screen.getByRole('button', { name: /filter id/i }).className,
        ).toContain('text-blue-500');
    });

    describe('onRowClick', () => {
        it('calls back with the clicked row', async () => {
            const onRowClick = vi.fn();

            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    onRowClick={onRowClick}
                />,
            );
            await screen.findByText('Ada');

            await userEvent.click(screen.getByText('Ada'));

            expect(onRowClick).toHaveBeenCalledTimes(1);
            expect(onRowClick).toHaveBeenCalledWith(
                expect.objectContaining({ column_name: 'Ada' }),
            );
        });

        /*
         * Selection and detail are separate gestures. If ticking the checkbox
         * also opened the drawer, bulk-selecting rows would be unusable.
         */
        it('does not fire when the selection checkbox is clicked', async () => {
            const onRowClick = vi.fn();

            render(
                <ManagedDataGrid
                    selectable
                    dataUrl="/grids/users/data"
                    schema={schema}
                    onRowClick={onRowClick}
                />,
            );
            await screen.findByText('Ada');

            const firstRow = screen.getByText('Ada').closest('tr')!;
            await userEvent.click(within(firstRow).getByRole('checkbox'));

            expect(onRowClick).not.toHaveBeenCalled();
            expect(screen.getByText(/1 selected/i)).toBeInTheDocument();
        });

        it('opens the row from the keyboard', async () => {
            const onRowClick = vi.fn();

            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    onRowClick={onRowClick}
                />,
            );
            await screen.findByText('Ada');

            const firstRow = screen.getByText('Ada').closest('tr')!;
            firstRow.focus();
            await userEvent.keyboard('{Enter}');

            expect(onRowClick).toHaveBeenCalledWith(
                expect.objectContaining({ column_name: 'Ada' }),
            );
        });

        /*
         * Without the prop the row must stay an inert <tr> — no tab stop, no
         * button role — so every other grid in the app is unchanged.
         */
        it('leaves rows non-interactive when omitted', async () => {
            render(
                <ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />,
            );
            await screen.findByText('Ada');

            const firstRow = screen.getByText('Ada').closest('tr')!;

            expect(firstRow).not.toHaveAttribute('tabindex');
            expect(firstRow).not.toHaveAttribute('role', 'button');
        });
    });

    it('opens the floating-filter sidebar via the Filters toggle', async () => {
        render(<ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />);
        await screen.findByText('Ada');

        expect(screen.queryByText(/any date/i)).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
        expect(screen.getByText(/any date/i)).toBeInTheDocument();
    });

    /*
     | The toolbar toggle and the panel's own close button flip the same
     | state, and the toggle carries the count of set filters, so a closed
     | panel still shows that the rows are filtered.
     */
    describe('floating filters wiring', () => {
        async function openAndSetToday() {
            render(
                <ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />,
            );
            await screen.findByText('Ada');
            await userEvent.click(
                screen.getByRole('button', { name: 'Filters' }),
            );
            await userEvent.click(
                screen.getByRole('button', { name: /any date/i }),
            );
            await userEvent.click(
                await screen.findByRole('button', { name: 'Today' }),
            );
        }

        it('counts the set filters on the toolbar toggle', async () => {
            await openAndSetToday();

            const toggle = screen.getByRole('button', {
                name: 'Filters, 1 active',
            });
            expect(toggle).toHaveTextContent('1');
        });

        it('hides the panel from its close button, and reopens it from the toggle', async () => {
            await openAndSetToday();

            await userEvent.click(
                screen.getByRole('button', { name: 'Close filters' }),
            );
            expect(
                screen.queryByRole('complementary', { name: 'Filters' }),
            ).not.toBeInTheDocument();
            // The value survives the panel closing.
            await userEvent.click(
                screen.getByRole('button', { name: 'Filters, 1 active' }),
            );
            expect(
                screen.getByRole('complementary', { name: 'Filters' }),
            ).toBeInTheDocument();
        });

        it('clears every filter with Clear all', async () => {
            await openAndSetToday();

            await userEvent.click(
                screen.getByRole('button', { name: 'Clear all' }),
            );

            expect(
                screen.getByRole('button', { name: 'Filters' }),
            ).toBeInTheDocument();
            expect(screen.getByText(/any date/i)).toBeInTheDocument();
        });
    });

    describe('schemaUrl fetching', () => {
        it('still renders from a pushed schema without fetching, ignoring schemaUrl', async () => {
            // Every real caller passes both `schema` and `schemaUrl` today (schemaUrl
            // was threaded through unused, per the stale NOTE). Rendering with both
            // set proves the schema-present branch wins outright rather than merely
            // being untested because schemaUrl was omitted.
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    schemaUrl="/grids/users/schema"
                />,
            );

            await waitFor(() =>
                expect(screen.getByRole('table')).toBeInTheDocument(),
            );
            // Asserting against the module-scoped `post` spy (not a shadowed local) is
            // the point of this test: it actually observes what the component called.
            expect(post).not.toHaveBeenCalledWith('/grids/users/schema');
        });

        it('fetches the schema when only a url is given, and renders a column only the fetched schema has', async () => {
            const fetchedSchema: GridSchema = {
                ...schema,
                columns: [
                    ...schema.columns,
                    {
                        field: 'column_phone',
                        header: 'Phone',
                        type: 'text',
                        pin: 'none',
                        is_row_key: false,
                        is_sortable: false,
                        is_filterable: false,
                        is_hidden: false,
                        meta: {},
                    },
                ],
            };
            // The mocked useHttp is shared across every consumer, so setting `response`
            // here is what the schema fetch resolves to.
            state.response = fetchedSchema as unknown as GridDataResponse;

            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schemaUrl="/grids/users/schema"
                />,
            );

            // "Phone" isn't in the base fixture, so this only passes if the fetched
            // schema (not some fallback) drove column rendering.
            expect(
                await screen.findByRole('columnheader', { name: /phone/i }),
            ).toBeInTheDocument();
            expect(post).toHaveBeenCalledWith('/grids/users/schema');
        });
    });

    describe('variant', () => {
        it('marks the toolbar as page-scale by default', async () => {
            render(
                <ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />,
            );

            await waitFor(() =>
                expect(screen.getByRole('table')).toBeInTheDocument(),
            );
            expect(screen.getByTestId('grid-toolbar-page')).toBeInTheDocument();
        });

        /*
         | A full grid page keeps its toolbar (columns menu, floating filters
         | toggle), and a page that opts into selection keeps its selection
         | column: only a dashboard widget drops them all.
         */
        it('keeps the toolbar and the selection column on a selectable page', async () => {
            const { container } = render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    selectable
                />,
            );
            await screen.findByText('Ada');

            expect(
                container.querySelector('[data-slot="toolbar-end"]'),
            ).toBeInTheDocument();
            expect(
                screen.getByRole('button', { name: 'Columns' }),
            ).toBeInTheDocument();
            expect(
                screen.getByRole('button', { name: 'Filters' }),
            ).toBeInTheDocument();
            expect(
                screen.getByRole('checkbox', { name: 'Select page' }),
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('checkbox', { name: 'Select row' }),
            ).toHaveLength(2);
        });

        /*
         | A page with no actions on selected rows shows no checkboxes. It
         | keeps its toolbar, and its add action still works with nothing
         | selected, but rows cannot be selected and no count appears.
         */
        it('has no selection column on a page that does not opt into selection', async () => {
            const run = vi.fn();
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    primaryAction={{ label: 'Invite member', run }}
                />,
            );
            await screen.findByText('Ada');

            expect(screen.getByTestId('grid-toolbar-page')).toBeInTheDocument();
            expect(
                screen.getByRole('button', { name: 'Columns' }),
            ).toBeInTheDocument();
            expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
            expect(screen.getAllByRole('columnheader')).toHaveLength(
                schema.columns.length,
            );

            const firstRow = screen.getByText('Ada').closest('tr')!;
            await userEvent.click(firstRow);
            expect(firstRow).not.toHaveAttribute('data-state', 'selected');
            expect(screen.queryByText(/selected/i)).not.toBeInTheDocument();

            await userEvent.click(
                screen.getByRole('button', { name: 'Invite member' }),
            );
            expect(run).toHaveBeenCalledTimes(1);
        });

        /*
         | The embedded variant never selects rows, even if asked to.
         */
        it('ignores selectable in the embedded variant', async () => {
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant="embedded"
                    selectable
                />,
            );
            await screen.findByText('Ada');

            expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
        });

        /*
         | A dashboard widget's grid has no toolbar row at all: its columns,
         | sorts and date filters all come from the widget's settings, so
         | nothing here would act on the grid.
         */
        it('renders no toolbar in the embedded variant', async () => {
            const { container } = render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant="embedded"
                    toolbarStart={<span>start slot</span>}
                    primaryAction={{ label: 'Add thing', run: vi.fn() }}
                />,
            );
            await screen.findByText('Ada');

            expect(
                screen.queryByTestId('grid-toolbar-page'),
            ).not.toBeInTheDocument();
            expect(
                container.querySelector('[data-slot="toolbar-start"]'),
            ).not.toBeInTheDocument();
            expect(
                container.querySelector('[data-slot="toolbar-end"]'),
            ).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Columns' }),
            ).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Filters' }),
            ).not.toBeInTheDocument();
            expect(screen.queryByText('start slot')).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Add thing' }),
            ).not.toBeInTheDocument();
        });

        /*
         | Inside a widget card the card is the box: the table drops its own
         | border and runs edge to edge, and the inset the card would have
         | given it moves onto the first and last columns and the pager.
         */
        it('runs edge to edge in the embedded variant, insetting its first and last columns', async () => {
            state.response = { ...state.page1Response, last_page: 2 };
            const { container } = render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant="embedded"
                />,
            );
            await screen.findByText('Ada');

            const scroller = container.querySelector(
                '[data-slot="table-container"]',
            )!.parentElement!;
            expect(scroller).not.toHaveClass('border', 'rounded-md');
            expect(scroller).toHaveClass('overflow-auto');

            // The header row is gray across the whole card, edge to edge,
            // and stays put while the rows scroll under it.
            const thead = container.querySelector('thead')!;
            expect(thead).toHaveClass('bg-muted', 'sticky', 'top-0');
            expect(thead).not.toHaveClass('bg-background');

            const cells = container.querySelectorAll(
                '[data-slot="table-head"], [data-slot="table-cell"]',
            );
            expect(cells.length).toBeGreaterThan(0);

            for (const cell of cells) {
                expect(cell).toHaveClass('first:pl-6', 'last:pr-6');
            }

            expect(
                screen.getByText(/page 1 of 2/i).closest('.justify-between'),
            ).toHaveClass('px-6');
        });

        /*
         | A page grid keeps its own rounded, bordered box, but shares the
         | widget's gray header row and first/last column inset. The box
         | clips, so the gray header fills it edge to edge without square
         | corners poking past the rounded border. The checkbox column is
         | the first column there, so it takes the inset and keeps its
         | tight right padding.
         */
        it('keeps its bordered box on a page, with the gray header and inset outer columns', async () => {
            state.response = { ...state.page1Response, last_page: 2 };
            const { container } = render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    selectable
                />,
            );
            await screen.findByText('Ada');

            const scroller = container.querySelector(
                '[data-slot="table-container"]',
            )!.parentElement!;
            expect(scroller).toHaveClass(
                'rounded-md',
                'border',
                'overflow-auto',
            );

            const thead = container.querySelector('thead')!;
            expect(thead).toHaveClass('bg-muted', 'sticky', 'top-0');
            expect(thead).not.toHaveClass('bg-background');

            const cells = container.querySelectorAll(
                '[data-slot="table-head"], [data-slot="table-cell"]',
            );
            expect(cells.length).toBeGreaterThan(0);

            for (const cell of cells) {
                expect(cell).toHaveClass('first:pl-6', 'last:pr-6');
            }

            const selectAll = screen
                .getByRole('checkbox', { name: 'Select page' })
                .closest('th')!;
            expect(selectAll).toBe(container.querySelector('thead th'));
            expect(selectAll).toHaveClass(
                'first:pl-6',
                '[&:has([role=checkbox])]:pr-0',
            );

            const pager = screen
                .getByText(/page 1 of 2/i)
                .closest('.justify-between')!;
            expect(pager).not.toHaveClass('px-6');
            expect(pager).not.toHaveClass('border-t');
        });

        /*
         | Every grid stripes its body rows with a tint lighter than the gray
         | header. Hover is stronger than the stripe, so a striped row still
         | changes under the pointer, and a selected row is solid muted, so
         | it stands out from both stripe colours. The header row is not
         | striped.
         */
        it.each([
            ['page', undefined],
            ['embedded', 'embedded' as const],
        ])('stripes its body rows on a %s grid', async (_name, variant) => {
            const { container } = render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant={variant}
                />,
            );
            await screen.findByText('Ada');

            const bodyRows = container.querySelectorAll('tbody tr');
            expect(bodyRows).toHaveLength(2);

            for (const row of bodyRows) {
                expect(row).toHaveClass(
                    'even:bg-muted/40',
                    'hover:bg-muted/70',
                    'data-[state=selected]:bg-muted',
                );
                expect(row).not.toHaveClass('hover:bg-muted/50');
            }

            const headerRows = container.querySelectorAll('thead tr');
            expect(headerRows).toHaveLength(1);
            expect(headerRows[0]).not.toHaveClass('even:bg-muted/40');
        });

        it('has no selection column and no selectable rows in the embedded variant', async () => {
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant="embedded"
                />,
            );
            await screen.findByText('Ada');

            expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
            expect(screen.getAllByRole('columnheader')).toHaveLength(
                schema.columns.length,
            );

            const firstRow = screen.getByText('Ada').closest('tr')!;
            await userEvent.click(firstRow);

            expect(firstRow).not.toHaveAttribute('data-state', 'selected');
            expect(screen.queryByText(/selected/i)).not.toBeInTheDocument();
        });
    });

    describe('baseFilterSets', () => {
        const savedDateRange = {
            filter_set_operator: 'and' as never,
            filters: [
                {
                    field: 'floating_filter_created_at',
                    value: '-7 days',
                    filter_operator: 'gte' as never,
                },
            ],
        };
        const savedNameFilter = {
            filter_set_operator: 'or' as never,
            filters: [
                {
                    field: 'column_email',
                    value: 'x.io',
                    filter_operator: 'contains' as never,
                },
            ],
        };

        function lastRequest() {
            const lastTransform = transform.mock.calls.at(-1)?.[0];
            expect(lastTransform).toBeDefined();

            return lastTransform();
        }

        it('sends the base filter sets with every data request', async () => {
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant="embedded"
                    baseFilterSets={[savedNameFilter, savedDateRange]}
                />,
            );
            await screen.findByText('Ada');

            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    filter_sets: [savedNameFilter, savedDateRange],
                }),
            );
        });

        it('adds the grid’s own column filters after the base sets', async () => {
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant="embedded"
                    baseFilterSets={[savedDateRange]}
                />,
            );
            await screen.findByText('Ada');

            await userEvent.click(
                screen.getByRole('button', { name: /filter name/i }),
            );
            await userEvent.type(
                await screen.findByPlaceholderText(/value/i),
                'acme',
            );
            await userEvent.click(
                screen.getByRole('button', { name: /apply/i }),
            );

            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    filter_sets: [
                        savedDateRange,
                        {
                            filter_set_operator: 'and',
                            filters: [
                                {
                                    field: 'column_name',
                                    value: 'acme',
                                    filter_operator: 'contains',
                                },
                            ],
                        },
                    ],
                }),
            );
        });

        /*
         | A saved layout can hand a mounted grid new filter sets; the next
         | request must carry the new range, once, and start again from page 1.
         */
        it('refetches from page 1 with the new base sets when they change', async () => {
            state.response = { ...state.page1Response, last_page: 2 };
            const { rerender } = render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant="embedded"
                    baseFilterSets={[savedDateRange]}
                />,
            );
            await screen.findByText('Ada');

            await userEvent.click(
                screen.getByRole('button', { name: 'Next page' }),
            );
            await waitFor(() =>
                expect(lastRequest()).toEqual(
                    expect.objectContaining({ page: 2 }),
                ),
            );

            const narrowed = {
                ...savedDateRange,
                filters: [{ ...savedDateRange.filters[0], value: '-30 days' }],
            };
            rerender(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={schema}
                    variant="embedded"
                    baseFilterSets={[narrowed]}
                />,
            );

            await waitFor(() =>
                expect(lastRequest()).toEqual(
                    expect.objectContaining({
                        page: 1,
                        filter_sets: [narrowed],
                    }),
                ),
            );
        });

        it('sends no extra sets when none are given', async () => {
            render(
                <ManagedDataGrid dataUrl="/grids/users/data" schema={schema} />,
            );
            await screen.findByText('Ada');

            expect(lastRequest()).toEqual(
                expect.objectContaining({ filter_sets: [] }),
            );
        });
    });

    /*
     | A page grid whose schema says it keeps views lists them first, through
     | the adapter's `request`, then mounts with the default view applied. The
     | data request still goes through the mocked useVisualizationData above.
     */
    describe('saved views', () => {
        const viewsSchema: GridSchema = { ...schema, views: true };
        const viewsUrl = '/grids/users/views';
        const viewRoutes: DatagridViewRoutes = Object.assign(
            () => ({ url: viewsUrl, method: 'get' as const }),
            {
                store: () => ({ url: viewsUrl, method: 'post' as const }),
                update: ({ view }: { view: number }) => ({
                    url: `${viewsUrl}/${view}`,
                    method: 'patch' as const,
                }),
                destroy: ({ view }: { view: number }) => ({
                    url: `${viewsUrl}/${view}`,
                    method: 'delete' as const,
                }),
                default: ({ view }: { view: number }) => ({
                    url: `${viewsUrl}/${view}/default`,
                    method: 'put' as const,
                }),
                clearDefault: ({ view }: { view: number }) => ({
                    url: `${viewsUrl}/${view}/default`,
                    method: 'delete' as const,
                }),
            },
        );

        function savedView(overrides: Partial<DatagridView>): DatagridView {
            return {
                id: 1,
                grid_key: 'grids.users',
                name: 'Pending only',
                filter_sets: null,
                sorts: null,
                visibility: null,
                page_size: null,
                is_default: false,
                updated_at: null,
                ...overrides,
            };
        }

        const nameIsPat = {
            filter_set_operator: 'and' as never,
            filters: [
                {
                    field: 'column_name',
                    value: 'pat',
                    filter_operator: 'contains' as never,
                },
            ],
        };

        const pendingOnly = savedView({
            id: 1,
            name: 'Pending only',
            filter_sets: [nameIsPat],
            page_size: 10,
            is_default: true,
        });
        const recent = savedView({ id: 2, name: 'Recent', sorts: [] });

        const timeline: string[] = [];
        let serverViews: DatagridView[];
        let failList: boolean;
        /** Holds the list GET until released; it rejects when aborted. */
        let listGate: Promise<void> | null;
        let refusePatch: boolean;
        let refusePost: boolean;
        let request: ReturnType<
            typeof vi.fn<
                (
                    route: Route,
                    body?: object,
                    options?: RequestOptions,
                ) => Promise<RequestOutcome<unknown>>
            >
        >;

        type ServedRequest = {
            method: string;
            url: string;
            data?: string;
            signal?: AbortSignal;
        };

        type ServedResponse = { status: number; body: unknown };

        function json(status: number, body: unknown): ServedResponse {
            return { status, body };
        }

        /** How the host adapter answers a response: 2xx ok, 422 invalid (first message per field), 423 locked, else failed. */
        function outcomeOf({ status, body }: ServedResponse): RequestOutcome<unknown> {
            if (status >= 200 && status < 300) {
                return { status: 'ok', data: body };
            }

            if (status === 422) {
                const errors = (body as { errors: Record<string, string[]> })
                    .errors;

                return {
                    status: 'invalid',
                    errors: Object.fromEntries(
                        Object.entries(errors).map(([field, messages]) => [
                            field,
                            messages[0],
                        ]),
                    ),
                };
            }

            return status === 423 ? { status: 'locked' } : { status: 'failed' };
        }

        function servedRequest(
            route: Route,
            body?: object,
            options?: RequestOptions,
        ): ServedRequest {
            return {
                method: route.method,
                url: route.url,
                data: body === undefined ? undefined : JSON.stringify(body),
                signal: options?.signal,
            };
        }

        /** A stand-in for the grid's six views routes. */
        async function serve(config: ServedRequest): Promise<ServedResponse> {
            const body = config.data
                ? (JSON.parse(config.data as string) as Partial<DatagridView>)
                : {};
            const match = /\/views(?:\/(\d+))?(\/default)?$/.exec(config.url);
            const id = Number(match?.[1]);
            const existing = serverViews.find((v) => v.id === id)!;

            if (config.method === 'get') {
                if (listGate) {
                    await Promise.race([
                        listGate,
                        new Promise((_, reject) =>
                            config.signal?.addEventListener('abort', () =>
                                reject(new Error('aborted')),
                            ),
                        ),
                    ]);
                }

                return failList
                    ? json(500, { message: 'Server Error' })
                    : json(200, { data: serverViews });
            }

            if (config.method === 'post' && refusePost) {
                return json(422, {
                    message: 'Too many values.',
                    errors: {
                        'filter_sets.0.filters.0.value': ['Too many values.'],
                    },
                });
            }

            if (config.method === 'post') {
                return json(201, {
                    data: savedView({ ...body, id: 99, is_default: false }),
                });
            }

            if (config.method === 'patch' && refusePatch) {
                return json(422, {
                    message: 'The filter value is too long.',
                    errors: {
                        'filter_sets.0.filters.0.value': [
                            'The filter value is too long.',
                        ],
                    },
                });
            }

            if (config.method === 'patch') {
                return json(200, { data: { ...existing, ...body } });
            }

            if (config.method === 'put') {
                return json(200, { data: { ...existing, is_default: true } });
            }

            return match?.[2]
                ? json(200, { data: { ...existing, is_default: false } })
                : json(204, null);
        }

        function viewCalls(method: string) {
            return request.mock.calls
                .map((call) => servedRequest(...call))
                .filter((config) => config.method === method);
        }

        function lastRequest() {
            return transform.mock.calls.at(-1)?.[0]();
        }

        function picker() {
            return screen.getByTestId('grid-view-picker');
        }

        async function openViews() {
            await waitFor(() =>
                expect(screen.queryByRole('menu')).not.toBeInTheDocument(),
            );
            await userEvent.click(picker());

            return screen.findByRole('menu');
        }

        async function pickMenuItem(name: string) {
            await openViews();
            await userEvent.click(screen.getByRole('menuitem', { name }));
        }

        async function renderPage(
            props: Partial<Parameters<typeof ManagedDataGrid>[0]> = {},
        ) {
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={viewsSchema}
                    views={viewRoutes}
                    {...props}
                />,
            );
            await screen.findByText('Ada');
        }

        beforeEach(() => {
            timeline.length = 0;
            serverViews = [pendingOnly, recent];
            failList = false;
            listGate = null;
            refusePatch = false;
            refusePost = false;
            post.mockImplementation(async (url: string) => {
                timeline.push(`post ${url}`);
            });
            request = vi.fn(
                async (
                    route: Route,
                    body?: object,
                    options?: RequestOptions,
                ): Promise<RequestOutcome<unknown>> => {
                    timeline.push(`${route.method} ${route.url}`);

                    try {
                        return outcomeOf(
                            await serve(servedRequest(route, body, options)),
                        );
                    } catch {
                        return { status: 'failed' };
                    }
                },
            );
            adapter.request = request as TestAdapter['request'];
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it('opens with the default view applied, fetching its data once, after the list', async () => {
            await renderPage();

            expect(timeline).toEqual([
                `get ${viewsUrl}`,
                'post /grids/users/data',
            ]);
            expect(request.mock.calls[0][2]).toEqual(
                expect.objectContaining({ confirmsLocally: true }),
            );
            expect(post).toHaveBeenCalledTimes(1);
            expect(transform).toHaveBeenCalledTimes(1);
            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    per_page: 10,
                    filter_sets: [nameIsPat],
                }),
            );
            expect(picker()).toHaveTextContent(/^View: Pending only$/);
        });

        it('shows the toolbar while the views list loads, fetching no data until it answers', async () => {
            let release!: () => void;
            listGate = new Promise((resolve) => {
                release = resolve;
            });

            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={viewsSchema}
                    views={viewRoutes}
                    primaryAction={{ label: 'Invite member', run: vi.fn() }}
                />,
            );

            expect(
                screen.getByRole('button', { name: 'Invite member' }),
            ).toBeInTheDocument();
            expect(
                screen.getByRole('button', { name: 'Columns' }),
            ).toBeInTheDocument();
            expect(screen.queryByText('Ada')).not.toBeInTheDocument();
            expect(post).not.toHaveBeenCalled();

            await act(async () => release());

            await screen.findByText('Ada');
            expect(post).toHaveBeenCalledTimes(1);
            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    per_page: 10,
                    filter_sets: [nameIsPat],
                }),
            );
            expect(picker()).toHaveTextContent(/^View: Pending only$/);
        });

        it('keeps a change made while the list loads instead of laying the default view over it', async () => {
            let release!: () => void;
            listGate = new Promise((resolve) => {
                release = resolve;
            });
            render(
                <ManagedDataGrid
                    dataUrl="/grids/users/data"
                    schema={viewsSchema}
                    views={viewRoutes}
                />,
            );

            await userEvent.click(screen.getByRole('button', { name: 'Name' }));
            await act(async () => release());

            await screen.findByText('Ada');
            expect(post).toHaveBeenCalledTimes(1);
            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    filter_sets: [],
                    sorts: [expect.objectContaining({ field: 'column_name' })],
                }),
            );
            expect(picker()).toHaveTextContent(
                /^View: Default•\(unsaved changes\)$/,
            );
        });

        it('gives up on a views list that hangs, loading the page’s own setup without a picker', async () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });

            try {
                listGate = new Promise(() => {});

                render(
                    <ManagedDataGrid
                        dataUrl="/grids/users/data"
                        schema={viewsSchema}
                        views={viewRoutes}
                    />,
                );

                await act(async () => {
                    vi.advanceTimersByTime(VIEWS_LIST_TIMEOUT_MS - 1);
                });
                expect(post).not.toHaveBeenCalled();

                await act(async () => {
                    vi.advanceTimersByTime(1);
                });

                await screen.findByText('Ada');
                expect(post).toHaveBeenCalledTimes(1);
                expect(lastRequest()).toEqual(
                    expect.objectContaining({ filter_sets: [], per_page: 50 }),
                );
                expect(
                    screen.queryByTestId('grid-view-picker'),
                ).not.toBeInTheDocument();
                expect(request.mock.calls[0][2]?.signal?.aborted).toBe(true);
            } finally {
                vi.useRealTimers();
            }
        });

        it('opens on the page’s own setup when no view is the default', async () => {
            serverViews = [{ ...pendingOnly, is_default: false }, recent];

            await renderPage({ initialState: { pageSize: 25 } });

            expect(picker()).toHaveTextContent(/^View: Default$/);
            expect(lastRequest()).toEqual(
                expect.objectContaining({ per_page: 25, filter_sets: [] }),
            );
        });

        it('keeps working on the page’s own setup, without a picker, when the list fails', async () => {
            failList = true;

            await renderPage();

            expect(
                screen.queryByTestId('grid-view-picker'),
            ).not.toBeInTheDocument();
            expect(post).toHaveBeenCalledTimes(1);
            expect(lastRequest()).toEqual(
                expect.objectContaining({ filter_sets: [] }),
            );
        });

        it('never lists views for an embedded grid, even when its schema has the flag', async () => {
            await renderPage({ variant: 'embedded', views: viewRoutes });

            expect(request).not.toHaveBeenCalled();
            expect(
                screen.queryByTestId('grid-view-picker'),
            ).not.toBeInTheDocument();
        });

        it('shows no picker and asks for no views when the schema has no flag', async () => {
            await renderPage({ schema, views: viewRoutes });

            expect(request).not.toHaveBeenCalled();
            expect(
                screen.queryByTestId('grid-view-picker'),
            ).not.toBeInTheDocument();
        });

        it('asks for no views when the page gives the grid no views routes', async () => {
            await renderPage({ views: undefined });

            expect(viewCalls('get')).toHaveLength(0);
            expect(
                screen.queryByTestId('grid-view-picker'),
            ).not.toBeInTheDocument();
        });

        it('opens a default view naming columns the grid no longer has, dropping only those parts', async () => {
            serverViews = [
                savedView({
                    name: 'Stale',
                    is_default: true,
                    filter_sets: [
                        nameIsPat,
                        {
                            filter_set_operator: 'and' as never,
                            filters: [
                                {
                                    field: 'column_gone',
                                    value: 'x',
                                    filter_operator: 'equals' as never,
                                },
                            ],
                        },
                    ],
                    sorts: [
                        { field: 'column_gone', sort_operator: 'asc' as never },
                    ],
                    visibility: [{ field: 'column_gone', is_hidden: true }],
                }),
            ];

            await renderPage();

            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    filter_sets: [nameIsPat],
                    sorts: [
                        {
                            field: 'column_created_at',
                            sort_operator: 'desc',
                        },
                    ],
                }),
            );
            expect(picker()).toHaveTextContent(/^View: Stale$/);
        });

        it('sends a rolling date range as days, not dates', async () => {
            serverViews = [
                savedView({
                    id: 5,
                    name: 'Last week',
                    is_default: true,
                    filter_sets: [
                        {
                            filter_set_operator: 'and' as never,
                            filters: [
                                {
                                    field: 'floating_filter_created_at',
                                    value: '-7 days',
                                    filter_operator: 'gte' as never,
                                },
                            ],
                        },
                    ],
                }),
            ];
            await renderPage();

            expect(lastRequest().filter_sets).toEqual([
                {
                    filter_set_operator: 'and',
                    filters: [
                        {
                            field: 'floating_filter_created_at',
                            value: '-7 days',
                            filter_operator: 'gte',
                        },
                    ],
                },
            ]);
            expect(picker()).not.toHaveTextContent('•');
        });

        describe('marks the grid dirty once it drifts from its view', () => {
            it('after a sort', async () => {
                await renderPage();
                await userEvent.click(
                    screen.getByRole('button', { name: 'Name' }),
                );

                expect(picker()).toHaveTextContent('•');
            });

            it('after a column is hidden', async () => {
                await renderPage();
                await userEvent.click(
                    screen.getByRole('button', { name: 'Columns' }),
                );
                await userEvent.click(
                    await screen.findByRole('menuitemcheckbox', {
                        name: /email/i,
                    }),
                );

                expect(picker()).toHaveTextContent('•');
            });

            it('after a filter', async () => {
                await renderPage();
                await userEvent.click(
                    screen.getByRole('button', { name: /filter email/i }),
                );
                await userEvent.type(
                    await screen.findByPlaceholderText(/value/i),
                    'x.io',
                );
                await userEvent.click(
                    screen.getByRole('button', { name: /apply/i }),
                );

                expect(picker()).toHaveTextContent('•');
            });

            it('after the page size changes', async () => {
                await renderPage();
                expect(picker()).not.toHaveTextContent('•');

                await userEvent.click(
                    screen.getByRole('combobox', { name: 'Rows per page' }),
                );
                await userEvent.click(
                    await screen.findByRole('option', { name: '25 per page' }),
                );

                expect(picker()).toHaveTextContent('•');
                expect(lastRequest()).toEqual(
                    expect.objectContaining({ per_page: 25, page: 1 }),
                );
            });
        });

        it('saves the dirty view in place, sending every state field', async () => {
            await renderPage();
            await userEvent.click(screen.getByRole('button', { name: 'Name' }));

            await pickMenuItem('Save');

            await waitFor(() => expect(viewCalls('patch')).toHaveLength(1));
            const [patch] = viewCalls('patch');
            expect(patch.url).toBe(`${viewsUrl}/1`);
            expect(JSON.parse(patch.data as string)).toEqual({
                filter_sets: [nameIsPat],
                sorts: [{ field: 'column_name', sort_operator: 'asc' }],
                visibility: [],
                page_size: 10,
            });
            await waitFor(() => expect(picker()).not.toHaveTextContent('•'));
        });

        it('tells the person when the server refuses a Save', async () => {
            const error = adapter.notifyFailure;
            refusePatch = true;
            await renderPage();
            await userEvent.click(screen.getByRole('button', { name: 'Name' }));

            await pickMenuItem('Save');

            await waitFor(() =>
                expect(error).toHaveBeenCalledWith(
                    "Couldn't save the view.",
                    'The filter value is too long.',
                ),
            );
            expect(picker()).toHaveTextContent('•');
        });

        it('notifies a Save as refusal that is not about the name, leaving Name clear', async () => {
            const error = adapter.notifyFailure;
            refusePost = true;
            await renderPage();

            await pickMenuItem('Save as new view…');
            await userEvent.type(await screen.findByLabelText('Name'), 'Mine');
            await userEvent.click(screen.getByRole('button', { name: 'Save' }));

            await waitFor(() =>
                expect(error).toHaveBeenCalledWith(
                    "Couldn't save the view.",
                    'Too many values.',
                ),
            );
            expect(screen.getByRole('dialog')).toBeInTheDocument();
            expect(screen.queryByText('Too many values.')).toBeNull();
        });

        it('fetches once, from page 1, when the page size changes on a later page', async () => {
            state.response = { ...state.page1Response, last_page: 3 };
            await renderPage();
            await userEvent.click(
                screen.getByRole('button', { name: 'Next page' }),
            );
            await waitFor(() => expect(lastRequest().page).toBe(2));
            const before = post.mock.calls.length;

            await userEvent.click(
                screen.getByRole('combobox', { name: 'Rows per page' }),
            );
            await userEvent.click(
                await screen.findByRole('option', { name: '25 per page' }),
            );

            await waitFor(() =>
                expect(lastRequest()).toEqual(
                    expect.objectContaining({ page: 1, per_page: 25 }),
                ),
            );
            expect(post.mock.calls.length - before).toBe(1);
        });

        it('asks for page 1, once, when the sort changes on a later page', async () => {
            state.response = { ...state.page1Response, last_page: 3 };
            await renderPage();
            await userEvent.click(
                screen.getByRole('button', { name: 'Next page' }),
            );
            await waitFor(() => expect(lastRequest().page).toBe(2));
            const before = transform.mock.calls.length;

            await userEvent.click(screen.getByRole('button', { name: 'Name' }));

            await waitFor(() =>
                expect(lastRequest()).toEqual(
                    expect.objectContaining({
                        page: 1,
                        sorts: [{ field: 'column_name', sort_operator: 'asc' }],
                    }),
                ),
            );
            expect(
                transform.mock.calls.slice(before).map(([body]) => body().page),
            ).toEqual([1]);
        });

        it('saves the grid as a new view and applies it', async () => {
            serverViews = [recent];
            await renderPage();

            await pickMenuItem('Save as new view…');
            await userEvent.type(await screen.findByLabelText('Name'), 'Mine');
            await userEvent.click(screen.getByRole('button', { name: 'Save' }));

            await waitFor(() =>
                expect(picker()).toHaveTextContent(/^View: Mine$/),
            );
            const [store] = viewCalls('post');
            expect(store.url).toBe(viewsUrl);
            expect(JSON.parse(store.data as string)).toEqual({
                name: 'Mine',
                filter_sets: [],
                sorts: [{ field: 'column_created_at', sort_operator: 'desc' }],
                visibility: [],
                page_size: 50,
            });
        });

        it('resets the grid to its view', async () => {
            await renderPage();
            await userEvent.click(screen.getByRole('button', { name: 'Name' }));
            expect(lastRequest().sorts).toEqual([
                { field: 'column_name', sort_operator: 'asc' },
            ]);

            await pickMenuItem('Reset');

            expect(picker()).not.toHaveTextContent('•');
            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    filter_sets: [nameIsPat],
                    sorts: [
                        {
                            field: 'column_created_at',
                            sort_operator: 'desc',
                        },
                    ],
                }),
            );
        });

        it('asks before switching away from unsaved changes, keeping them on Cancel', async () => {
            await renderPage();
            await userEvent.click(screen.getByRole('button', { name: 'Name' }));
            const dirtyRequest = lastRequest();
            const posts = post.mock.calls.length;

            await openViews();
            await userEvent.click(
                screen.getByRole('menuitemradio', { name: 'Default' }),
            );
            expect(
                await screen.findByText('Discard unsaved changes?'),
            ).toBeInTheDocument();
            await userEvent.click(
                screen.getByRole('button', { name: 'Cancel' }),
            );

            await waitFor(() =>
                expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
            );
            expect(picker()).toHaveTextContent(
                /^View: Pending only•\(unsaved changes\)$/,
            );
            expect(lastRequest()).toEqual(dirtyRequest);
            expect(post.mock.calls.length).toBe(posts);
        });

        it('switches and applies the picked view once the changes are discarded', async () => {
            await renderPage();
            await userEvent.click(screen.getByRole('button', { name: 'Name' }));

            await openViews();
            await userEvent.click(
                screen.getByRole('menuitemradio', { name: 'Default' }),
            );
            await userEvent.click(
                await screen.findByRole('button', { name: 'Discard' }),
            );

            await waitFor(() =>
                expect(picker()).toHaveTextContent(/^View: Default$/),
            );
            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    per_page: 50,
                    filter_sets: [],
                    sorts: [
                        {
                            field: 'column_created_at',
                            sort_operator: 'desc',
                        },
                    ],
                }),
            );
        });

        it('applies a view picked from the list, and Default again', async () => {
            await renderPage();

            await openViews();
            await userEvent.click(
                screen.getByRole('menuitemradio', { name: 'Recent' }),
            );
            expect(picker()).toHaveTextContent(/^View: Recent$/);
            expect(lastRequest()).toEqual(
                expect.objectContaining({ sorts: [], filter_sets: [] }),
            );

            await openViews();
            await userEvent.click(
                screen.getByRole('menuitemradio', { name: 'Default' }),
            );
            expect(picker()).toHaveTextContent(/^View: Default$/);
            expect(lastRequest()).toEqual(
                expect.objectContaining({
                    per_page: 50,
                    sorts: [
                        {
                            field: 'column_created_at',
                            sort_operator: 'desc',
                        },
                    ],
                }),
            );
        });

        it('renames the view, sending only its name', async () => {
            await renderPage();

            await pickMenuItem('Rename…');
            const input = await screen.findByLabelText('Name');
            await userEvent.clear(input);
            await userEvent.type(input, 'Pat only');
            await userEvent.click(
                screen.getByRole('button', { name: 'Rename' }),
            );

            await waitFor(() =>
                expect(picker()).toHaveTextContent(/^View: Pat only$/),
            );
            expect(JSON.parse(viewCalls('patch')[0].data as string)).toEqual({
                name: 'Pat only',
            });
        });

        it('deletes the view once confirmed and falls back to Default', async () => {
            await renderPage();

            await pickMenuItem('Delete');
            await userEvent.click(
                await screen.findByRole('button', { name: 'Delete' }),
            );

            await waitFor(() =>
                expect(picker()).toHaveTextContent(/^View: Default$/),
            );
            expect(viewCalls('delete').map((config) => config.url)).toEqual([
                `${viewsUrl}/1`,
            ]);
            expect(lastRequest()).toEqual(
                expect.objectContaining({ filter_sets: [], per_page: 50 }),
            );

            await openViews();
            expect(
                screen
                    .getAllByRole('menuitemradio')
                    .map((item) => item.textContent),
            ).toEqual(['Default', 'Recent']);
        });

        it('moves the star when another view becomes the default, leaving one', async () => {
            await renderPage();
            await openViews();
            await userEvent.click(
                screen.getByRole('menuitemradio', { name: 'Recent' }),
            );

            await pickMenuItem('Make default');

            await waitFor(() => expect(viewCalls('put')).toHaveLength(1));
            expect(viewCalls('put')[0].url).toBe(`${viewsUrl}/2/default`);

            await openViews();
            await waitFor(() =>
                expect(
                    screen
                        .getAllByRole('menuitemradio')
                        .map((item) => item.textContent),
                ).toEqual(['Default', 'Recent★(default)', 'Pending only']),
            );
        });

        it('clears the default of the view that is it', async () => {
            await renderPage();

            await pickMenuItem('Clear default');

            await waitFor(() =>
                expect(viewCalls('delete').map((config) => config.url)).toEqual(
                    [`${viewsUrl}/1/default`],
                ),
            );
            await openViews();
            await waitFor(() =>
                expect(screen.queryByText('★')).not.toBeInTheDocument(),
            );
        });
    });
});
