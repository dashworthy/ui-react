import { useCallback, useId, useMemo, useState } from 'react';
import { useUiAdapter } from '../../adapter';
import type { JSX } from 'react';
import {
    Area,
    Bar,
    CartesianGrid,
    Cell,
    ComposedChart,
    Line,
    Pie,
    PieChart,
    PolarAngleAxis,
    PolarGrid,
    Radar,
    RadarChart,
    Scatter,
    XAxis,
    YAxis,
    ZAxis,
} from 'recharts';
import { WidgetFrame } from './widget-frame';
import { chartConfigKey } from '../../lib/widgets/chart-config-key';
import {
    formatAxisLabel,
    formatTooltipLabel,
} from '../../lib/widgets/chart-labels';
import {
    estimateLabelWidth,
    evenTickIndices,
    MIN_TICK_GAP,
} from '../../lib/widgets/chart-ticks';
import { chartFamilyFor } from '../../lib/widgets/dataset-series';
import type {
    ChartDatasetSchema,
    ChartSchema,
    DashboardWidget,
} from '../../lib/widgets/types';
import { useChartData } from '../../lib/widgets/use-chart-data';
import type { DayRange } from '../../index';
import type { ChartConfig } from '../../index';
import { useVisualizationSchema } from '../../index';
import {
    dayRangeFromFilterSets,
    fillMissingDays,
    isCalendarDay,
    todayIn,
} from '../../index';
import { worst } from '../../index';
import {
    ChartContainer,
    ChartLegend,
    ChartLegendContent,
    ChartTooltip,
    ChartTooltipContent,
} from '../../index';
import { Alert, AlertDescription, AlertTitle } from '../../index';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';

type WidgetProps = {
    widget: DashboardWidget;
    filterSets: FilterSetPayload[];
};
type BodyProps = { schema: ChartSchema; rows: Record<string, unknown>[] };

/**
 * Areas share one stack, as in shadcn's interactive area chart: a second
 * series is drawn on top of the first rather than over it.
 */
const AREA_STACK = 'areas';

/**
 * Builds shadcn's ChartConfig from the schema's datasets, one entry per
 * dataset field, cycling through the theme's five --chart-N CSS variables.
 * ChartContainer turns this into `--color-<key>` custom properties, which is
 * what lets marks reference `var(--color-<key>)` instead of a literal hex
 * that would ignore dark mode.
 *
 * The config key is `chartConfigKey(dataset.field)`, not the raw field:
 * server fields are `prefix_Header` (e.g. `dataset_New Signups`), and a
 * multi-word header used verbatim would emit an invalid CSS custom-property
 * name. Marks must build their `var(--color-...)` reference with the same
 * slug — see `cartesianMarks` and the radial/radar bodies below.
 *
 * Two datasets whose fields slugify to the same key collide here — the
 * later dataset's config entry silently overwrites the earlier one's, since
 * `Object.fromEntries` keeps the last duplicate key. Because every mark
 * looks its own `name`/colour up by this same slug, a collision does not
 * just overwrite a colour: both marks resolve to the surviving config
 * entry, so the legend and tooltip show the later dataset's label twice
 * rather than each dataset's own. No visualization defines two datasets
 * that collide under this slug today.
 */
function buildChartConfig(datasets: ChartDatasetSchema[]): ChartConfig {
    return Object.fromEntries(
        datasets.map((dataset, index) => [
            chartConfigKey(dataset.field),
            { label: dataset.header, color: `var(--chart-${(index % 5) + 1})` },
        ]),
    );
}

