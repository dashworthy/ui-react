import type { Meta, StoryObj } from '@storybook/react-vite';
import { Mail, Plus, Trash2, UserCog, Users } from 'lucide-react';
import { FilterOperator, FilterSetOperator, SortOperator } from '../../headless';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import type { RequestOutcome } from '../../adapter';
import type { DatagridView, DatagridViewRoutes } from '../../lib/grid/datagrid-views';
import type {
    GridDataResponse,
    GridQuickFilter,
    GridRequestBody,
    GridRequestFilterSet,
    GridRow,
    GridSchema,
    GridSearch,
    RowMenuItem,
} from '../../lib/grid/types';
import type { FakeAdapterParameters } from '../../../.storybook/fake-adapter';
import { firstNameOf, SAMPLE_PEOPLE } from '../../sample-people';
import { Button } from '../button';
import { ManagedDataGrid } from './managed-data-grid';

const SCHEMA_URL = '/grids/users/schema';
const DATA_URL = '/grids/users/data';
const VIEWS_URL = '/grids/users/views';

const schema: GridSchema = {
    visualization_key: 'grids.users',
    columns: [
        { field: 'column_id', header: 'Id', type: 'number', pin: 'left', is_row_key: true, is_sortable: true, is_filterable: false, is_hidden: false, meta: {} },
        { field: 'column_name', header: 'Name', type: 'text', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
        { field: 'column_email', header: 'Email', type: 'text', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
        { field: 'column_role', header: 'Role', type: 'text', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
        { field: 'column_logins', header: 'Logins', type: 'number', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
    ],
    floating_filters: [{ field: 'floating_filter_Created At', header: 'Created At', type: 'date_range', meta: {} }],
    default_sorts: [{ field: 'column_id', sort_operator: SortOperator.Asc }],
};

const NAMES = SAMPLE_PEOPLE;
const ROLES = ['Owner', 'Admin', 'Member'];

const users: GridRow[] = Array.from({ length: 64 }, (_, index) => {
    const name = NAMES[index % NAMES.length];

    return {
        column_id: index + 1,
        column_name: name,
        column_email: `${firstNameOf(name).toLowerCase()}${index + 1}@example.com`,
        column_role: ROLES[index % ROLES.length],
        column_logins: (index * 37) % 211,
    };
});

/** Whether a row meets one filter, as the server compares: text ignoring case, a list by its values. */
function meets(row: GridRow, filter: GridRequestFilterSet['filters'][number]): boolean {
    const value = row[filter.field] ?? null;
    const list = Array.isArray(filter.value) ? (filter.value as unknown[]) : [filter.value];

    switch (filter.filter_operator) {
        case FilterOperator.Contains:
            return String(value ?? '').toLowerCase().includes(String(filter.value).toLowerCase());
        case FilterOperator.Equals:
            return value === filter.value;
        case FilterOperator.In:
            return list.includes(value);
        case FilterOperator.NotIn:
            return !list.includes(value);
        default:
            // The stories' other operators are not filtered here: the row stays.
            return true;
    }
}

/** Answers a data request the way the server would: filtered by its sets, sorted by the first sort, then one page. */
function pageOf(rows: GridRow[]) {
    return (body: object | undefined): RequestOutcome<GridDataResponse> => {
        const { page = 1, per_page = 25, sorts = [], filter_sets = [] } = (body ?? {}) as Partial<GridRequestBody>;
        const sorted = rows.filter((row) =>
            filter_sets.every((set) =>
                set.filter_set_operator === FilterSetOperator.Or
                    ? set.filters.some((filter) => meets(row, filter))
                    : set.filters.every((filter) => meets(row, filter)),
            ),
        );
        const [sort] = sorts;

        if (sort) {
            sorted.sort((a, b) => {
                const order = String(a[sort.field]).localeCompare(String(b[sort.field]), undefined, { numeric: true });

                return sort.sort_operator === SortOperator.Desc ? -order : order;
            });
        }

        const start = (page - 1) * per_page;
        const data = sorted.slice(start, start + per_page);

        return {
            status: 'ok',
            data: {
                data,
                current_page: page,
                per_page,
                total: sorted.length,
                last_page: Math.max(1, Math.ceil(sorted.length / per_page)),
                from: data.length ? start + 1 : null,
                to: data.length ? start + data.length : null,
            },
        };
    };
}

const adapter = (overrides: FakeAdapterParameters['responses'] = {}): { adapter: FakeAdapterParameters } => ({
    adapter: {
        responses: {
            [SCHEMA_URL]: { status: 'ok', data: schema },
            [DATA_URL]: pageOf(users),
            ...overrides,
        },
    },
});

const meta = {
    title: 'Grid/ManagedDataGrid',
    component: ManagedDataGrid,
    parameters: { layout: 'padded', ...adapter() },
    args: { schemaUrl: SCHEMA_URL, dataUrl: DATA_URL },
    decorators: [
        (Story) => (
            <div className="flex h-[640px] flex-col">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof ManagedDataGrid>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Selectable: Story = {
    args: {
        selectable: true,
        primaryAction: { label: 'Invite user', run: fn() },
    },
};

export const Embedded: Story = {
    args: { variant: 'embedded' },
};

/** An empty grid with no `empty` slot: "No results.", as before the slot. */
export const Empty: Story = {
    parameters: adapter({ [DATA_URL]: pageOf([]) }),
};

/** A page's empty slot: what the list will hold, and the page's add button. */
const emptySlot = (
    <div className="flex flex-col items-center gap-3 py-8 text-center">
        <Users className="size-8 text-muted-foreground" aria-hidden />
        <div className="flex flex-col gap-1">
            <p className="font-medium">No users yet</p>
            <p className="text-sm text-muted-foreground">Invite the first user, and they show here.</p>
        </div>
        <Button size="sm" onClick={fn().mockName('inviteUser')}>
            <Plus />
            Invite user
        </Button>
    </div>
);

const emptySlotArgs = {
    empty: emptySlot,
    search: { label: 'Search users', placeholder: 'Search name or email', fields: ['column_name', 'column_email'] },
};

/** No rows and nothing narrowing them: the page's slot takes the body's place. */
export const EmptyWithSlot: Story = {
    args: emptySlotArgs,
    parameters: adapter({ [DATA_URL]: pageOf([]) }),
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(await canvas.findByRole('button', { name: 'Invite user' })).toBeInTheDocument();
        await expect(canvas.queryByText('No results.')).not.toBeInTheDocument();
    },
};

/** A search that matches no row: "No results.", never the slot, which would say the list is empty. */
export const FilteredEmpty: Story = {
    args: emptySlotArgs,
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await canvas.findAllByText(NAMES[0]);
        await userEvent.type(canvas.getByRole('searchbox', { name: 'Search users' }), 'no such user');
        await expect(await canvas.findByText('No results.')).toBeInTheDocument();
        await expect(canvas.queryByText('No users yet')).not.toBeInTheDocument();
    },
};

/** The rows still loading: skeleton rows, not the slot. */
export const EmptySlotWhileLoading: Story = {
    args: emptySlotArgs,
    parameters: adapter({ [DATA_URL]: 'pending' }),
    play: async ({ canvasElement }) => {
        await expect(within(canvasElement).queryByText('No users yet')).not.toBeInTheDocument();
    },
};

export const LoadingSchema: Story = {
    parameters: adapter({ [SCHEMA_URL]: 'pending' }),
};

export const LoadingRows: Story = {
    parameters: adapter({ [DATA_URL]: 'pending' }),
};

export const FailedSchema: Story = {
    parameters: adapter({ [SCHEMA_URL]: { status: 'failed' } }),
};

export const FailedRows: Story = {
    parameters: adapter({ [DATA_URL]: { status: 'failed' } }),
};

/** The endpoint wants a fresh password confirmation; the host has a confirm page. */
export const Locked: Story = {
    parameters: {
        adapter: {
            ...adapter({ [DATA_URL]: { status: 'locked' } }).adapter,
            confirmAvailable: true,
        },
    },
};

const savedViews: DatagridView[] = [
    { id: 1, grid_key: 'grids.users', name: 'Admins', filter_sets: [{ filter_set_operator: FilterSetOperator.And, filters: [{ field: 'column_role', value: 'Admin', filter_operator: FilterOperator.Contains }] }], sorts: null, visibility: null, page_size: null, is_default: false, updated_at: null },
    { id: 2, grid_key: 'grids.users', name: 'Most active', filter_sets: null, sorts: [{ field: 'column_logins', sort_operator: SortOperator.Desc }], visibility: null, page_size: null, is_default: false, updated_at: null },
];

const views = Object.assign(() => ({ url: VIEWS_URL, method: 'get' as const }), {
    store: () => ({ url: VIEWS_URL, method: 'post' as const }),
    update: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}`, method: 'patch' as const }),
    destroy: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}`, method: 'delete' as const }),
    default: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}/default`, method: 'put' as const }),
    clearDefault: ({ view }: { view: number }) => ({ url: `${VIEWS_URL}/${view}/default`, method: 'delete' as const }),
}) satisfies DatagridViewRoutes;

/** A page grid with saved views. Saving answers as the server would; nothing persists past a reload. */
export const WithSavedViews: Story = {
    args: { views },
    parameters: adapter({
        [SCHEMA_URL]: { status: 'ok', data: { ...schema, views: true } },
        [`GET ${VIEWS_URL}`]: { status: 'ok', data: { data: savedViews } },
        [`POST ${VIEWS_URL}`]: (body) => ({
            status: 'ok',
            data: { data: { ...savedViews[0], ...(body as object), id: 3, is_default: false } },
        }),
    }),
};

/** A page grid opened with a mixed Advanced set and two sorts: try the Advanced button. */
export const WithAdvancedFilters: Story = {
    args: {
        views,
    },
    parameters: adapter({
        [SCHEMA_URL]: { status: 'ok', data: { ...schema, views: true } },
        [`GET ${VIEWS_URL}`]: {
            status: 'ok',
            data: {
                data: [
                    {
                        id: 9,
                        grid_key: 'grids.users',
                        name: `Active admins or ${firstNameOf(NAMES[0])}s`,
                        filter_sets: [
                            {
                                filter_set_operator: FilterSetOperator.Or,
                                filters: [
                                    { field: 'column_role', value: 'Admin', filter_operator: FilterOperator.Contains },
                                    { field: 'column_name', value: firstNameOf(NAMES[0]), filter_operator: FilterOperator.Contains },
                                ],
                            },
                            {
                                filter_set_operator: FilterSetOperator.And,
                                filters: [{ field: 'column_logins', value: 50, filter_operator: FilterOperator.GreaterThan }],
                            },
                        ],
                        sorts: [
                            { field: 'column_role', sort_operator: SortOperator.Asc },
                            { field: 'column_logins', sort_operator: SortOperator.Desc },
                        ],
                        visibility: null,
                        page_size: null,
                        is_default: true,
                        updated_at: null,
                    },
                ],
            },
        },
    }),
};

const CELLS_DATA_URL = '/grids/people/data';

const cellColumn = (
    field: string,
    header: string,
    type: GridSchema['columns'][number]['type'],
    meta: Record<string, unknown> = {},
): GridSchema['columns'][number] => ({
    field,
    header,
    type,
    pin: 'none',
    is_row_key: field === 'column_id',
    is_sortable: true,
    is_filterable: false,
    is_hidden: false,
    meta,
});

const cellsSchema: GridSchema = {
    visualization_key: 'grids.people',
    columns: [
        cellColumn('column_id', 'Id', 'number'),
        cellColumn('column_name', 'Name', 'text'),
        cellColumn('column_role', 'Role', 'chip', {
            severity: { Owner: 'danger', Admin: 'primary', Member: 'info' },
            default_severity: 'secondary',
        }),
        cellColumn('column_status', 'Status', 'chip', {
            severity: { Active: 'success', Invited: 'warning', Suspended: 'contrast' },
        }),
        cellColumn('column_joined_on', 'Joined', 'date'),
        cellColumn('column_last_seen_at', 'Last seen', 'datetime'),
        cellColumn('column_updated_at', 'Updated (d/m/Y H:i)', 'datetime', { format: 'd/m/Y H:i' }),
        cellColumn('column_starts_at', 'Starts', 'time'),
    ],
    floating_filters: [],
    default_sorts: [],
};

const people: GridRow[] = [
    [NAMES[0], 'Owner', 'Active'],
    [NAMES[1], 'Admin', 'Invited'],
    [NAMES[2], 'Member', 'Suspended'],
    [NAMES[3], 'Guest', 'Active'],
].map(([name, role, status], index) => ({
    column_id: index + 1,
    column_name: name,
    column_role: role,
    column_status: status,
    column_joined_on: `2026-0${index + 1}-01`,
    column_last_seen_at: `2026-07-0${index + 1} 13:30:00`,
    column_updated_at: `2026-12-0${index + 1}T09:05:00Z`,
    column_starts_at: index % 2 ? '09:00:00' : '17:45:30',
}));

/**
 * Chip cells in each severity (Guest falls back to the column's default),
 * and date, datetime and time cells in the adapter's timezone (London: the
 * July timestamps, stored in UTC, show an hour later; December ones do not).
 */
export const CellTypes: Story = {
    args: { schema: cellsSchema, schemaUrl: undefined, dataUrl: CELLS_DATA_URL },
    parameters: {
        adapter: {
            ...adapter({ [CELLS_DATA_URL]: pageOf(people) }).adapter,
            timezone: 'Europe/London',
        },
    },
};

const MEMBERS_DATA_URL = '/grids/members/data';
const MEMBERS_VIEWS_URL = '/grids/members/views';

const membersSchema: GridSchema = {
    visualization_key: 'grids.members',
    views: true,
    columns: [
        { ...cellColumn('column_id', 'Id', 'number'), pin: 'left' },
        { ...cellColumn('column_name', 'Name', 'text'), is_filterable: true },
        { ...cellColumn('column_email', 'Email', 'text'), is_filterable: true },
        { ...cellColumn('column_role', 'Role', 'chip', { severity: { admin: 'primary', member: 'info' } }), is_filterable: true },
    ],
    floating_filters: [],
    default_sorts: [{ field: 'column_name', sort_operator: SortOperator.Asc }],
};

const MEMBER_ROLES = ['admin', 'member', null];

const members: GridRow[] = NAMES.map((name, index) => ({
    column_id: index + 1,
    column_name: name,
    column_email: `${firstNameOf(name).toLowerCase()}@example.com`,
    column_role: MEMBER_ROLES[index % MEMBER_ROLES.length],
}));

const memberSearch: GridSearch = { label: 'Search members', placeholder: 'Search name or email', fields: ['column_name', 'column_email'] };

const roleChips: GridQuickFilter = {
    label: 'Role',
    field: 'column_role',
    options: [
        { label: 'All', filter: null },
        { label: 'Admin', filter: { operator: FilterOperator.In, value: ['admin'] } },
        { label: 'Member', filter: { operator: FilterOperator.In, value: ['member'] } },
        { label: 'No role', filter: { operator: FilterOperator.In, value: [null] } },
    ],
};

const sendInvite = fn().mockName('sendInvite');
const changeRole = fn().mockName('changeRole');
const removeMember = fn().mockName('removeMember');

/** Each member's ⋯ menu: two actions, then a destructive one. */
const memberActions = (): RowMenuItem[] => [
    { label: 'Send invite', icon: <Mail />, run: sendInvite },
    { label: 'Change role', icon: <UserCog />, run: changeRole },
    { label: 'Remove', icon: <Trash2 />, destructive: true, run: removeMember },
];

const membersViews = Object.assign(() => ({ url: MEMBERS_VIEWS_URL, method: 'get' as const }), {
    store: () => ({ url: MEMBERS_VIEWS_URL, method: 'post' as const }),
    update: ({ view }: { view: number }) => ({ url: `${MEMBERS_VIEWS_URL}/${view}`, method: 'patch' as const }),
    destroy: ({ view }: { view: number }) => ({ url: `${MEMBERS_VIEWS_URL}/${view}`, method: 'delete' as const }),
    default: ({ view }: { view: number }) => ({ url: `${MEMBERS_VIEWS_URL}/${view}/default`, method: 'put' as const }),
    clearDefault: ({ view }: { view: number }) => ({ url: `${MEMBERS_VIEWS_URL}/${view}/default`, method: 'delete' as const }),
}) satisfies DatagridViewRoutes;

/** A saved view of admins whose name or email holds the first sample person's first name. */
const adminsNamed = firstNameOf(NAMES[0]).toLowerCase();
const adminsView: DatagridView = {
    id: 21,
    grid_key: 'grids.members',
    name: 'Admins',
    filter_sets: [
        {
            filter_set_operator: FilterSetOperator.Or,
            filters: memberSearch.fields.map((field) => ({ field, value: adminsNamed, filter_operator: FilterOperator.Contains })),
        },
        { filter_set_operator: FilterSetOperator.And, filters: [{ field: 'column_role', value: ['admin'], filter_operator: FilterOperator.In }] },
    ],
    sorts: null,
    visibility: null,
    page_size: null,
    is_default: false,
    updated_at: null,
};

const membersAdapter = (views: DatagridView[] = []) =>
    adapter({
        [MEMBERS_DATA_URL]: pageOf(members),
        [`GET ${MEMBERS_VIEWS_URL}`]: { status: 'ok', data: { data: views } },
        [`POST ${MEMBERS_VIEWS_URL}`]: (body) => ({
            status: 'ok',
            data: { data: { ...adminsView, ...(body as object), id: 22, is_default: false } },
        }),
    });

const membersArgs = {
    schema: membersSchema,
    schemaUrl: undefined,
    dataUrl: MEMBERS_DATA_URL,
    views: membersViews,
    selectable: true,
    search: memberSearch,
    quickFilter: roleChips,
    rowActions: memberActions,
    rowLabel: (row: GridRow) => String(row.column_name),
    onRowClick: fn().mockName('onRowClick'),
};

/**
 * A quick search, role chips and a ⋯ menu on each row. The search and the
 * chip are filters like any other, so a saved view keeps them.
 */
export const QuickSearchChipsAndRowMenu: Story = {
    args: membersArgs,
    parameters: membersAdapter([adminsView]),
};

/** A search typed: after a pause, only the rows whose name or email holds it. */
export const SearchTyped: Story = {
    args: membersArgs,
    parameters: membersAdapter(),
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await canvas.findByText(NAMES[0]);
        await userEvent.type(canvas.getByRole('searchbox', { name: 'Search members' }), firstNameOf(NAMES[1]).toLowerCase());
        await waitFor(() => expect(canvas.queryByText(NAMES[0])).not.toBeInTheDocument());
        await expect(canvas.getByText(NAMES[1])).toBeInTheDocument();
    },
};

/** The Admin chip pressed: only the admins, and the chip says so with aria-pressed. */
export const ChipPressed: Story = {
    args: membersArgs,
    parameters: membersAdapter(),
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await canvas.findByText(NAMES[1]);

        const chip = within(canvas.getByRole('toolbar', { name: 'Role' })).getByRole('button', { name: 'Admin' });

        await userEvent.click(chip);
        await waitFor(() => expect(canvas.queryByText(NAMES[1])).not.toBeInTheDocument());
        await expect(chip).toHaveAttribute('aria-pressed', 'true');
    },
};

/** A row's ⋯ menu open: its items act on that row, and never open it. */
export const RowMenuOpen: Story = {
    args: membersArgs,
    parameters: membersAdapter(),
    play: async ({ canvasElement }) => {
        await userEvent.click(await within(canvasElement).findByRole('button', { name: `Actions for ${NAMES[0]}` }));
        await expect(await within(document.body).findByRole('menu')).toBeInTheDocument();
    },
};

const ROLE_REASON = 'Only an owner can change a role';

/** A member's items when changing the role is not this person's to do. */
const memberActionsWithDisabled = (): RowMenuItem[] => [
    { label: 'Send invite', icon: <Mail />, run: sendInvite },
    { label: 'Change role', icon: <UserCog />, disabled: true, disabledReason: ROLE_REASON, run: changeRole },
    { label: 'Remove', icon: <Trash2 />, destructive: true, run: removeMember },
];

/** A disabled item: in its place and reached by the keyboard, it runs nothing and says why in a tooltip. */
export const RowMenuDisabledItem: Story = {
    args: { ...membersArgs, rowActions: memberActionsWithDisabled },
    parameters: membersAdapter(),
    play: async ({ canvasElement }) => {
        await userEvent.click(await within(canvasElement).findByRole('button', { name: `Actions for ${NAMES[0]}` }));

        const item = await within(document.body).findByRole('menuitem', { name: 'Change role' });

        await userEvent.hover(item);
        await expect(await within(document.body).findByRole('tooltip')).toHaveTextContent(ROLE_REASON);
        await expect(item).toHaveAttribute('aria-disabled', 'true');
    },
};

/** A page that opens on its Admin chip: the first rows are the admins, and All shows the rest. */
export const ChipPressedAtStart: Story = {
    args: { ...membersArgs, initialState: { quickFilter: 'Admin' } },
    parameters: membersAdapter(),
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await canvas.findByText(NAMES[0]);
        await expect(within(canvas.getByRole('toolbar', { name: 'Role' })).getByRole('button', { name: 'Admin' })).toHaveAttribute(
            'aria-pressed',
            'true',
        );
        await expect(canvas.queryByText(NAMES[1])).not.toBeInTheDocument();
    },
};

const PLANS_DATA_URL = '/grids/plans/data';

/** Plans whose price is empty until it is set: the price column says so in muted words. */
const plansSchema: GridSchema = {
    visualization_key: 'grids.plans',
    columns: [
        { field: 'column_id', header: 'Id', type: 'number', pin: 'none', is_row_key: true, is_sortable: true, is_filterable: false, is_hidden: true, meta: {} },
        { field: 'column_name', header: 'Plan', type: 'text', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
        { field: 'column_price', header: 'Price', type: 'number', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: { empty_text: 'No price' } },
        { field: 'column_seats', header: 'Seats', type: 'number', pin: 'none', is_row_key: false, is_sortable: true, is_filterable: true, is_hidden: false, meta: {} },
    ],
    floating_filters: [],
    default_sorts: [],
};

const plans: GridRow[] = [
    { column_id: 1, column_name: 'Starter', column_price: 0, column_seats: 3 },
    { column_id: 2, column_name: 'Team', column_price: 24, column_seats: 25 },
    { column_id: 3, column_name: 'Studio', column_price: null, column_seats: null },
    { column_id: 4, column_name: 'Enterprise', column_price: null, column_seats: 500 },
];

/** A column's `meta.empty_text` in its empty cells; a column without one keeps the em dash, and 0 is a price. */
export const EmptyCellText: Story = {
    args: { schema: plansSchema, schemaUrl: undefined, dataUrl: PLANS_DATA_URL },
    parameters: adapter({ [PLANS_DATA_URL]: pageOf(plans) }),
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(await canvas.findAllByText('No price')).toHaveLength(2);
        await expect(canvas.getByText('—')).toBeInTheDocument();
    },
};

/** A saved view applied: its search is back in the box and its chip is pressed. */
export const SavedViewApplied: Story = {
    args: membersArgs,
    parameters: membersAdapter([{ ...adminsView, is_default: true }]),
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await waitFor(() => expect(canvas.getByTestId('grid-view-picker')).toHaveTextContent('View: Admins'));
        await expect(canvas.getByRole('searchbox', { name: 'Search members' })).toHaveValue(adminsNamed);
        await expect(within(canvas.getByRole('toolbar', { name: 'Role' })).getByRole('button', { name: 'Admin' })).toHaveAttribute(
            'aria-pressed',
            'true',
        );
    },
};

/** The same in the dark theme, with a chip pressed and a row's menu open. */
export const DarkTheme: Story = {
    args: membersArgs,
    parameters: membersAdapter(),
    globals: { theme: 'dark' },
    decorators: [
        (Story) => (
            <div className="flex h-[640px] flex-col bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(within(await canvas.findByRole('toolbar', { name: 'Role' })).getByRole('button', { name: 'Member' }));
        await userEvent.click(await canvas.findByRole('button', { name: `Actions for ${NAMES[1]}` }));
        await expect(await within(document.body).findByRole('menu')).toBeInTheDocument();
    },
};
