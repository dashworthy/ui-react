import { render as renderBare, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adapterWrapper, renderWithAdapter, testAdapter } from '../../test-support';
import { widgetHeightClass } from '../../lib/widgets/heights';
import type * as ChartData from '../../lib/widgets/use-chart-data';
import type * as VisualizationSchema from '@dashworthy/ui-react';
import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';
import { ChartBody, ChartWidget } from './chart-widget';

// jsdom's getBoundingClientRect always returns zero-sized rects, so
// Recharts' ResponsiveContainer measures 0×0 on mount and warns. Stubbing a
// nonzero rect here (scoped to this file, not the shared vitest.setup.ts)
// keeps that console noise out without touching anything outside this task.
vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 320,
    height: 200,
    top: 0,
    left: 0,
    bottom: 200,
    right: 320,
    x: 0,
    y: 0,
    toJSON: () => {},
} as DOMRect);

// vi.fn() wrappers (rather than inline arrow mocks) so tests can assert on
// what the component actually passed the hooks, mirroring metric-widget.test.tsx.
const useVisualizationSchemaMock = vi.fn();
const useChartDataMock = vi.fn();

vi.mock('@dashworthy/ui-react', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useVisualizationSchema: (...args: unknown[]) =>
        useVisualizationSchemaMock(...args),
}));

vi.mock('../../lib/widgets/use-chart-data', () => ({
    useChartData: (...args: unknown[]) => useChartDataMock(...args),
}));


// The host's timezone, as the adapter hands it to the widget; unset is the browser's own.
const page: { props: { timezone?: string } } = { props: {} };

/** Renders under a test adapter carrying the page's timezone at the moment of the render. */
const render = (...[ui, options]: Parameters<typeof renderBare>) =>
    renderBare(ui, {
        wrapper: adapterWrapper(
            testAdapter({
                timezone:
                    page.props.timezone ??
                    Intl.DateTimeFormat().resolvedOptions().timeZone,
            }),
        ),
        ...options,
    });


const schema = {
    visualization_key: 'charts.signups-over-times',
    label: { field: 'label_Date', header: 'Date', meta: {} },
    datasets: [
        {
            field: 'dataset_Signups',
            header: 'Signups',
            type: 'line' as const,
            meta: {},
        },
    ],
    floating_filters: [],
};

const rows = [
    { label_Date: '2026-10-03', dataset_Signups: 7 },
    { label_Date: '2026-10-04', dataset_Signups: 4 },
];

const widget = {
    id: 1,
    widget_id: 1,
    name: null,
    column_span: 12,
    height: 'medium' as const,
    sort_order: 0,
    filter_sets: null,
    sorts: null,
    visibility: null,
    widget: {
        id: 1,
        key: 'charts.signups-over-times',
        name: 'Signups Over Time',
        description: '',
        type: 'chart' as const,
        // Tenant-prefixed, which a router-agnostic stored path would not be: a
        // widget that built its url itself would miss these.
        data_url: '/t/acme/charts/signups-over-times/data',
        schema_url: '/t/acme/charts/signups-over-times/schema',
        section: 'admin',
    },
};

/**
 * The x axis tick labels as read. Labels render in their own layer, and
 * jsdom measures every word as 320px wide, so Recharts wraps each word of a
 * label into its own tspan.
 */
function tickLabels(container: HTMLElement): string[] {
    return [
        ...container.querySelectorAll('.recharts-xAxis-tick-labels text'),
    ].map((text) =>
        [...text.querySelectorAll('tspan')]
            .map((tspan) => tspan.textContent)
            .join(' '),
    );
}

beforeEach(() => {
    useVisualizationSchemaMock.mockReset().mockReturnValue({
        schema,
        status: 'ready',
    });
    useChartDataMock.mockReset().mockReturnValue({
        rows: [{ label_Date: '2026-01-01', dataset_Signups: 7 }],
        status: 'ready',
        refetch: vi.fn(),
    });
    page.props = { timezone: 'UTC' };
});

const machineTimeZone = process.env.TZ;

afterEach(() => {
    vi.useRealTimers();

    if (machineTimeZone === undefined) {
        delete process.env.TZ;
    } else {
        process.env.TZ = machineTimeZone;
    }
});