/**
 * Returns the Recharts mark(s) for one cartesian dataset. This is a plain
 * function returning elements — not a wrapper component — because Recharts
 * inspects its children by element type (Line, Bar, Scatter, ...) to decide
 * what to draw; a custom component in between would hide the real type and
 * Recharts would silently render nothing for it. Bubble returns two elements
 * (Scatter and its ZAxis) for the same reason arrays, not fragments, carry
 * them: findAllByType flattens arrays but does not look inside fragments.
 *
 * Each mark also gets `name={chartConfigKey(dataset.field)}` alongside its
 * (unchanged, raw) `dataKey`. Recharts computes every legend/tooltip payload
 * entry's displayed name via `getTooltipNameProp(name, dataKey)` — `name` if
 * given, else the raw `dataKey` — so without it, the legend/tooltip would key
 * their `ChartConfig` lookup off the raw server field again and miss the
 * slugified config entry, exactly the way they did before this existed. See
 * `chartConfigKey` and `ChartLegendContent`'s `nameKey="value"` below for the
 * other half of this: the legend payload has no `name` field, only `value`
 * (which is what `getTooltipNameProp` populates), so it needs telling to read
 * that instead of its default `dataKey`.
 *
 * The marks follow shadcn's chart style: lines are smooth 2px strokes
 * without dots, and bars have rounded corners. Areas follow shadcn's
 * interactive area chart: a 1px stroke in the series colour over the
 * gradient `areaGradient` defines under `fillId` (at Recharts' default
 * opacity, as the example draws it), stacked with any other areas. Lines
 * and areas are `monotone` rather than shadcn's `natural`, which can
 * overshoot below zero between spiky points.
 */
function cartesianMarks(
    dataset: ChartDatasetSchema,
    fillId: string,
): JSX.Element[] {
    const color = `var(--color-${chartConfigKey(dataset.field)})`;
    const name = chartConfigKey(dataset.field);

    switch (dataset.type) {
        case 'bar':
            return [
                <Bar
                    key={dataset.field}
                    dataKey={dataset.field}
                    name={name}
                    fill={color}
                    radius={4}
                />,
            ];
        case 'area':
            return [
                <Area
                    key={dataset.field}
                    dataKey={dataset.field}
                    name={name}
                    type="monotone"
                    fill={`url(#${fillId})`}
                    stroke={color}
                    stackId={AREA_STACK}
                />,
            ];
        case 'scatter':
            return [
                <Scatter
                    key={dataset.field}
                    dataKey={dataset.field}
                    name={name}
                    fill={color}
                />,
            ];
        case 'bubble':
            // The schema has no third numeric field to size bubbles by, so
            // the dataset's own value drives both the point's position and
            // (via ZAxis) its size.
            return [
                <Scatter
                    key={dataset.field}
                    dataKey={dataset.field}
                    name={name}
                    fill={color}
                    fillOpacity={0.6}
                />,
                <ZAxis
                    key={`${dataset.field}-z`}
                    dataKey={dataset.field}
                    range={[64, 400]}
                />,
            ];
        case 'line':
        default:
            return [
                <Line
                    key={dataset.field}
                    dataKey={dataset.field}
                    name={name}
                    type="monotone"
                    stroke={color}
                    strokeWidth={2}
                    dot={false}
                />,
            ];
    }
}

/**
 * The vertical fade an area fills with: its own colour at the top, nearly
 * transparent at the baseline.
 */
function areaGradient(
    dataset: ChartDatasetSchema,
    fillId: string,
): JSX.Element {
    const color = `var(--color-${chartConfigKey(dataset.field)})`;

    return (
        <linearGradient key={fillId} id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={color} stopOpacity={0.8} />
            <stop offset="95%" stopColor={color} stopOpacity={0.1} />
        </linearGradient>
    );
}

/**
 * A prefix for this chart's SVG ids. Gradient ids are document-wide, so two
 * area widgets on one dashboard must not share one; React's useId is unique
 * per instance but contains characters `url(#...)` does not accept.
 */
