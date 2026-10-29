/** The least space between two x axis labels, in pixels (shadcn's minTickGap). */
export const MIN_TICK_GAP = 32;

/**
 * A generous average character width of the axis' 12px label text. Labels
 * cannot be measured before they are drawn, so their width is estimated
 * from their length; erring wide only shows a label fewer.
 */
const AVERAGE_CHAR_WIDTH = 7;

/** On an axis of days, steps longer than a week are rounded up to whole weeks. */
const WEEK = 7;

/** The estimated width of the widest of these (already formatted) labels. */
export function estimateLabelWidth(labels: string[]): number {
    return (
        Math.max(0, ...labels.map((label) => label.length)) * AVERAGE_CHAR_WIDTH
    );
}

/**
 * The step, at least `minimum`, to label every that-many points. A step a
 * little wider that divides the span exactly is preferred, since then every
 * gap is the same. With `wholeWeeks`, a step past a week is rounded up to
 * whole weeks.
 */
function pickStep(span: number, minimum: number, wholeWeeks: boolean): number {
    const inWeeks = wholeWeeks && minimum > WEEK;
    const step = inWeeks ? Math.ceil(minimum / WEEK) * WEEK : minimum;
    const increment = inWeeks ? WEEK : 1;

    for (
        let candidate = step;
        candidate <= step + Math.floor(step / 2);
        candidate += increment
    ) {
        if (span % candidate === 0) {
            return candidate;
        }
    }

    return step;
}

/**
 * Which of `count` evenly spaced x axis points get a label. Every one when
 * they all fit `plotWidth`; otherwise one at a regular interval, from the
 * first point to the last. Recharts' own minTickGap skipping decided per
 * label, which dropped labels irregularly (a chart's busiest day, once).
 *
 * The step is the narrowest that leaves `gap` pixels between labels; on an
 * axis of days (`wholeWeeks`) it is rounded to whole weeks past a week.
 * When it does not divide the span, only the last gap differs: a last label
 * that would crowd the regular one before it takes that one's place
 * instead.
 */
export function evenTickIndices(
    count: number,
    plotWidth: number,
    labelWidth: number,
    gap: number = MIN_TICK_GAP,
    wholeWeeks: boolean = false,
): number[] {
    if (count <= 1) {
        return count === 1 ? [0] : [];
    }

    const slot = labelWidth + gap;
    const spacing = plotWidth / count;
    const last = count - 1;

    // Not even the first and last labels fit (or the plot is not measured
    // yet): the first alone.
    if (last * spacing < slot) {
        return [0];
    }

    const minimum = Math.max(1, Math.ceil(slot / spacing));

    if (minimum === 1) {
        return Array.from({ length: count }, (_, index) => index);
    }

    const step = pickStep(last, minimum, wholeWeeks);
    const indices: number[] = [];

    for (let index = 0; index <= last; index += step) {
        indices.push(index);
    }

    const finalRegular = indices[indices.length - 1];

    if (finalRegular !== last) {
        if ((last - finalRegular) * spacing < slot && indices.length > 1) {
            indices.pop();
        }

        indices.push(last);
    }

    return indices;
}