/** Filter sets holding one floating date filter's bounds. */
function dateFilterSets(
    bounds: { value: string; filter_operator: FilterOperator }[],
    field: string = 'floating_filter_Created At',
): FilterSetPayload[] {
    return [
        {
            filter_set_operator: FilterSetOperator.And,
            filters: bounds.map((bound) => ({ field, ...bound })),
        },
    ];
}

/**
 * 21:00 on Oct 6 for a viewer in New York, while the app (in UTC) is
 * already on Oct 7: the hours each evening when the two days differ.
 */
function viewNewYorkEveningOfOct6(): void {
    process.env.TZ = 'America/New_York';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-07T01:00:00Z'));
}

function chartRows(...days: string[]): void {
    useChartDataMock.mockReturnValue({
        rows: days.map((day) => ({ label_Date: day, dataset_Signups: 3 })),
        status: 'ready',
        refetch: vi.fn(),
    });
}

describe('ChartBody', () => {
    it('renders a cartesian chart without error', () => {
        render(
            <ChartBody
                schema={schema}
                rows={[{ label_Date: '2026-01-01', dataset_Signups: 7 }]}
            />,
        );

        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    /*
     | The chart ran off the bottom of its card: shadcn's ChartContainer is
     | `aspect-video` by default, so its height followed the widget's WIDTH
     | (a 600px-wide widget drew a 338px-tall chart into a shorter body) and
     | the legend and x axis were clipped. It must fill the body's height
     | instead, which Recharts' ResponsiveContainer then measures, for every
     | chart family.
     */
    it.each([
        ['cartesian', 'line'],
        ['radial', 'pie'],
        ['radar', 'radar'],
    ] as const)(
        'sizes a %s chart to the body rather than to its width',
        (_family, type) => {
            const { container } = render(
                <ChartBody
                    schema={{
                        ...schema,
                        datasets: [{ ...schema.datasets[0], type }],
                    }}
                    rows={[{ label_Date: '2026-01-01', dataset_Signups: 7 }]}
                />,
            );

            const chart = container.querySelector('[data-slot="chart"]')!;

            expect(chart).toHaveClass(
                'aspect-auto',
                'h-full',
                'min-h-0',
                'w-full',
            );
            expect(chart).not.toHaveClass('aspect-video');
        },
    );

    /*
     | Recharts cannot compose a Pie with a Line, so a chart declaring both is
     | an author error. Catching it here means the widget shows its error state
     | rather than throwing partway through a render.
     */
    it('shows the error state for a chart mixing families', () => {
        render(
            <ChartBody
                schema={{
                    ...schema,
                    datasets: [
                        { ...schema.datasets[0], type: 'pie' as const },
                        { ...schema.datasets[0], type: 'line' as const },
                    ],
                }}
                rows={[]}
            />,
        );

        expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    /*
     | Server fields are `prefix_Header` (e.g. `dataset_New Signups`). Used
     | verbatim as a CSS custom-property key, a multi-word header emits an
     | invalid `--color-dataset_New Signups` with an empty computed value, so
     | `var(--color-...)` on the mark resolves to nothing and the mark loses
     | its theme colour. This pins the fix: the config key/CSS variable are
     | slugified, and the mark's `var()` reference uses the same slug.
     */
    it('emits a valid CSS variable name for a multi-word dataset header, and the mark references the same name', () => {
        const multiWordSchema = {
            ...schema,
            datasets: [
                {
                    field: 'dataset_New Signups',
                    header: 'New Signups',
                    type: 'line' as const,
                    meta: {},
                },
            ],
        };

        const { container } = render(
            <ChartBody
                schema={multiWordSchema}
                rows={[{ label_Date: '2026-01-01', 'dataset_New Signups': 7 }]}
            />,
        );

        const styleTag = container.querySelector('style');
        expect(styleTag?.innerHTML).toContain('--color-dataset-new-signups:');
        expect(styleTag?.innerHTML).not.toContain('dataset_New Signups');

        expect(container.innerHTML).toContain(
            'var(--color-dataset-new-signups)',
        );
        expect(container.innerHTML).not.toContain(
            'var(--color-dataset_New Signups)',
        );
    });

    /*
     | Slugifying the config key (above) broke the legend: shadcn's
     | ChartLegendContent keys its ChartConfig lookup off the payload's raw
     | `dataKey`, which is the un-slugified server field, so it missed the
     | config entry and rendered no label at all. Each mark now also carries
     | `name={chartConfigKey(...)}`, and the legend is told to read that via
     | `nameKey="value"` — this pins the human header showing up, for both a
     | single-word header and a multi-word one (the case that motivated the
     | slugify fix in the first place). The legend only appears with more
     | than one series, so the chart has two.
     */
    it('shows the dataset header in the legend, not the raw field or nothing', () => {
        const { container } = render(
            <ChartBody
                schema={{
                    ...schema,
                    datasets: [
                        schema.datasets[0],
                        {
                            field: 'dataset_New Signups',
                            header: 'New Signups',
                            type: 'line' as const,
                            meta: {},
                        },
                    ],
                }}
                rows={[
                    {
                        label_Date: '2026-01-01',
                        dataset_Signups: 7,
                        'dataset_New Signups': 3,
                    },
                ]}
            />,
        );

        expect(screen.getByText('Signups')).toBeInTheDocument();
        expect(screen.getByText('New Signups')).toBeInTheDocument();
        expect(container.innerHTML).not.toContain('dataset_Signups<');
    });

    /*
     | A legend naming the only series repeats the card title and steals
     | height from the chart, so a single-series chart has none.
     */
    it.each(['line', 'area', 'bar', 'radar'] as const)(
        'shows no legend for a single-series %s chart',
        (type) => {
            const { container } = render(
                <ChartBody
                    schema={{
                        ...schema,
                        datasets: [{ ...schema.datasets[0], type }],
                    }}
                    rows={rows}
                />,
            );

            expect(
                container.querySelector('.recharts-legend-wrapper'),
            ).not.toBeInTheDocument();
            expect(screen.queryByText('Signups')).not.toBeInTheDocument();
        },
    );

    it.each(['line', 'area', 'bar', 'radar'] as const)(
        'shows a legend for a %s chart with more than one series',
        (type) => {
            render(
                <ChartBody
                    schema={{
                        ...schema,
                        datasets: [
                            { ...schema.datasets[0], type },
                            {
                                field: 'dataset_Invites',
                                header: 'Invites',
                                type,
                                meta: {},
                            },
                        ],
                    }}
                    rows={rows.map((row) => ({ ...row, dataset_Invites: 2 }))}
                />,
            );

            expect(screen.getByText('Signups')).toBeInTheDocument();
            expect(screen.getByText('Invites')).toBeInTheDocument();
        },
    );

    /*
     | The legend of a pie names its slices, not its one dataset: every
     | slice used to read as the dataset header.
     */
    it.each(['pie', 'doughnut'] as const)(
        'names each slice of a %s chart in its legend',
        (type) => {
            render(
                <ChartBody
                    schema={{
                        ...schema,
                        label: {
                            field: 'label_Plan',
                            header: 'Plan',
                            meta: {},
                        },
                        datasets: [{ ...schema.datasets[0], type }],
                    }}
                    rows={[
                        { label_Plan: 'Pro', dataset_Signups: 7 },
                        { label_Plan: 'Free Tier', dataset_Signups: 3 },
                    ]}
                />,
            );

            expect(screen.getByText('Pro')).toBeInTheDocument();
            expect(screen.getByText('Free Tier')).toBeInTheDocument();
            expect(screen.queryByText('Signups')).not.toBeInTheDocument();
        },
    );

    /*
     | Values are read from the tooltip, so no chart draws a value axis:
     | no y axis on a cartesian chart, no radius axis on a radar.
     */
    it.each(['line', 'area', 'bar', 'scatter', 'bubble'] as const)(
        'draws no y axis on a %s chart',
        (type) => {
            const { container } = render(
                <ChartBody
                    schema={{
                        ...schema,
                        datasets: [{ ...schema.datasets[0], type }],
                    }}
                    rows={rows}
                />,
            );

            // The grid is laid out against the value scale, so it proves
            // the plot was drawn and the y axis is missing by design.
            expect(
                container.querySelector('.recharts-cartesian-grid-horizontal'),
            ).toBeInTheDocument();
            expect(
                container.querySelector('.recharts-yAxis'),
            ).not.toBeInTheDocument();
        },
    );

    it('draws no radius axis on a radar chart', () => {
        const { container } = render(
            <ChartBody
                schema={{
                    ...schema,
                    datasets: [{ ...schema.datasets[0], type: 'radar' }],
                }}
                rows={rows}
            />,
        );

        expect(
            container.querySelector('.recharts-polar-grid'),
        ).toBeInTheDocument();
        expect(
            container.querySelector('.recharts-polar-radius-axis'),
        ).not.toBeInTheDocument();
    });

    /*
     | The x axis is labels only: no axis line, no tick marks, and a date
     | label shortened to month and day so neighbouring ticks don't crowd.
     | Both labels fit, so both are shown: Recharts' own minTickGap used to
     | drop one (a chart's busiest day, once) though there was room for it.
     */
    it('draws a bare x axis with short date labels, every one that fits', () => {
        const { container } = render(<ChartBody schema={schema} rows={rows} />);
        const xAxis = container.querySelector('.recharts-xAxis')!;

        expect(
            xAxis.querySelector('.recharts-cartesian-axis-line'),
        ).not.toBeInTheDocument();
        expect(
            xAxis.querySelector('.recharts-cartesian-axis-tick-line'),
        ).not.toBeInTheDocument();
        expect(tickLabels(container)).toEqual(['Oct 3', 'Oct 4']);
    });

    /*
     | When the labels do not all fit, they sit at one regular interval
     | from the first day to the last, rather than wherever Recharts found
     | room. 29 days in the 296px plot leave 10px a day: one label every
     | two weeks.
     */
    it('labels a crowded axis at a regular interval from the first day to the last', () => {
        const days = Array.from({ length: 29 }, (_, index) => ({
            label_Date: `2026-09-${String(index + 1).padStart(2, '0')}`,
            dataset_Signups: index,
        }));

        const { container } = render(<ChartBody schema={schema} rows={days} />);

        expect(tickLabels(container)).toEqual(['Sep 1', 'Sep 15', 'Sep 29']);
    });

    /*
     | The first and last labels are centred on the plot's edge points, so
     | without padding half of "Sep 1" hung past the card's left edge and was
     | clipped. Each edge label's centre sits at least half its width in.
     */
    it('keeps the first and last labels whole inside the chart', () => {
        const days = Array.from({ length: 29 }, (_, index) => ({
            label_Date: `2026-09-${String(index + 1).padStart(2, '0')}`,
            dataset_Signups: index,
        }));

        const { container } = render(<ChartBody schema={schema} rows={days} />);
        const xs = [
            ...container.querySelectorAll('.recharts-xAxis-tick-labels text'),
        ].map((tick) => Number(tick.getAttribute('x')));
        const width = Number(
            container.querySelector('.recharts-surface')!.getAttribute('width'),
        );
        const halfLabel = ('Sep 15'.length * 7) / 2;

        expect(xs[0]).toBeGreaterThanOrEqual(halfLabel);
        expect(width - xs[xs.length - 1]).toBeGreaterThanOrEqual(halfLabel);
    });

    /*
     | A chart only gets the days that have rows, and its x axis is a
     | category axis, so a day without rows vanished from it. Each missing
     | day is drawn as a 0.
     */
    it('draws a missing day as a zero point on the axis', () => {
        const { container } = render(
            <ChartBody
                schema={schema}
                rows={[
                    { label_Date: '2026-10-01', dataset_Signups: 2 },
                    { label_Date: '2026-10-04', dataset_Signups: 5 },
                ]}
            />,
        );

        expect(tickLabels(container)).toEqual([
            'Oct 1',
            'Oct 2',
            'Oct 3',
            'Oct 4',
        ]);
    });

    it('fills days across the date range it is given', () => {
        const { container } = render(
            <ChartBody
                schema={schema}
                rows={[{ label_Date: '2026-10-02', dataset_Signups: 2 }]}
                dayRange={{ from: '2026-10-01', to: '2026-10-03' }}
            />,
        );

        expect(tickLabels(container)).toEqual(['Oct 1', 'Oct 2', 'Oct 3']);
    });

    /*
     | Several areas stack, as in shadcn's interactive area chart: the second
     | series is drawn on top of the first rather than over it, so two equal
     | series draw two different curves. The legend two series bring would
     | measure as tall as the whole chart in jsdom and leave no room to draw
     | in, so it measures a line high here.
     */
    it('stacks several area series', () => {
        const chartRect = Element.prototype.getBoundingClientRect.call(
            document.body,
        );

        vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(
            function (this: Element) {
                return this.classList.contains('recharts-legend-wrapper')
                    ? ({ ...chartRect, height: 20, bottom: 20 } as DOMRect)
                    : chartRect;
            },
        );

        const { container } = render(
            <ChartBody
                schema={{
                    ...schema,
                    datasets: [
                        { field: 'a', header: 'A', type: 'area', meta: {} },
                        { field: 'b', header: 'B', type: 'area', meta: {} },
                    ],
                }}
                rows={[
                    { label_Date: '2026-10-03', a: 2, b: 2 },
                    { label_Date: '2026-10-04', a: 2, b: 2 },
                ]}
            />,
        );

        const curves = [
            ...container.querySelectorAll('.recharts-area-curve'),
        ].map((curve) => curve.getAttribute('d'));

        vi.mocked(Element.prototype.getBoundingClientRect).mockReturnValue(
            chartRect,
        );

        expect(curves).toHaveLength(2);
        expect(curves[0]).not.toBe(curves[1]);
    });

    it('draws only horizontal grid lines', () => {
        const { container } = render(<ChartBody schema={schema} rows={rows} />);

        expect(
            container.querySelector('.recharts-cartesian-grid-horizontal'),
        ).toBeInTheDocument();
        expect(
            container.querySelector('.recharts-cartesian-grid-vertical'),
        ).not.toBeInTheDocument();
    });

    /*
     | An area fades from its colour to transparent. The gradient id is
     | unique per chart: two widgets on one page must not share one.
     */
    it('fills an area with a gradient of its own colour, unique to the chart', () => {
        const areaSchema = {
            ...schema,
            datasets: [{ ...schema.datasets[0], type: 'area' as const }],
        };
        const { container } = render(
            <>
                <ChartBody schema={areaSchema} rows={rows} />
                <ChartBody schema={areaSchema} rows={rows} />
            </>,
        );

        const gradients = [...container.querySelectorAll('linearGradient')];

        expect(gradients).toHaveLength(2);
        expect(new Set(gradients.map((g) => g.id)).size).toBe(2);
        expect(gradients[0].innerHTML).toContain(
            'var(--color-dataset-signups)',
        );
        expect(
            container.querySelector(
                `.recharts-area-area[fill="url(#${gradients[0].id})"]`,
            ),
        ).toBeInTheDocument();
    });

    /*
     | `dataset_New Signups` and `dataset_New-Signups` both slugify to
     | `dataset-new-signups`, so their ChartConfig entries collide.
     | Object.fromEntries keeps the last duplicate key, so this pins that
     | behaviour as deterministic rather than leaving it merely observed —
     | if a future change made the collision non-deterministic (e.g. by
     | switching to a Map built via forEach with an early return), this
     | would catch it.
     */
    it('resolves a config-key collision deterministically, to the later dataset', () => {
        const collidingSchema = {
            ...schema,
            datasets: [
                {
                    field: 'dataset_New Signups',
                    header: 'First',
                    type: 'line' as const,
                    meta: {},
                },
                {
                    field: 'dataset_New-Signups',
                    header: 'Second',
                    type: 'line' as const,
                    meta: {},
                },
            ],
        };

        const { container } = render(
            <ChartBody
                schema={collidingSchema}
                rows={[
                    {
                        label_Date: '2026-01-01',
                        'dataset_New Signups': 1,
                        'dataset_New-Signups': 2,
                    },
                ]}
            />,
        );

        // ChartContainer emits one block for light mode and one for `.dark`,
        // each with the same declarations — so a single logical config entry
        // appears twice here. What this pins is that BOTH occurrences agree:
        // there is no lingering `--chart-1` (the first, overwritten dataset's
        // colour) anywhere in the stylesheet for this key.
        const styleTag = container.querySelector('style');
        const declarations = (styleTag?.innerHTML.match(
            /--color-dataset-new-signups:[^;]*/g,
        ) ?? []) as string[];

        expect(declarations).toHaveLength(2);
        expect(declarations.every((d) => d.includes('--chart-2'))).toBe(true);
        expect(declarations.some((d) => d.includes('--chart-1'))).toBe(false);

        // Both marks resolve to the one surviving config entry, so the
        // legend shows two "Second" entries rather than one "First" and one
        // "Second" — the collision isn't just a colour overwrite, it merges
        // both series' identity in the legend and tooltip too.
        expect(screen.getAllByText('Second')).toHaveLength(2);
        expect(screen.queryByText('First')).not.toBeInTheDocument();
    });
});

describe('ChartWidget', () => {
    it('renders inside its frame', () => {
        render(<ChartWidget widget={widget} filterSets={[]} />);

        expect(screen.getByText('Signups Over Time')).toBeInTheDocument();
    });

    /*
     | dashboard_widgets.name overrides the widget's own name — the same
     | override the metric renderer honours (see metric-widget.test.tsx). Easy
     | to render the wrong one because both are called "name".
     */
    it('prefers the per-dashboard name when one is set', () => {
        render(
            <ChartWidget
                widget={{ ...widget, name: 'Signups (Renamed)' }}
                filterSets={[]}
            />,
        );

        expect(screen.getByText('Signups (Renamed)')).toBeInTheDocument();
    });

    /*
     | The dispatcher (Task 13) owns floating-filter state and holds the
     | current, effective filter sets — the persisted widget.filter_sets
     | column is read exactly once, by the dispatcher itself. A renderer that
     | reads widget.filter_sets directly would ignore every change the user
     | makes to the floating filter bar. This asserts the hooks receive the
     | request built from the `filterSets` prop, targeted at the urls the
     | server gave the widget, and not the stale persisted column —
     | widget.filter_sets below is deliberately different and non-empty so
     | reading it instead would be caught.
     */
    it('sends filterSets — not widget.filter_sets — to the hooks, against the widget route', () => {
        const filterSets: FilterSetPayload[] = [
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [
                    {
                        field: 'plan',
                        value: 'pro',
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
                            field: 'plan',
                            value: 'stale',
                            filter_operator: FilterOperator.Equals,
                        },
                    ],
                },
            ],
        };

        render(
            <ChartWidget
                widget={widgetWithStalePersistedFilters}
                filterSets={filterSets}
            />,
        );

        expect(useVisualizationSchemaMock).toHaveBeenCalledWith(
            '/t/acme/charts/signups-over-times/schema',
        );
        expect(useChartDataMock).toHaveBeenCalledWith(
            '/t/acme/charts/signups-over-times/data',
            { filter_sets: filterSets },
        );
    });

    /*
     | A widget filtered to "Last 3 days" draws all three days, today
     | included, even when only one has rows.
     */
    it('fills days across its rolling date range, ending today', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-07T09:00:00Z'));
        chartRows('2026-10-06');

        const { container } = render(
            <ChartWidget
                widget={widget}
                filterSets={dateFilterSets([
                    {
                        value: '-3 days',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ])}
            />,
        );

        expect(tickLabels(container)).toEqual(['Oct 5', 'Oct 6', 'Oct 7']);
    });

    /*
     | The server resolves "-3 days" from its own today (Oct 7 in UTC) and
     | sends Oct 5 to Oct 7. Counted from the viewer's Oct 6 instead, the
     | chart drew an Oct 4 the server never queried, as a 0, and kept Oct 7
     | past the end: four points for three days.
     */
    it("counts a rolling range from the app's today, not the viewer's", () => {
        viewNewYorkEveningOfOct6();
        chartRows('2026-10-07');

        const { container } = render(
            <ChartWidget
                widget={widget}
                filterSets={dateFilterSets([
                    {
                        value: '-3 days',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ])}
            />,
        );

        expect(tickLabels(container)).toEqual(['Oct 5', 'Oct 6', 'Oct 7']);
    });

    it("runs a range with only a start to the app's today", () => {
        viewNewYorkEveningOfOct6();
        chartRows('2026-10-05');

        const { container } = render(
            <ChartWidget
                widget={widget}
                filterSets={dateFilterSets([
                    {
                        value: '2026-10-05',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ])}
            />,
        );

        expect(tickLabels(container)).toEqual(['Oct 5', 'Oct 6', 'Oct 7']);
    });

    /*
     | "Today" is read on every render, not once at mount, so a dashboard
     | left open past midnight moves its range on with the next render.
     */
    it("moves its rolling range on once the app's day changes", () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-06T23:00:00Z'));
        chartRows('2026-10-05');
        const filterSets = dateFilterSets([
            {
                value: '-2 days',
                filter_operator: FilterOperator.GreaterThanOrEqualTo,
            },
        ]);

        const { container, rerender } = render(
            <ChartWidget widget={widget} filterSets={filterSets} />,
        );

        expect(tickLabels(container)).toEqual(['Oct 5', 'Oct 6']);

        vi.setSystemTime(new Date('2026-10-07T01:00:00Z'));
        chartRows('2026-10-06');
        rerender(<ChartWidget widget={widget} filterSets={filterSets} />);

        expect(tickLabels(container)).toEqual(['Oct 6', 'Oct 7']);
    });

    /*
     | With two date filters, the one named like the chart's label sets the
     | span: here the label is "Date", so the "Created At" range, saved
     | first, is not the axis'.
     */
    it("spans the date filter named like the chart's label", () => {
        chartRows('2026-09-02');

        const { container } = render(
            <ChartWidget
                widget={widget}
                filterSets={[
                    ...dateFilterSets([
                        {
                            value: '2026-01-01',
                            filter_operator:
                                FilterOperator.GreaterThanOrEqualTo,
                        },
                        {
                            value: '2026-01-31',
                            filter_operator: FilterOperator.LessThanOrEqualTo,
                        },
                    ]),
                    ...dateFilterSets(
                        [
                            {
                                value: '2026-09-01',
                                filter_operator:
                                    FilterOperator.GreaterThanOrEqualTo,
                            },
                            {
                                value: '2026-09-03',
                                filter_operator:
                                    FilterOperator.LessThanOrEqualTo,
                            },
                        ],
                        'floating_filter_Date',
                    ),
                ]}
            />,
        );

        expect(tickLabels(container)).toEqual(['Sep 1', 'Sep 2', 'Sep 3']);
    });

    /*
     | Every widget type shares one card height per setting, so a chart
     | lines up with the metric, chart or grid beside it. The class sits on
     | the whole card, not the body.
     */
    it('renders the card at the shared height for its setting', () => {
        const { container } = render(
            <ChartWidget widget={widget} filterSets={[]} />,
        );

        expect(container.querySelector('[data-slot="card"]')).toHaveClass(
            widgetHeightClass(widget.height),
        );
    });

    /*
     | A widget whose visualization or routes are gone reaches the page with
     | null urls. Run through the real hooks, it must ask the server for
     | nothing — neither schema nor data — and fail the way a failed fetch
     | does.
     */
    it('requests nothing and shows its error state when the server gave it no urls', async () => {
        const [{ useVisualizationSchema }, { useChartData }] =
            await Promise.all([
                vi.importActual<typeof VisualizationSchema>(
                    '@dashworthy/ui-react',
                ),
                vi.importActual<typeof ChartData>(
                    '../../lib/widgets/use-chart-data',
                ),
            ]);
        useVisualizationSchemaMock.mockImplementation(useVisualizationSchema);
        useChartDataMock.mockImplementation(useChartData);

        const adapter = testAdapter();

        renderWithAdapter(
            <ChartWidget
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

    /*
     | A widget's date filters are set in its settings sheet, so its card
     | header holds its title and nothing else: no filter bar beside it.
     */
    it('puts only its title in its card header', () => {
        const { container } = render(
            <ChartWidget widget={widget} filterSets={[]} />,
        );

        const header = container.querySelector<HTMLElement>(
            '[data-slot="card-header"]',
        )!;

        expect(header).toHaveTextContent(/^Signups Over Time$/);
        expect(within(header).queryByRole('button')).not.toBeInTheDocument();
    });
});
