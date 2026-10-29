import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { widgetHeightClass } from '../../lib/widgets/heights';
import type * as MetricData from '../../lib/widgets/use-metric-data';
import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';
import { MetricWidget } from './metric-widget';

// vi.fn() wrappers (rather than inline arrow mocks) so tests can assert on
// what the component actually passed the hooks, and override return values
// per test (e.g. a null value, a differing header).
const useVisualizationSchemaMock = vi.fn();
const useMetricDataMock = vi.fn();

vi.mock('@dashworthy/ui-react', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useVisualizationSchema: (...args: unknown[]) =>
        useVisualizationSchemaMock(...args),
}));

vi.mock('../../lib/widgets/use-metric-data', () => ({
    useMetricData: (...args: unknown[]) => useMetricDataMock(...args),
}));



const widget = {
    id: 1,
    widget_id: 1,
    name: null,
    column_span: 4,
    height: 'medium' as const,
    sort_order: 0,
    filter_sets: null,
    sorts: null,
    visibility: null,
    widget: {
        id: 1,
        key: 'metrics.total-tenants',
        name: 'Total Tenants',
        description: '',
        type: 'metric' as const,
        // Tenant-prefixed, which a router-agnostic stored path would not be: a
        // widget that built its url itself would miss these.
        data_url: '/t/acme/metrics/total-tenants/data',
        schema_url: '/t/acme/metrics/total-tenants/schema',
        section: 'admin',
    },
};

beforeEach(() => {
    // Registered only so the "does not fetch a schema" test can assert the
    // widget never calls it — MetricWidget no longer reads a schema.
    useVisualizationSchemaMock.mockReset();
    useMetricDataMock.mockReset().mockReturnValue({
        value: 42,
        status: 'ready',
        refetch: vi.fn(),
    });
});

describe('MetricWidget', () => {
    it('renders the value the schema names', () => {
        render(<MetricWidget widget={widget} filterSets={[]} />);

        expect(screen.getByText('42')).toBeInTheDocument();
    });

    it('titles the frame from the widget definition', () => {
        render(<MetricWidget widget={widget} filterSets={[]} />);

        expect(screen.getByText('Total Tenants')).toBeInTheDocument();
    });

    /*
     | dashboard_widgets.name overrides the widget's own name. That is how a
     | user renames a widget on their dashboard, and it is easy to render the
     | wrong one because both are called "name".
     */
    it('prefers the per-dashboard name when one is set', () => {
        render(
            <MetricWidget
                widget={{ ...widget, name: 'Tenant Count' }}
                filterSets={[]}
            />,
        );

        expect(screen.getByText('Tenant Count')).toBeInTheDocument();
    });

    /*
     | The dispatcher (Task 13) owns floating-filter state and holds the
     | current, effective filter sets — the persisted widget.filter_sets
     | column is read exactly once, by the dispatcher itself. A renderer that
     | reads widget.filter_sets directly would ignore every change the user
     | makes to the floating filter bar. This asserts the hooks receive the
     | request built from the `filterSets` prop, targeted at the data url the
     | server gave the widget, and not the stale persisted column.
     */
    it('sends filterSets — not widget.filter_sets — to the hooks, against the widget route', () => {
        const filterSets: FilterSetPayload[] = [
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [
                    {
                        field: 'name',
                        value: 'Acme',
                        filter_operator: FilterOperator.Equals,
                    },
                ],
            },
        ];
        const widgetWithStalePersistedFilters = {
            ...widget,
            filter_sets: [
                {
                    filter_set_operator: FilterSetOperator.Or,
                    filters: [
                        {
                            field: 'name',
                            value: 'stale',
                            filter_operator: FilterOperator.Equals,
                        },
                    ],
                },
            ],
        };

        render(
            <MetricWidget
                widget={widgetWithStalePersistedFilters}
                filterSets={filterSets}
            />,
        );

        expect(useMetricDataMock).toHaveBeenCalledWith(
            '/t/acme/metrics/total-tenants/data',
            { filter_sets: filterSets },
        );
    });

    /*
     | The metric's value and frame state come entirely from useMetricData; the
     | schema (a value header + floating-filter declarations) is not read here,
     | so fetching it was a wasted request the frame needlessly waited on. The
     | widget must issue no schema request at all.
     */
    it('does not fetch a schema', () => {
        render(<MetricWidget widget={widget} filterSets={[]} />);

        expect(useVisualizationSchemaMock).not.toHaveBeenCalled();
    });

    /*
     | Every widget type shares one card height per setting, so a metric
     | lines up with the metric, chart or grid beside it. The class sits on
     | the whole card, not the body.
     */
    it('renders the card at the shared height for its setting', () => {
        const { container } = render(
            <MetricWidget widget={widget} filterSets={[]} />,
        );

        expect(container.querySelector('[data-slot="card"]')).toHaveClass(
            widgetHeightClass(widget.height),
        );
    });

    /*
     | A widget whose visualization or routes are gone reaches the page with
     | null urls. Run through the real hook, it must ask the server for
     | nothing and fail the way a failed fetch does.
     */
    it('requests nothing and shows its error state when the server gave it no urls', async () => {
        const { useMetricData } = await vi.importActual<typeof MetricData>(
            '../../lib/widgets/use-metric-data',
        );
        useMetricDataMock.mockImplementation(useMetricData);

        const adapter = testAdapter();

        renderWithAdapter(
            <MetricWidget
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
            adapter,
        );

        expect(adapter.request).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent(
            'This widget could not be displayed.',
        );
    });

    it('renders an em dash when the value is null', () => {
        useMetricDataMock.mockReturnValue({
            value: null,
            status: 'ready',
            refetch: vi.fn(),
        });

        render(<MetricWidget widget={widget} filterSets={[]} />);

        expect(screen.getByText('—')).toBeInTheDocument();
    });

    /*
     | A widget's date filters are set in its settings sheet, so its card
     | header holds its title and nothing else: no filter bar beside it.
     */
    it('puts only its title in its card header', () => {
        const { container } = render(
            <MetricWidget widget={widget} filterSets={[]} />,
        );

        const header = container.querySelector<HTMLElement>(
            '[data-slot="card-header"]',
        )!;

        expect(header).toHaveTextContent(/^Total Tenants$/);
        expect(within(header).queryByRole('button')).not.toBeInTheDocument();
    });
});
