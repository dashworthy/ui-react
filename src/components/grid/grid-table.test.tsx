import { render, screen, within } from '@testing-library/react';
import type { RowSelectionState, SortingState, Updater, VisibilityState } from '@tanstack/react-table';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FilterOperator, FilterSetOperator } from '../../headless';
import type { FilterSetPayload } from '../../headless';
import type { GridRow, GridSchema } from '../../lib/grid/types';
import { UiAdapterProvider } from '../../adapter';
import type { UiAdapter } from '../../adapter';
import { testAdapter } from '../../test-support';
import { TooltipProvider } from '../tooltip';
import { GridTable } from './grid-table';
import type { GridTableProps } from './grid-table';

const column = (
    field: string,
    header: string,
    overrides: Partial<GridSchema['columns'][number]> = {},
): GridSchema['columns'][number] => ({
    field,
    header,
    type: 'text',
    pin: 'none',
    is_row_key: false,
    is_sortable: true,
    is_filterable: true,
    is_hidden: false,
    meta: {},
    ...overrides,
});

/** Logins comes third in the schema but is pinned right, so it draws last but for the ⋯ column. */
const schema: GridSchema = {
    visualization_key: 'grids.users',
    columns: [
        column('column_id', 'Id', { type: 'number', pin: 'left', is_row_key: true, is_filterable: false }),
        column('column_name', 'Name'),
        column('column_logins', 'Logins', { type: 'number', pin: 'right', is_filterable: false }),
        column('column_email', 'Email'),
        column('column_role', 'Role', { is_sortable: false }),
    ],
    floating_filters: [],
    default_sorts: [],
};

const ada = { column_id: 1, column_name: 'Ada', column_logins: 3, column_email: 'ada@example.com', column_role: 'admin' };
const bo = { column_id: 2, column_name: 'Bo', column_logins: 7, column_email: 'bo@example.com', column_role: 'member' };
const rows: GridRow[] = [ada, bo];

/** Renders `ui` under `adapter` and a TooltipProvider, as the host app supplies them, and keeps them on a rerender. */
function renderWithAdapter(ui: ReactNode, adapter: UiAdapter = testAdapter()) {
    return render(ui, {
        wrapper: ({ children }) => (
            <UiAdapterProvider adapter={adapter}>
                <TooltipProvider>{children}</TooltipProvider>
            </UiAdapterProvider>
        ),
    });
}

/** The props of a ready table over Ada and Bo, sorted by nothing and filtered by nothing; each callback a mock. */
function propsOf(overrides: Partial<GridTableProps> = {}): GridTableProps {
    return {
        schema,
        rows,
        sorting: [],
        onSortingChange: vi.fn(),
        filterSets: [],
        onFilterSetsChange: vi.fn(),
        columnVisibility: {},
        status: 'ready',
        onRetry: vi.fn(),
        ...overrides,
    };
}

/** The value an update gives when applied to `current`, as a state setter would. */
function applied<T>(update: Updater<T>, current: T): T {
    return typeof update === 'function' ? (update as (old: T) => T)(current) : update;
}

/** The arrow a column's sort button shows: up, down, or the both-ways arrow of an unsorted column. */
function arrowOf(header: string): 'asc' | 'desc' | 'none' {
    const button = screen.getByRole('button', { name: header });

    if (button.querySelector('svg.lucide-arrow-up')) {
        return 'asc';
    }

    if (button.querySelector('svg.lucide-arrow-down')) {
        return 'desc';
    }

    expect(button.querySelector('svg.lucide-arrow-up-down')).not.toBeNull();

    return 'none';
}

/** The text of each header cell, left to right. */
const headerTexts = () => screen.getAllByRole('columnheader').map((cell) => cell.textContent);

/** The body row that shows `text`. */
const rowOf = (text: string) => screen.getByText(text).closest('tr')!;

/** A host that keeps the filter sets in its own state, as Mill's grid strip does, reporting each new list. */
function FilterHost({
    initial,
    onSets,
    ...props
}: Partial<GridTableProps> & { initial: FilterSetPayload[]; onSets: (sets: FilterSetPayload[]) => void }) {
    const [filterSets, setFilterSets] = useState(initial);

    return (
        <GridTable
            {...propsOf(props)}
            filterSets={filterSets}
            onFilterSetsChange={(update) => {
                const next = applied(update, filterSets);

                onSets(next);
                setFilterSets(next);
            }}
        />
    );
}

const searchSet = (text: string, fields: string[]): FilterSetPayload => ({
    filter_set_operator: FilterSetOperator.Or,
    filters: fields.map((field) => ({ field, value: text, filter_operator: FilterOperator.Contains })),
});

