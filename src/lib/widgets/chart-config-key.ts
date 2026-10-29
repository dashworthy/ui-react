/**
 * Converts a dataset field into a valid CSS custom-property identifier.
 *
 * Server fields are `prefix_Header` (e.g. `dataset_New Signups`) — used
 * verbatim, a multi-word header would emit an invalid
 * `--color-dataset_New Signups` custom property, which computes to nothing
 * and drops the mark's theme colour. This slug exists only for the
 * ChartConfig key (and therefore the CSS variable ChartContainer derives
 * from it) — the raw field must stay the Recharts `dataKey`, since that has
 * to match the row property the server actually sent.
 */
export function chartConfigKey(field: string): string {
    const slug = field
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

    return slug || 'field';
}
