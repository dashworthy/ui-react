import type { Meta, StoryObj } from '@storybook/react-vite';
import { FilterOperator, FilterSetOperator, SortOperator } from '../../headless';
import { fn } from 'storybook/test';

import type { RequestOutcome } from '../../adapter';
import type { DatagridView, DatagridViewRoutes } from '../../lib/grid/datagrid-views';
import type { GridDataResponse, GridRequestBody, GridRow, GridSchema } from '../../lib/grid/types';
import type { FakeAdapterParameters } from '../../../.storybook/fake-adapter';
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

const NAMES = ['Ada Lovelace', 'Alan Turing', 'Grace Hopper', 'Katherine Johnson', 'Linus Torvalds', 'Margaret Hamilton', 'Tim Berners-Lee', 'Barbara Liskov', 'Edsger Dijkstra', 'Donald Knuth'];
const ROLES = ['Owner', 'Admin', 'Member'];

const users: GridRow[] = Array.from({ length: 64 }, (_, index) => {
    const name = NAMES[index % NAMES.length];

    return {
        column_id: index + 1,
        column_name: name,
        column_email: `${name.split(' ')[0].toLowerCase()}${index + 1}@example.com`,
        column_role: ROLES[index % ROLES.length],
        column_logins: (index * 37) % 211,
    };
});

/** Answers a data request the way the server would: sorted by the first sort, then one page. */
function pageOf(rows: GridRow[]) {
    return (body: object | undefined): RequestOutcome<GridDataResponse> => {
        const { page = 1, per_page = 25, sorts = [] } = (body ?? {}) as Partial<GridRequestBody>;
        const sorted = [...rows];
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
                total: rows.length,
                last_page: Math.max(1, Math.ceil(rows.length / per_page)),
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

export const Empty: Story = {
    parameters: adapter({ [DATA_URL]: pageOf([]) }),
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
                        name: 'Active admins or Adas',
                        filter_sets: [
                            {
                                filter_set_operator: FilterSetOperator.Or,
                                filters: [
                                    { field: 'column_role', value: 'Admin', filter_operator: FilterOperator.Contains },
                                    { field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains },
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
    ['Ada Lovelace', 'Owner', 'Active'],
    ['Alan Turing', 'Admin', 'Invited'],
    ['Grace Hopper', 'Member', 'Suspended'],
    ['Katherine Johnson', 'Guest', 'Active'],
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
