import type { Meta, StoryObj } from '@storybook/react-vite';
import type { RowSelectionState, SortingState, Updater } from '@tanstack/react-table';
import { Mail, Trash2, UserCog, Users } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { FilterOperator, FilterSetOperator } from '../../headless';
import type { FilterSetPayload } from '../../headless';
import type { GridRow, GridSchema, RowMenuItem } from '../../lib/grid/types';
import { firstNameOf, SAMPLE_PEOPLE } from '../../sample-people';
import { Button } from '../button';
import { GridTable } from './grid-table';
import type { GridTableProps } from './grid-table';

const schema: GridSchema = {
    visualization_key: 'grids.members',
    columns: [
        { field: 'column_id', header: 'Id', type: 'number', pin: 'left', is_row_key: true, is_sortable: true, is_filterable: false, is_hidden: false, meta: {} },
        { field: 'column_name', header: 'Name', type: 'text', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
        { field: 'column_email', header: 'Email', type: 'text', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
        {
            field: 'column_role',
            header: 'Role',
            type: 'chip',
            pin: 'none',
            is_row_key: false,
            is_sortable: true,
            is_filterable: true,
            is_hidden: false,
            meta: { severity: { Owner: 'danger', Admin: 'primary', Member: 'info' } },
        },
        { field: 'column_logins', header: 'Logins', type: 'number', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
    ],
    floating_filters: [],
    default_sorts: [],
};

const ROLES = ['Owner', 'Admin', 'Member'];

const personAt = (index: number): GridRow => {
    const name = SAMPLE_PEOPLE[index];

    return {
        column_id: index + 1,
        column_name: name,
        column_email: `${firstNameOf(name).toLowerCase()}@example.com`,
        column_role: ROLES[index % ROLES.length],
        column_logins: (index * 37) % 211,
    };
};

/** The first eight sample people; the ninth is the one a story adds. */
const members: GridRow[] = Array.from({ length: 8 }, (_, index) => personAt(index));

/** Whether a row meets one filter, as the server compares: `contains` ignoring case; the other operators keep it. */
function meets(row: GridRow, filter: FilterSetPayload['filters'][number]): boolean {
    return filter.filter_operator !== FilterOperator.Contains
        || String(row[filter.field] ?? '').toLowerCase().includes(String(filter.value).toLowerCase());
}

/** The rows a server would answer: those the filter sets keep, in the first sort's order. */
function answer(rows: GridRow[], sorting: SortingState, filterSets: FilterSetPayload[]): GridRow[] {
    const kept = rows.filter((row) =>
        filterSets.every((set) =>
            set.filter_set_operator === FilterSetOperator.Or
                ? set.filters.some((filter) => meets(row, filter))
                : set.filters.every((filter) => meets(row, filter)),
        ),
    );
    const [sort] = sorting;

    return sort
        ? kept.sort((a, b) => {
              const order = String(a[sort.id]).localeCompare(String(b[sort.id]), undefined, { numeric: true });

              return sort.desc ? -order : order;
          })
        : kept;
}

/** The next value of an update, as a state setter takes it. */
const applied = <T,>(update: Updater<T>, current: T): T =>
    typeof update === 'function' ? (update as (old: T) => T)(current) : update;

/** The box a host puts the table in: it scrolls, and the header sticks to its top. */
function TableBox({ children }: { children: ReactNode }) {
    return (
        <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-md border [&_[data-slot=table-container]]:overflow-visible">
            {children}
        </div>
    );
}

/**
 * A host that holds the table's state, as Mill's grid strip does: it keeps
 * the sorting, the filter sets and the selection it is handed back, and
 * answers the rows a server would for them. Each change also reaches the
 * story's own callbacks.
 */
function ControlledTable(args: GridTableProps) {
    const [sorting, setSorting] = useState(args.sorting);
    const [filterSets, setFilterSets] = useState(args.filterSets);
    const [rowSelection, setRowSelection] = useState<RowSelectionState>(args.rowSelection ?? {});
    const { onRowSelectionChange } = args;

    return (
        <TableBox>
            <GridTable
                {...args}
                rows={answer(args.rows, sorting, filterSets)}
                sorting={sorting}
                onSortingChange={(update) => {
                    args.onSortingChange(update);
                    setSorting(applied(update, sorting));
                }}
                filterSets={filterSets}
                onFilterSetsChange={(update) => {
                    args.onFilterSetsChange(update);
                    setFilterSets(applied(update, filterSets));
                }}
                rowSelection={onRowSelectionChange ? rowSelection : undefined}
                onRowSelectionChange={
                    onRowSelectionChange
                        ? (update) => {
                              onRowSelectionChange(update);
                              setRowSelection(applied(update, rowSelection));
                          }
                        : undefined
                }
            />
        </TableBox>
    );
}

/** The sort arrow in a column's sort button: up, down, or both ways while the column is not sorted. */
function arrowIn(canvas: ReturnType<typeof within>, header: string): 'asc' | 'desc' | 'none' {
    const button = canvas.getByRole('button', { name: header });

    return button.querySelector('svg.lucide-arrow-up') ? 'asc' : button.querySelector('svg.lucide-arrow-down') ? 'desc' : 'none';
}

/** The names in the body, top to bottom. */
const namesIn = (canvasElement: HTMLElement) =>
    Array.from(canvasElement.querySelectorAll('tbody tr')).map((row) => row.querySelectorAll('td')[1]?.textContent);

const byName = (a: string, b: string) => a.localeCompare(b);

const meta = {
    title: 'Grid/GridTable',
    component: GridTable,
    parameters: { layout: 'padded' },
    args: {
        schema,
        rows: members,
        sorting: [],
        onSortingChange: fn().mockName('onSortingChange'),
        filterSets: [],
        onFilterSetsChange: fn().mockName('onFilterSetsChange'),
        columnVisibility: {},
        status: 'ready',
        onRetry: fn().mockName('onRetry'),
        onRowClick: fn().mockName('onRowClick'),
    },
    render: (args) => <ControlledTable {...args} />,
    decorators: [
        (Story) => (
            <div className="flex h-[480px] flex-col gap-3">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof GridTable>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A header's sort button asks the host for the next sorting; the host hands it back and the arrow and rows follow. */
export const Default: Story = {
    play: async ({ args, canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(arrowIn(canvas, 'Name')).toBe('none');
        await userEvent.click(canvas.getByRole('button', { name: 'Name' }));
        await expect(args.onSortingChange).toHaveBeenCalled();
        await waitFor(() => expect(arrowIn(canvas, 'Name')).toBe('asc'));
        await expect(namesIn(canvasElement)).toEqual(members.map((row) => String(row.column_name)).sort(byName));
    },
};

const NEWCOMER = personAt(8);

/** A host with its own controls: a sorting and a row set from outside the table move its arrow and show the new row. */
function OutsideControls(args: GridTableProps) {
    const [sorting, setSorting] = useState<SortingState>(args.sorting);
    const [rows, setRows] = useState(args.rows);

    return (
        <>
            <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setSorting([{ id: 'column_name', desc: true }])}>
                    Sort by name, Z to A
                </Button>
                <Button size="sm" variant="outline" onClick={() => setRows((now) => [...now, NEWCOMER])}>
                    Add a member
                </Button>
            </div>
            <TableBox>
                <GridTable
                    {...args}
                    rows={answer(rows, sorting, [])}
                    sorting={sorting}
                    onSortingChange={(update) => setSorting(applied(update, sorting))}
                />
            </TableBox>
        </>
    );
}

/** The sorting and the rows changed by the host, not through the table: the arrow and the rows follow them. */
export const ControlledFromOutside: Story = {
    render: (args) => <OutsideControls {...args} />,
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(canvas.getByRole('button', { name: 'Sort by name, Z to A' }));
        await waitFor(() => expect(arrowIn(canvas, 'Name')).toBe('desc'));
        await expect(namesIn(canvasElement)).toEqual(members.map((row) => String(row.column_name)).sort(byName).reverse());

        await userEvent.click(canvas.getByRole('button', { name: 'Add a member' }));
        await expect(await canvas.findByText(String(NEWCOMER.column_name))).toBeInTheDocument();
        await expect(arrowIn(canvas, 'Name')).toBe('desc');
    },
};

/** A header's filter popover edits that column's own set: here Email's, which the host answers. */
export const FilterThroughHeader: Story = {
    play: async ({ args, canvasElement }) => {
        const canvas = within(canvasElement);
        const first = firstNameOf(SAMPLE_PEOPLE[1]).toLowerCase();

        await userEvent.click(canvas.getByRole('button', { name: 'Filter Email' }));
        await userEvent.type(await within(document.body).findByRole('textbox', { name: 'Filter value' }), first);
        await userEvent.click(within(document.body).getByRole('button', { name: 'Apply' }));
        await expect(args.onFilterSetsChange).toHaveBeenCalled();
        await waitFor(() => expect(namesIn(canvasElement)).toEqual([SAMPLE_PEOPLE[1]]));
        await expect(canvas.getByRole('button', { name: 'Filter Email' })).toHaveClass('text-blue-500');
    },
};

/** A set over Name and Role, which only an Advanced builder edits: both headers say they are filtered elsewhere. */
export const FilteredElsewhere: Story = {
    args: {
        filterSets: [
            {
                filter_set_operator: FilterSetOperator.Or,
                filters: [
                    { field: 'column_name', value: firstNameOf(SAMPLE_PEOPLE[0]), filter_operator: FilterOperator.Contains },
                    { field: 'column_role', value: 'Admin', filter_operator: FilterOperator.Contains },
                ],
            },
        ],
    },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getByRole('button', { name: 'Filter Name' })).toHaveClass('text-blue-500');
        await userEvent.click(canvas.getByRole('button', { name: 'Filter Name' }));
        await expect(await within(document.body).findByText('Also filtered in Advanced.')).toBeInTheDocument();
    },
};

/** Email turned off in the host's column visibility. */
export const HiddenColumn: Story = {
    args: { columnVisibility: { column_email: false } },
    play: async ({ canvasElement }) => {
        await expect(within(canvasElement).queryByRole('button', { name: 'Email' })).not.toBeInTheDocument();
    },
};

const sendInvite = fn().mockName('sendInvite');
const changeRole = fn().mockName('changeRole');
const removeMember = fn().mockName('removeMember');

const memberActions = (): RowMenuItem[] => [
    { label: 'Send invite', icon: <Mail />, run: sendInvite },
    { label: 'Change role', icon: <UserCog />, run: changeRole },
    { label: 'Remove', icon: <Trash2 />, destructive: true, run: removeMember },
];

/** Each row's ⋯ menu, in the last column, named for the row. */
export const RowActions: Story = {
    args: { rowActions: memberActions, rowLabel: (row: GridRow) => String(row.column_name) },
    play: async ({ canvasElement }) => {
        await userEvent.click(within(canvasElement).getByRole('button', { name: `Actions for ${SAMPLE_PEOPLE[0]}` }));
        await expect(await within(document.body).findByRole('menu')).toBeInTheDocument();
    },
};

/** Selection handed in by the host: a checkbox column first, two rows ticked. */
export const Selectable: Story = {
    args: { rowSelection: { '2': true, '3': true }, onRowSelectionChange: fn().mockName('onRowSelectionChange') },
};

export const Loading: Story = {
    args: { status: 'loading' },
};

/** The rows failed: Retry asks the host to load them again. */
export const Failed: Story = {
    args: { status: 'failed' },
    play: async ({ args, canvasElement }) => {
        await userEvent.click(within(canvasElement).getByRole('button', { name: 'Retry' }));
        await expect(args.onRetry).toHaveBeenCalled();
    },
};

/** No rows, with the host's empty slot. */
export const EmptyWithSlot: Story = {
    args: {
        rows: [],
        empty: (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
                <Users className="size-8 text-muted-foreground" aria-hidden />
                <p className="font-medium">No members yet</p>
            </div>
        ),
    },
};

/** No rows and no slot: "No results.". */
export const NoResults: Story = {
    args: { rows: [] },
};