function useSvgIdPrefix(): string {
    return `chart${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/**
 * A legend that names the only series repeats the card title and takes
 * height from the chart, so a legend appears only with more than one entry.
 */
function hasLegend(entryCount: number): boolean {
    return entryCount > 1;
}

/**
 * shadcn's ChartContainer is `aspect-video` by default, which ties a chart's
 * height to its WIDTH: a wide widget drew a chart taller than its body and
 * the legend and x axis ran off the bottom of the card. Every chart instead
 * fills the frame body's height (a real height, see WidgetFrame), which is
 * what Recharts' ResponsiveContainer inside it measures.
 */
const FILL_BODY = 'aspect-auto h-full min-h-0 w-full';

/**
 * Sides of the plot left clear, so the first and last x tick labels and a
 * smooth curve's peak are not clipped at the edge.
 */
const CARTESIAN_MARGIN = { top: 8, right: 12, bottom: 0, left: 12 };

/**
 * The rendered width of an element, kept current as it resizes. A callback
 * ref (with React 19's cleanup) rather than an effect, so the first width is
 * read before the chart paints.
 */
function useElementWidth(): [(element: HTMLElement | null) => void, number] {
    const [width, setWidth] = useState(0);
    const ref = useCallback((element: HTMLElement | null) => {
        if (!element) {
            return;
        }

        setWidth(element.getBoundingClientRect().width);

        const observer = new ResizeObserver(([entry]) =>
            setWidth(entry.contentRect.width),
        );

        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    return [ref, width];
}

/**
 * The x axis labels to draw: every one when they all fit the plot, else one
 * at a regular interval from the first to the last (see
 * `evenTickIndices`). Recharts' own minTickGap skipping decided label by
 * label, which dropped labels unevenly and sometimes one there was room for.
 */
function useEvenTicks(
    rows: BodyProps['rows'],
    labelField: string,
): {
    ref: (element: HTMLElement | null) => void;
    ticks: (string | number)[];
    edgePadding: number;
} {
    const [ref, width] = useElementWidth();
    const labels = useMemo(
        () => rows.map((row) => row[labelField] as string | number),
        [rows, labelField],
    );
    const labelWidth = useMemo(
        () => estimateLabelWidth(labels.map(formatAxisLabel)),
        [labels],
    );
    // The first and last labels are centred on the plot's edge points, so
    // half of each would hang past the margin and be clipped; pad the axis
    // by what the margin does not already cover.
    const edgePadding = Math.max(
        0,
        Math.ceil(labelWidth / 2) - CARTESIAN_MARGIN.left,
    );
    const plotWidth =
        width -
        CARTESIAN_MARGIN.left -
        CARTESIAN_MARGIN.right -
        edgePadding * 2;
    const isDayAxis = useMemo(
        () => labels.length > 0 && labels.every(isCalendarDay),
        [labels],
    );
    const ticks = useMemo(
        () =>
            evenTickIndices(
                labels.length,
                plotWidth,
                labelWidth,
                MIN_TICK_GAP,
                isDayAxis,
            ).map((index) => labels[index]),
        [labels, plotWidth, labelWidth, isDayAxis],
    );

    return { ref, ticks, edgePadding };
}

/**
 * A cartesian chart in shadcn's style: horizontal guide lines only, a bare x
 * axis of short labels at an even interval, and no y axis at all — a value
 * is read from the tooltip, headed by the full date beside a dot per series.
 * The y axis stays in the tree, hidden, so the value scale still starts from
 * its usual domain.
 *
 * A date chart is drawn one point per day: days without rows are filled
 * with zeros across `dayRange` (or from the first row to the last), so the
 * category axis neither skips days nor spaces its labels unevenly.
 */
function CartesianChart({
    schema,
    rows: givenRows,
    config,
    dayRange,
}: BodyProps & {
    config: ChartConfig;
    dayRange: DayRange | null;
}): JSX.Element {
    const rows = useMemo(
        () =>
            fillMissingDays(
                givenRows,
                schema.label.field,
                schema.datasets.map((dataset) => dataset.field),
                dayRange,
            ),
        [givenRows, schema, dayRange],
    );
    const { ref, ticks, edgePadding } = useEvenTicks(rows, schema.label.field);
    const idPrefix = useSvgIdPrefix();
    const fillId = (dataset: ChartDatasetSchema): string =>
        `${idPrefix}-fill-${chartConfigKey(dataset.field)}`;
    const areas = schema.datasets.filter((dataset) => dataset.type === 'area');

    return (
        <ChartContainer ref={ref} config={config} className={FILL_BODY}>
            <ComposedChart data={rows} margin={CARTESIAN_MARGIN}>
                {areas.length > 0 && (
                    <defs>
                        {areas.map((dataset) =>
                            areaGradient(dataset, fillId(dataset)),
                        )}
                    </defs>
                )}
                <CartesianGrid vertical={false} />
                <XAxis
                    dataKey={schema.label.field}
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    ticks={ticks}
                    interval={0}
                    padding={{ left: edgePadding, right: edgePadding }}
                    tickFormatter={formatAxisLabel}
                />
                <YAxis hide />
                <ChartTooltip
                    cursor={false}
                    content={
                        <ChartTooltipContent
                            labelFormatter={formatTooltipLabel}
                            indicator="dot"
                        />
                    }
                />
                {hasLegend(schema.datasets.length) && (
                    <ChartLegend
                        content={<ChartLegendContent nameKey="value" />}
                    />
                )}
                {schema.datasets.flatMap((dataset) =>
                    cartesianMarks(dataset, fillId(dataset)),
                )}
            </ComposedChart>
        </ChartContainer>
    );
}

/**
 * A pie's legend and tooltip name its slices, not its dataset, so the
 * config also carries one label-only entry per slice, keyed by the slice's
 * label as written (the `value` of a pie's legend payload and the `name` of
 * its tooltip payload). Label-only entries emit no CSS variable, so a raw
 * key with spaces is safe here; the slice colours come from the Cells. The
 * dataset entries are spread last so a slice named like a dataset key
 * cannot take its colour away.
 */
function sliceConfig(
    schema: ChartSchema,
    rows: BodyProps['rows'],
): ChartConfig {
    return Object.fromEntries(
        rows.map((row) => {
            const label = row[schema.label.field];

            return [String(label), { label: formatAxisLabel(label) }];
        }),
    );
}

/**
 * A pie or doughnut in shadcn's style: a tooltip without a heading (the
 * slice names itself) and, with more than one slice, a wrapping legend of
 * the slice names.
 */
function RadialChart({
    schema,
    rows,
    config,
}: BodyProps & { config: ChartConfig }): JSX.Element {
    return (
        <ChartContainer
            config={{ ...sliceConfig(schema, rows), ...config }}
            className={FILL_BODY}
        >
            <PieChart>
                <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent hideLabel />}
                />
                {hasLegend(rows.length) && (
                    <ChartLegend
                        content={
                            <ChartLegendContent
                                nameKey="value"
                                className="flex-wrap gap-x-4 gap-y-1"
                            />
                        }
                    />
                )}
                {schema.datasets.map((dataset) => (
                    <Pie
                        key={dataset.field}
                        data={rows}
                        dataKey={dataset.field}
                        nameKey={schema.label.field}
                        innerRadius={dataset.type === 'doughnut' ? '55%' : 0}
                        outerRadius="80%"
                        fill={`var(--color-${chartConfigKey(dataset.field)})`}
                    >
                        {rows.map((_, index) => (
                            <Cell
                                key={index}
                                fill={`var(--chart-${(index % 5) + 1})`}
                            />
                        ))}
                    </Pie>
                ))}
            </PieChart>
        </ChartContainer>
    );
}

/**
 * A radar in shadcn's style: the polar grid and the category labels round
 * it, no radius axis (a value is read from the tooltip).
 */
function RadarChartBody({
    schema,
    rows,
    config,
}: BodyProps & { config: ChartConfig }): JSX.Element {
    return (
        <ChartContainer config={config} className={FILL_BODY}>
            <RadarChart data={rows}>
                <PolarGrid />
                <PolarAngleAxis
                    dataKey={schema.label.field}
                    tickFormatter={formatAxisLabel}
                />
                <ChartTooltip
                    cursor={false}
                    content={
                        <ChartTooltipContent
                            labelFormatter={formatTooltipLabel}
                        />
                    }
                />
                {hasLegend(schema.datasets.length) && (
                    <ChartLegend
                        content={<ChartLegendContent nameKey="value" />}
                    />
                )}
                {schema.datasets.map((dataset) => (
                    <Radar
                        key={dataset.field}
                        dataKey={dataset.field}
                        name={chartConfigKey(dataset.field)}
                        fill={`var(--color-${chartConfigKey(dataset.field)})`}
                        stroke={`var(--color-${chartConfigKey(dataset.field)})`}
                        strokeWidth={2}
                        fillOpacity={0.4}
                    />
                ))}
            </RadarChart>
        </ChartContainer>
    );
}

/**
 * Renders the chart matching the schema's dataset types, or an error state
 * when they cannot share one chart. This is pure and does not fetch — the
 * split from ChartWidget exists so the mixed-family error branch is testable
 * without a production-only prop.
 */
export function ChartBody({
    schema,
    rows,
    dayRange = null,
}: BodyProps & {
    /** The days a date chart spans, from the widget's saved date range. */
    dayRange?: DayRange | null;
}): JSX.Element {
    const outcome = chartFamilyFor(
        schema.datasets.map((dataset) => dataset.type),
    );

    if ('error' in outcome) {
        return (
            <Alert variant="destructive">
                <AlertTitle>Chart definition error</AlertTitle>
                <AlertDescription>
                    This chart mixes dataset types that cannot be drawn
                    together.
                </AlertDescription>
            </Alert>
        );
    }

    const config = buildChartConfig(schema.datasets);

    switch (outcome.family) {
        case 'radial':
            return <RadialChart schema={schema} rows={rows} config={config} />;
        case 'radar':
            return (
                <RadarChartBody schema={schema} rows={rows} config={config} />
            );
        case 'cartesian':
        default:
            return (
                <CartesianChart
                    schema={schema}
                    rows={rows}
                    config={config}
                    dayRange={dayRange}
                />
            );
    }
}

/**
 * Renders a single chart widget: schema and data are fetched separately for
 * the same reason as the metric renderer (see metric-widget.tsx) — the
 * schema rarely changes while the data refetches whenever `filterSets`
 * changes. `Chart::handleData()` answers a bare array of rows, which
 * `useChartData` already unwraps.
 *
 * The date range saved in `filterSets` (set in the widget's settings
 * sheet) also sets the days a date chart spans, resolved against the app's
 * today (the host's `timezone`), as the server resolves it. Today is
 * read on every render rather than once, so it does not stay on yesterday
 * past midnight.
 */
export function ChartWidget({ widget, filterSets }: WidgetProps): JSX.Element {
    const { schema, status: schemaStatus } =
        useVisualizationSchema<ChartSchema>(widget.widget.schema_url);
    const { rows, status: dataStatus } = useChartData(widget.widget.data_url, {
        filter_sets: filterSets,
    });

    const { timezone } = useUiAdapter();
    const today = todayIn(timezone);
    const labelField = schema?.label.field ?? '';
    const dayRange = useMemo(
        () => dayRangeFromFilterSets(filterSets, today, labelField),
        [filterSets, today, labelField],
    );

    const title = widget.name ?? widget.widget.name;

    return (
        <WidgetFrame
            title={title}
            height={widget.height}
            status={worst(schemaStatus, dataStatus)}
        >
            {schema && (
                <ChartBody schema={schema} rows={rows} dayRange={dayRange} />
            )}
        </WidgetFrame>
    );
}
