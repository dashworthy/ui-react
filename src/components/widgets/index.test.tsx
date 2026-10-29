import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';
import { ChartWidget } from './chart-widget';
import { DataGridWidget } from './datagrid-widget';
import { MetricWidget } from './metric-widget';
import { WidgetRenderer } from './index';

// Each stand-in renders its own card, so anything the dispatcher put above
// or around a card would be on screen beside it.
function standIn(type: string) {
    return () => (
        <section aria-label={`${type} card`}>
            <p>{type}</p>
        </section>
    );
}

// What a renderer is handed: the widget and its filter sets, nothing else,
// so no filter bar or other header content can reach the card.
const RENDERER_PROPS = ['filterSets', 'widget'];

vi.mock('./metric-widget', () => ({ MetricWidget: vi.fn() }));
vi.mock('./chart-widget', () => ({ ChartWidget: vi.fn() }));
vi.mock('./datagrid-widget', () => ({ DataGridWidget: vi.fn() }));

const renderers = {
    metric: MetricWidget,
    chart: ChartWidget,
    datagrid: DataGridWidget,
} as const;

function widgetOfType(type: 'metric' | 'chart' | 'datagrid') {
    return {
        id: 1,
        widget_id: 1,
        name: null,
        column_span: 6,
        height: 'medium' as const,
        sort_order: 0,
        filter_sets: null as FilterSetPayload[] | null,
        sorts: null,
        visibility: null,
        widget: {
            id: 1,
            key: `k.${type}`,
            name: type,
            description: '',
            type,
            data_url: `/${type}s/x/data`,
            schema_url: `/${type}s/x/schema`,
            section: 'app',
        },
    };
}

function dateRange(value: string): FilterSetPayload {
    return {
        filter_set_operator: FilterSetOperator.And,
        filters: [
            {
                field: 'floating_filter_Created At',
                value,
                filter_operator: FilterOperator.GreaterThanOrEqualTo,
            },
        ],
    };
}

const columnFilter: FilterSetPayload = {
    filter_set_operator: FilterSetOperator.Or,
    filters: [
        {
            field: 'column_Name',
            value: 'ada',
            filter_operator: FilterOperator.Contains,
        },
    ],
};

beforeEach(() => {
    vi.mocked(MetricWidget).mockReset().mockImplementation(standIn('metric'));
    vi.mocked(ChartWidget).mockReset().mockImplementation(standIn('chart'));
    vi.mocked(DataGridWidget)
        .mockReset()
        .mockImplementation(standIn('datagrid'));
});

describe('WidgetRenderer', () => {
    it.each(['metric', 'chart', 'datagrid'] as const)(
        'dispatches a %s to its renderer',
        (type) => {
            render(<WidgetRenderer widget={widgetOfType(type)} />);

            expect(screen.getByText(type)).toBeInTheDocument();
        },
    );

    /*
     | widgets.type is a plain string column with no constraint, deliberately,
     | so a consumer can define their own visualization type. An unknown type
     | must therefore be a normal outcome, not a crash.
     */
    it('renders an alert for a type it does not know', () => {
        const widget = widgetOfType('metric');
        // @ts-expect-error deliberately outside the union
        widget.widget.type = 'sankey';

        render(<WidgetRenderer widget={widget} />);

        expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    /*
     | A widget's date filters are set only in its settings sheet. The
     | dashboard shows no floating filter bar, for any widget type, in the
     | card header or above the card, even when a range is saved.
     */
    it.each(['metric', 'chart', 'datagrid'] as const)(
        'shows a %s with a saved date range as the card alone, with no floating filter bar',
        (type) => {
            const { container } = render(
                <WidgetRenderer
                    widget={{
                        ...widgetOfType(type),
                        filter_sets: [dateRange('2026-07-01')],
                    }}
                />,
            );

            const card = screen.getByRole('region', { name: `${type} card` });

            expect(container.firstElementChild).toBe(card);
            expect(screen.queryByRole('button')).not.toBeInTheDocument();
            expect(
                Object.keys(
                    vi.mocked(renderers[type]).mock.calls.at(-1)?.[0] ?? {},
                ).sort(),
            ).toEqual(RENDERER_PROPS);
        },
    );

    /*
     | A rolling range is resolved to a date on the server, so the renderer,
     | which sends it with its data request, must be handed the saved "-7 days"
     | lower bound untouched, with no bar labelling it.
     */
    it('passes a saved rolling range through to the renderer unchanged, with no bar shown', () => {
        render(
            <WidgetRenderer
                widget={{
                    ...widgetOfType('metric'),
                    filter_sets: [dateRange('-7 days')],
                }}
            />,
        );

        expect(vi.mocked(MetricWidget).mock.calls.at(-1)?.[0]).toEqual(
            expect.objectContaining({ filterSets: [dateRange('-7 days')] }),
        );
        expect(
            screen.queryByRole('button', { name: /last 7 days/i }),
        ).not.toBeInTheDocument();
    });

    /*
     | A grid applies the widget's saved column filters and its saved date
     | range, as saved, to every data request.
     */
    it('hands a grid widget its saved column filters and date range as saved', () => {
        render(
            <WidgetRenderer
                widget={{
                    ...widgetOfType('datagrid'),
                    filter_sets: [columnFilter, dateRange('-7 days')],
                }}
            />,
        );

        const props = vi.mocked(DataGridWidget).mock.calls.at(-1)?.[0];

        expect(props?.filterSets).toEqual([columnFilter, dateRange('-7 days')]);
        expect(Object.keys(props ?? {}).sort()).toEqual(RENDERER_PROPS);
    });

    /*
     | The widget's settings are its filters. Once a saved layout hands the
     | widget new filter sets, the renderer must get them, not the ones the
     | widget had when it mounted.
     */
    it('hands the renderer the widget’s new filter sets once they change', () => {
        const { rerender } = render(
            <WidgetRenderer
                widget={{
                    ...widgetOfType('chart'),
                    filter_sets: [dateRange('-7 days')],
                }}
            />,
        );

        rerender(
            <WidgetRenderer
                widget={{
                    ...widgetOfType('chart'),
                    filter_sets: [dateRange('-30 days')],
                }}
            />,
        );

        expect(vi.mocked(ChartWidget).mock.calls.at(-1)?.[0]).toEqual(
            expect.objectContaining({ filterSets: [dateRange('-30 days')] }),
        );
    });

    it('hands the renderer no filter sets when the widget has none saved', () => {
        render(<WidgetRenderer widget={widgetOfType('metric')} />);

        const props = vi.mocked(MetricWidget).mock.calls.at(-1)?.[0];

        expect(props?.filterSets).toEqual([]);
        expect(Object.keys(props ?? {}).sort()).toEqual(RENDERER_PROPS);
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
});
