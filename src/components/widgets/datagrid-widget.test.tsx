import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { widgetHeightClass } from '../../lib/widgets/heights';
import { renderWithAdapter, testAdapter } from '../../test-support';
import type { GridSchema } from '@dashworthy/ui-react/grid';
import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import { DataGridWidget } from './datagrid-widget';


const managedDataGridMock = vi.fn();
const useVisualizationSchemaMock = vi.fn();

vi.mock('@dashworthy/ui-react/grid', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    ManagedDataGrid: (props: unknown) => managedDataGridMock(props),
}));

vi.mock('@dashworthy/ui-react', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useVisualizationSchema: (url: string | null) =>
        useVisualizationSchemaMock(url),
}));

function column(field: string, isHidden = false) {
    return {
        field,
        header: field,
        type: 'text' as const,
        pin: 'none' as const,
        is_row_key: field === 'id',
        is_sortable: true,
        is_filterable: true,
        is_hidden: isHidden,
        meta: {},
    };
}

const schema: GridSchema = {
    visualization_key: 'admin-tenants',
    columns: [column('id'), column('name'), column('slug', true)],
    floating_filters: [],
    default_sorts: [{ field: 'id', sort_operator: 'asc' as never }],
};

const widget = {
    id: 1,
    widget_id: 1,
    name: null,
    column_span: 6,
    height: 'medium' as const,
    sort_order: 0,
    filter_sets: null,
    sorts: null,
    visibility: null,
    widget: {
        id: 1,
        key: 'grids.admin-tenants',
        name: 'Tenants',
        description: '',
        type: 'datagrid' as const,
        // Tenant-prefixed, which a router-agnostic stored path would not be: a
        // widget that built its url itself would miss these.
        data_url: '/t/acme/grids/admin-tenants/data',
        schema_url: '/t/acme/grids/admin-tenants/schema',
        section: 'admin',
    },
};

beforeEach(() => {
    managedDataGridMock.mockReset().mockReturnValue(<p>grid</p>);
    // As the real hook does, a null url fetches nothing and fails.
    useVisualizationSchemaMock
        .mockReset()
        .mockImplementation((url: string | null) =>
            url === null
                ? { schema: null, status: 'failed' }
                : { schema, status: 'ready' },
        );
});