const containsSet = (field: string, text: string): FilterSetPayload => ({
    filter_set_operator: FilterSetOperator.And,
    filters: [{ field, value: text, filter_operator: FilterOperator.Contains }],
});

/** A set over two fields, which no column popover owns: only an Advanced builder edits it. */
const mixedSet: FilterSetPayload = {
    filter_set_operator: FilterSetOperator.And,
    filters: [
        { field: 'column_name', value: 'b', filter_operator: FilterOperator.Contains },
        { field: 'column_role', value: 'member', filter_operator: FilterOperator.Contains },
    ],
};

describe('GridTable', () => {
    it('draws the schema’s columns under a sticky, muted header, with a cell for each row', () => {
        renderWithAdapter(<GridTable {...propsOf()} />);

        const thead = screen.getAllByRole('rowgroup')[0];

        expect(thead.tagName).toBe('THEAD');
        expect(thead).toHaveClass('sticky', 'top-0', 'z-10', 'bg-muted');
        expect(within(rowOf('Ada')).getByText('ada@example.com')).toBeInTheDocument();
        expect(within(rowOf('Bo')).getByText('member')).toBeInTheDocument();
    });

    it('shows date and time cells in the adapter’s time zone', () => {
        const seen: GridSchema = {
            ...schema,
            columns: [schema.columns[0], column('column_seen_at', 'Last seen', { type: 'datetime' })],
        };

        renderWithAdapter(
            <GridTable {...propsOf({ schema: seen, rows: [{ column_id: 1, column_seen_at: '2026-07-01 13:30:00' }] })} />,
            testAdapter({ timezone: 'Europe/London' }),
        );

        // Stored in UTC; London is an hour ahead in July.
        expect(screen.getByText('Jul 1, 2026, 2:30 PM')).toBeInTheDocument();
    });

    describe('sorting', () => {
        it('asks for the next sorting when a header is clicked, and leaves the arrow to the sorting it is given', async () => {
            const onSortingChange = vi.fn();

            renderWithAdapter(<GridTable {...propsOf({ onSortingChange })} />);
            await userEvent.click(screen.getByRole('button', { name: 'Name' }));

            expect(onSortingChange).toHaveBeenCalledTimes(1);
            expect(applied(onSortingChange.mock.calls[0][0], [])).toEqual([{ id: 'column_name', desc: false }]);
            // Controlled: nothing moves until the host hands the new sorting back.
            expect(arrowOf('Name')).toBe('none');
        });

        it('turns an ascending sort descending on the next click', async () => {
            const onSortingChange = vi.fn();
            const sorting: SortingState = [{ id: 'column_name', desc: false }];

            renderWithAdapter(<GridTable {...propsOf({ sorting, onSortingChange })} />);
            await userEvent.click(screen.getByRole('button', { name: 'Name' }));

            expect(applied(onSortingChange.mock.calls[0][0], sorting)).toEqual([{ id: 'column_name', desc: true }]);
        });

        it('gives a column that cannot be sorted no sort button', () => {
            renderWithAdapter(<GridTable {...propsOf()} />);

            expect(screen.queryByRole('button', { name: 'Role' })).not.toBeInTheDocument();
            expect(screen.getAllByRole('columnheader').find((cell) => cell.textContent === 'Role')).toBeDefined();
        });
    });

    describe('controlled props', () => {
        it('moves the arrow when a new sorting comes from outside, and shows new rows', () => {
            // The same callbacks on every render, as a host the React Compiler memoizes hands them.
            const props = propsOf();
            const view = renderWithAdapter(<GridTable {...props} />);

            expect(arrowOf('Name')).toBe('none');

            view.rerender(<GridTable {...props} sorting={[{ id: 'column_name', desc: true }]} />);

            expect(arrowOf('Name')).toBe('desc');
            expect(arrowOf('Email')).toBe('none');

            view.rerender(<GridTable {...props} sorting={[{ id: 'column_email', desc: false }]} />);

            expect(arrowOf('Name')).toBe('none');
            expect(arrowOf('Email')).toBe('asc');

            const cy = { column_id: 3, column_name: 'Cy', column_logins: 0, column_email: 'cy@example.com', column_role: 'member' };

            view.rerender(<GridTable {...props} rows={[cy, ...rows]} />);

            expect(within(rowOf('Cy')).getByText('cy@example.com')).toBeInTheDocument();
            expect(screen.getAllByRole('row')).toHaveLength(4);

            view.rerender(<GridTable {...props} rows={[bo]} />);

            expect(screen.queryByText('Ada')).not.toBeInTheDocument();
            expect(screen.getByText('Bo')).toBeInTheDocument();
        });

        it('hides the columns columnVisibility turns off, header and cells', () => {
            const props = propsOf();
            const view = renderWithAdapter(<GridTable {...props} columnVisibility={{ column_email: false }} />);

            expect(headerTexts()).not.toContain('Email');
            expect(screen.queryByRole('button', { name: 'Filter Email' })).not.toBeInTheDocument();
            expect(screen.queryByText('ada@example.com')).not.toBeInTheDocument();
            expect(within(rowOf('Ada')).getAllByRole('cell')).toHaveLength(4);

            const visibility: VisibilityState = { column_email: true, column_role: false };

            view.rerender(<GridTable {...props} columnVisibility={visibility} />);

            expect(headerTexts()).toContain('Email');
            expect(headerTexts()).not.toContain('Role');
            expect(screen.getByText('ada@example.com')).toBeInTheDocument();
            expect(screen.queryByText('admin')).not.toBeInTheDocument();
        });
    });

    describe('column filters', () => {
        it('edits only the header’s own set, never the search’s, leaving every other set where it stands', async () => {
            const onSets = vi.fn();
            const search = searchSet('ad', ['column_name']);
            const email = containsSet('column_email', 'example');

            renderWithAdapter(
                <FilterHost initial={[search, email, mixedSet]} onSets={onSets} searchFields={['column_name']} />,
            );

            // The search's set is all on Name, but Name's popover does not take it: its box opens empty.
            await userEvent.click(screen.getByRole('button', { name: 'Filter Name' }));
            const box = await screen.findByRole('textbox', { name: 'Filter value' });

            expect(box).toHaveValue('');

            await userEvent.type(box, 'Bo');
            await userEvent.click(screen.getByRole('button', { name: /apply/i }));

            const nameSet = containsSet('column_name', 'Bo');

            expect(onSets).toHaveBeenLastCalledWith([search, email, mixedSet, nameSet]);

            // Email's popover holds its own set, and clearing it removes that set alone.
            await userEvent.click(screen.getByRole('button', { name: 'Filter Email' }));
            expect(await screen.findByRole('textbox', { name: 'Filter value' })).toHaveValue('example');
            await userEvent.click(screen.getByRole('button', { name: /clear/i }));

            expect(onSets).toHaveBeenLastCalledWith([search, mixedSet, nameSet]);
        });

        it('takes a one-field set as the column’s own when it is not the search’s', async () => {
            renderWithAdapter(<FilterHost initial={[containsSet('column_name', 'ad')]} onSets={vi.fn()} />);

            await userEvent.click(screen.getByRole('button', { name: 'Filter Name' }));

            expect(await screen.findByRole('textbox', { name: 'Filter value' })).toHaveValue('ad');
        });

        it('marks a column that is also filtered in a set only Advanced edits', async () => {
            renderWithAdapter(<GridTable {...propsOf({ filterSets: [mixedSet] })} />);

            expect(screen.getByRole('button', { name: 'Filter Name' })).toHaveClass('text-blue-500');
            expect(screen.getByRole('button', { name: 'Filter Email' })).toHaveClass('text-muted-foreground');

            await userEvent.click(screen.getByRole('button', { name: 'Filter Name' }));

            expect(await screen.findByText('Also filtered in Advanced.')).toBeInTheDocument();
        });

        it('does not count the search’s own set as filtering elsewhere', async () => {
            renderWithAdapter(
                <GridTable
                    {...propsOf({
                        filterSets: [searchSet('ad', ['column_name', 'column_email'])],
                        searchFields: ['column_name', 'column_email'],
                    })}
                />,
            );

            expect(screen.getByRole('button', { name: 'Filter Name' })).toHaveClass('text-muted-foreground');

            await userEvent.click(screen.getByRole('button', { name: 'Filter Name' }));
            await screen.findByRole('textbox', { name: 'Filter value' });

            expect(screen.queryByText('Also filtered in Advanced.')).not.toBeInTheDocument();
        });
    });

    describe('row actions', () => {
        it('adds a ⋯ column, last and after the schema’s right pins, with a screen-reader header and a button named for each row', async () => {
            const run = vi.fn();

            renderWithAdapter(
                <GridTable
                    {...propsOf({
                        rowActions: () => [{ label: 'Send invite', run }],
                        rowLabel: (row) => String(row.column_name),
                    })}
                />,
            );

            expect(headerTexts()).toEqual(['Id', 'Name', 'Email', 'Role', 'Logins', 'Actions']);
            expect(within(screen.getAllByRole('columnheader').at(-1)!).getByText('Actions')).toHaveClass('sr-only');

            const button = within(within(rowOf('Ada')).getAllByRole('cell').at(-1)!).getByRole('button', {
                name: 'Actions for Ada',
            });

            await userEvent.click(button);
            await userEvent.click(await screen.findByRole('menuitem', { name: 'Send invite' }));

            expect(run).toHaveBeenCalledWith(ada);
        });

        it('names the column by rowActionsLabel, and each button by the row’s key without a rowLabel', () => {
            renderWithAdapter(
                <GridTable {...propsOf({ rowActions: () => [], rowActionsLabel: 'Row actions' })} />,
            );

            expect(headerTexts().at(-1)).toBe('Row actions');
            expect(screen.getByRole('button', { name: 'Actions for 1' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Actions for 2' })).toBeInTheDocument();
        });

        it('falls back to the row’s key when rowLabel gives blank text', () => {
            renderWithAdapter(<GridTable {...propsOf({ rowActions: () => [], rowLabel: () => '  ' })} />);

            expect(screen.getByRole('button', { name: 'Actions for 1' })).toBeInTheDocument();
        });

        it('has no ⋯ column without rowActions', () => {
            renderWithAdapter(<GridTable {...propsOf()} />);

            expect(headerTexts()).toEqual(['Id', 'Name', 'Email', 'Role', 'Logins']);
            expect(screen.queryByRole('button', { name: /^Actions for/ })).not.toBeInTheDocument();
        });

        it('never opens the row from its ⋯ button', async () => {
            const onRowClick = vi.fn();

            renderWithAdapter(<GridTable {...propsOf({ rowActions: () => [], onRowClick })} />);
            await userEvent.click(screen.getByRole('button', { name: 'Actions for 1' }));

            expect(onRowClick).not.toHaveBeenCalled();
        });
    });

    describe('states', () => {
        it('draws skeleton rows while loading', () => {
            renderWithAdapter(<GridTable {...propsOf({ status: 'loading' })} />);

            expect(screen.getAllByRole('row')).toHaveLength(6);
            expect(screen.queryByText('Ada')).not.toBeInTheDocument();
        });

        it('says the rows failed, and retries from its Retry button', async () => {
            const onRetry = vi.fn();

            renderWithAdapter(<GridTable {...propsOf({ status: 'failed', onRetry })} />);

            expect(screen.getByText('Failed to load data.')).toBeInTheDocument();

            await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

            expect(onRetry).toHaveBeenCalledTimes(1);
        });

        it('shows the empty slot when there are no rows, and "No results." without one', () => {
            const view = renderWithAdapter(<GridTable {...propsOf({ rows: [], empty: <p>No users yet</p> })} />);

            expect(screen.getByText('No users yet').closest('td')).toHaveAttribute('colspan', '5');
            expect(screen.queryByText('No results.')).not.toBeInTheDocument();

            view.rerender(<GridTable {...propsOf({ rows: [] })} />);

            expect(screen.getByText('No results.')).toBeInTheDocument();
        });
    });

    describe('row click', () => {
        it('opens the clicked row', async () => {
            const onRowClick = vi.fn();

            renderWithAdapter(<GridTable {...propsOf({ onRowClick })} />);
            await userEvent.click(screen.getByText('Bo'));

            expect(onRowClick).toHaveBeenCalledWith(bo);
        });

        it('leaves rows without a tab stop when nothing opens them', () => {
            renderWithAdapter(<GridTable {...propsOf()} />);

            expect(rowOf('Ada')).not.toHaveAttribute('tabindex');
        });
    });

    describe('selection', () => {
        it('adds a checkbox column first, ticked from rowSelection, and asks for the next selection', async () => {
            const onRowSelectionChange = vi.fn();
            const rowSelection: RowSelectionState = { '2': true };

            renderWithAdapter(<GridTable {...propsOf({ rowSelection, onRowSelectionChange })} />);

            expect(within(screen.getAllByRole('columnheader')[0]).getByRole('checkbox', { name: 'Select page' })).toBeInTheDocument();
            expect(rowOf('Bo')).toHaveAttribute('data-state', 'selected');
            expect(rowOf('Ada')).not.toHaveAttribute('data-state');

            await userEvent.click(within(rowOf('Ada')).getByRole('checkbox', { name: 'Select row' }));

            expect(applied(onRowSelectionChange.mock.calls[0][0], rowSelection)).toEqual({ '1': true, '2': true });
        });

        it('has no checkbox column without onRowSelectionChange', () => {
            renderWithAdapter(<GridTable {...propsOf()} />);

            expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
        });
    });
});
