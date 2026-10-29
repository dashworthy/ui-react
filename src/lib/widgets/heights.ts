import type { WidgetHeight } from './types';

/**
 * WidgetHeight is deliberately named rather than numeric — the package leaves
 * what each case means in pixels to the consuming frontend.
 *
 * Each case is ONE height for the whole widget card, header included, and it
 * is the same for every widget type: a metric, a chart and a datagrid set to
 * the same height line up in a row. The card's header is a fixed height and
 * its body takes what is left (see WidgetFrame), so the bodies match too.
 * The values sit close to what a chart card used to measure in total, so a
 * chart keeps roughly the plot area it had; a metric grows to match and a
 * grid scrolls inside a slightly shorter body. Extra short leaves only about
 * 88px of body under the header, enough for a metric or a sparkline-sized
 * chart; a grid shows a row or two and scrolls.
 *
 * `auto` is absent from this table on purpose; see widgetHeightClass.
 *
 * Tailwind 4's height utilities use functional syntax: calc(var(--spacing) * N).
 * This allows any positive integer to generate a valid height class, not just
 * values in a fixed enumerated scale. h-128 and h-160 are valid and resolve to
 * 32rem and 40rem (with --spacing: 0.25rem).
 */
const HEIGHTS: Record<Exclude<WidgetHeight, 'auto'>, string> = {
    xs: 'h-48',
    short: 'h-72',
    medium: 'h-96',
    tall: 'h-128',
    xl: 'h-160',
};

export function widgetHeightClass(height: WidgetHeight): string {
    /*
     | Auto falls back to medium rather than being content-sized. A datagrid
     | that grows to fit its rows makes a dashboard of grids unusable, and a
     | chart with no bounded height cannot be given one by Recharts'
     | ResponsiveContainer, which measures its parent. Phase 3 either defines
     | auto properly or drops the case.
     */
    const resolved = height === 'auto' ? 'medium' : height;

    return HEIGHTS[resolved];
}