describe('DataGridWidget', () => {
    /*
     | Pins the exact props ManagedDataGrid is embedded with: `variant`
     | flips a real behavioral switch inside it (embedded vs page chrome),
     | and the data url and schema come from this widget, not some other
     | widget's. The schema is fetched here and pushed, so the grid is never
     | handed a url of its own to fetch it from.
     */
    it('fetches its own schema and embeds ManagedDataGrid with it', () => {
        render(<DataGridWidget widget={widget} filterSets={[]} />);

        expect(useVisualizationSchemaMock).toHaveBeenCalledWith(
            '/t/acme/grids/admin-tenants/schema',
        );
        expect(managedDataGridMock).toHaveBeenCalledWith(
            expect.objectContaining({
                variant: 'embedded',
                dataUrl: '/t/acme/grids/admin-tenants/data',
                schema,
            }),
        );
        expect(managedDataGridMock.mock.calls[0][0]).not.toHaveProperty(
            'schemaUrl',
        );
    });

    /*
     | The invitations grid sits behind the invitations page's step-up. A
     | schema refused for that (423) shows the frame's locked state, not the
     | failure alert, and embeds no grid.
     */
    it('asks for a confirmation when its schema is locked', () => {
        useVisualizationSchemaMock.mockReturnValue({
            schema: null,
            status: 'locked',
        });

        const adapter = testAdapter();
        adapter.confirm.available = true;

        renderWithAdapter(
            <DataGridWidget widget={widget} filterSets={[]} />,
            adapter,
        );

        expect(
            screen.getByText('Confirm your password to see this.'),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Confirm password' }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(managedDataGridMock).not.toHaveBeenCalled();
    });

    /*
     | The grid runs edge to edge in its card, like shadcn's table in a card:
     | the frame drops its body padding and the embedded grid insets its own
     | first and last columns instead.
     */
    it('renders its frame flush so the grid touches the card edges', () => {
        const { container } = render(
            <DataGridWidget widget={widget} filterSets={[]} />,
        );

        const content = container.querySelector('[data-slot="card-content"]')!;

        expect(content).toHaveClass('px-0');
        expect(content).not.toHaveClass('px-6');
        expect(container.querySelector('[data-slot="card"]')).toHaveClass(
            'pb-0',
            'gap-0',
        );
    });

    /*
     | The dispatcher hands every renderer the widget's effective filter sets
     | (saved column filters plus the card header's live date range). The grid
     | must apply them to every data request, not drop them.
     */
    it('hands the grid the widget’s filter sets as its base filters', () => {
        const filterSets = [
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [
                    {
                        field: 'floating_filter_Created At',
                        value: '-7 days',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ],
            },
        ];

        render(<DataGridWidget widget={widget} filterSets={filterSets} />);

        expect(managedDataGridMock).toHaveBeenCalledWith(
            expect.objectContaining({ baseFilterSets: filterSets }),
        );
    });

    it('starts the grid with the widget’s saved sorts and column visibility', () => {
        render(
            <DataGridWidget
                widget={{
                    ...widget,
                    sorts: [{ field: 'name', sort_operator: 'desc' as never }],
                    visibility: [
                        { field: 'name', is_hidden: true },
                        { field: 'slug', is_hidden: false },
                    ],
                }}
                filterSets={[]}
            />,
        );

        const pushed = managedDataGridMock.mock.calls[0][0]
            .schema as GridSchema;
        expect(pushed.default_sorts).toEqual([
            { field: 'name', sort_operator: 'desc' },
        ]);
        expect(pushed.columns.map((c) => [c.field, c.is_hidden])).toEqual([
            ['id', false],
            ['name', true],
            ['slug', false],
        ]);
    });

    it('waits for the schema before mounting the grid', () => {
        useVisualizationSchemaMock.mockReturnValue({
            schema: null,
            status: 'loading',
        });

        render(<DataGridWidget widget={widget} filterSets={[]} />);

        expect(managedDataGridMock).not.toHaveBeenCalled();
    });

    it('shows its error state when the schema fails to load', () => {
        useVisualizationSchemaMock.mockReturnValue({
            schema: null,
            status: 'failed',
        });

        render(<DataGridWidget widget={widget} filterSets={[]} />);

        expect(managedDataGridMock).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent(
            'This widget could not be displayed.',
        );
    });

    it('titles the frame from the widget definition', () => {
        render(<DataGridWidget widget={widget} filterSets={[]} />);

        expect(screen.getByText('Tenants')).toBeInTheDocument();
    });

    /*
     | dashboard_widgets.name overrides the widget's own name — the same
     | per-dashboard rename convention MetricWidget/ChartWidget honor.
     */
    it('prefers the per-dashboard name when one is set', () => {
        render(
            <DataGridWidget
                widget={{ ...widget, name: 'My Tenants' }}
                filterSets={[]}
            />,
        );

        expect(screen.getByText('My Tenants')).toBeInTheDocument();
    });

    /*
     | Every widget type shares one card height per setting, so a datagrid
     | lines up with the metric, chart or grid beside it. The class sits on
     | the whole card, not the body.
     */
    it('renders the card at the shared height for its setting', () => {
        const { container } = render(
            <DataGridWidget widget={widget} filterSets={[]} />,
        );

        expect(container.querySelector('[data-slot="card"]')).toHaveClass(
            widgetHeightClass(widget.height),
        );
    });

    /*
     | A widget whose visualization or routes are gone reaches the page with
     | null urls. The embedded grid is what fetches, so leaving it out is what
     | keeps the widget from requesting anything; the frame then fails the way
     | it does for every other widget.
     */
    it('requests nothing and shows its error state when the server gave it no urls', () => {
        render(
            <DataGridWidget
                widget={{
                    ...widget,
                    widget: {
                        ...widget.widget,
                        data_url: null,
                        schema_url: null,
                    },
                }}
                filterSets={[]}
            />,
        );

        expect(managedDataGridMock).not.toHaveBeenCalled();
        expect(useVisualizationSchemaMock).toHaveBeenCalledWith(null);
        expect(screen.getByRole('alert')).toHaveTextContent(
            'This widget could not be displayed.',
        );
    });

    /*
     | A widget's date filters are set in its settings sheet, so its card
     | header holds its title and nothing else: no filter bar beside it.
     */
    it('puts only its title in its card header', () => {
        const { container } = render(
            <DataGridWidget widget={widget} filterSets={[]} />,
        );

        const header = container.querySelector<HTMLElement>(
            '[data-slot="card-header"]',
        )!;

        expect(header).toHaveTextContent(/^Tenants$/);
        expect(within(header).queryByRole('button')).not.toBeInTheDocument();
    });

    it('drops a saved column filter whose operator the column no longer takes', () => {
        const stale = {
            filter_set_operator: FilterSetOperator.And,
            filters: [
                {
                    field: 'name',
                    value: 3,
                    filter_operator: FilterOperator.GreaterThan,
                },
            ],
        };
        const kept = {
            filter_set_operator: FilterSetOperator.And,
            filters: [
                {
                    field: 'name',
                    value: 'ac',
                    filter_operator: FilterOperator.Contains,
                },
            ],
        };

        render(<DataGridWidget widget={widget} filterSets={[stale, kept]} />);

        expect(managedDataGridMock).toHaveBeenCalledWith(
            expect.objectContaining({ baseFilterSets: [kept] }),
        );
    });
});
