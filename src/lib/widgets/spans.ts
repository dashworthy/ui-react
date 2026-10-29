/**
 * Tailwind cannot see a class built by interpolation, so every span is spelled
 * out here. The table is the reason this is a lookup and not a template string.
 */
const SPANS: Record<number, string> = {
    1: 'col-span-12 md:col-span-1',
    2: 'col-span-12 md:col-span-2',
    3: 'col-span-12 md:col-span-3',
    4: 'col-span-12 md:col-span-4',
    5: 'col-span-12 md:col-span-5',
    6: 'col-span-12 md:col-span-6',
    7: 'col-span-12 md:col-span-7',
    8: 'col-span-12 md:col-span-8',
    9: 'col-span-12 md:col-span-9',
    10: 'col-span-12 md:col-span-10',
    11: 'col-span-12 md:col-span-11',
    12: 'col-span-12 md:col-span-12',
};

/**
 * `dashboard_widgets.column_span` is a tinyInteger with no constraint, so the
 * clamp is not defensive padding — it is the only thing standing between a bad
 * row and an unrenderable grid.
 */
export function widgetSpanClass(columnSpan: number): string {
    const clamped = Math.min(12, Math.max(1, Math.round(columnSpan)));

    return SPANS[clamped];
}
