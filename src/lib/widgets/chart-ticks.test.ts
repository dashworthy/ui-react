import { describe, expect, it } from 'vitest';
import { estimateLabelWidth, evenTickIndices } from './chart-ticks';

/** Labels 40px wide with a 32px gap need 72px each. */
const LABEL_WIDTH = 40;
const GAP = 32;

function steps(indices: number[]): number[] {
    return indices.slice(1).map((index, position) => index - indices[position]);
}

describe('evenTickIndices', () => {
    /*
     | Recharts' minTickGap dropped labels it judged too close, so a day
     | could vanish from an axis with room for it (the busiest day, once).
     | When every label fits, every label is shown.
     */
    it('shows every label when they all fit', () => {
        // 9 labels across 720px: 80px each, more than the 72px needed.
        expect(evenTickIndices(9, 720, LABEL_WIDTH, GAP)).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7, 8,
        ]);
    });

    /*
     | When they do not fit, labels sit at one regular interval, so the
     | spacing is predictable, from the first day to the last.
     */
    it('shows labels at a regular interval when they do not all fit', () => {
        // 29 days across 580px: 20px each, so one label in every 4 days.
        const indices = evenTickIndices(29, 580, LABEL_WIDTH, GAP);

        expect(indices[0]).toBe(0);
        expect(indices.at(-1)).toBe(28);
        expect(new Set(steps(indices))).toEqual(new Set([4]));
    });

    it('always shows the first and the last label', () => {
        for (const count of [10, 23, 30, 31, 61, 90, 365]) {
            const indices = evenTickIndices(count, 600, LABEL_WIDTH, GAP);

            expect(indices[0]).toBe(0);
            expect(indices.at(-1)).toBe(count - 1);
        }
    });

    /*
     | A step that divides the span evenly keeps every gap the same; one a
     | little wider than the narrowest that fits is taken for it.
     */
    it('widens the step a little when that makes every gap the same', () => {
        // 30 days across 600px need a step of 4; 29 days of span divide by none
        // of 4 to 6, but 31 days (span 30) divide by 5.
        const indices = evenTickIndices(31, 600, LABEL_WIDTH, GAP);

        expect(new Set(steps(indices))).toEqual(new Set([5]));
    });

    /*
     | When no step divides the span, only the last gap differs: the last
     | label never crowds the one before it, it takes that one's place.
     */
    it('keeps every gap regular but the last, and never crowds the last label', () => {
        // 30 days (span 29, prime) across 600px: step 4.
        const indices = evenTickIndices(30, 600, LABEL_WIDTH, GAP);
        const gaps = steps(indices);
        const spacing = 600 / 30;

        expect(new Set(gaps.slice(0, -1))).toEqual(new Set([4]));
        expect(gaps.at(-1)! * spacing).toBeGreaterThanOrEqual(
            LABEL_WIDTH + GAP,
        );
    });

    it('labels long ranges of days at whole weeks', () => {
        // 365 days across 600px need a step of 44 days, so 7 weeks.
        const gaps = steps(evenTickIndices(365, 600, LABEL_WIDTH, GAP, true));

        expect(gaps[0] % 7).toBe(0);
        expect(new Set(gaps.slice(0, -1)).size).toBe(1);
    });

    /*
     | Whole weeks only mean something on an axis of days: an axis of plan
     | names, say, keeps the narrowest step that fits.
     */
    it('does not round the step to whole weeks on an axis that is not days', () => {
        // 100 labels across 600px need a step of 12; in weeks it would be 14.
        const gaps = steps(evenTickIndices(100, 600, LABEL_WIDTH, GAP));

        expect(new Set(gaps.slice(0, -1))).toEqual(new Set([12]));
        expect(
            new Set(
                steps(evenTickIndices(100, 600, LABEL_WIDTH, GAP, true)).slice(
                    0,
                    -1,
                ),
            ),
        ).toEqual(new Set([14]));
    });

    it.each([
        [0, []],
        [1, [0]],
    ])('handles %i labels', (count, expected) => {
        expect(evenTickIndices(count, 600, LABEL_WIDTH, GAP)).toEqual(expected);
    });

    /*
     | Before the chart is measured its width is 0 (or the margins make it
     | negative); that must answer at once, not search an enormous step.
     */
    it.each([0, -24])('answers at once for a plot %ipx wide', (width) => {
        expect(evenTickIndices(30, width, LABEL_WIDTH, GAP)).toEqual([0]);
    });

    it('shows only the first label when even two do not fit', () => {
        expect(evenTickIndices(3, 60, LABEL_WIDTH, GAP)).toEqual([0]);
    });
});

describe('estimateLabelWidth', () => {
    it('sizes to the longest label', () => {
        expect(estimateLabelWidth(['Oct 3', 'Sep 30'])).toBe(
            estimateLabelWidth(['Sep 30']),
        );
        expect(estimateLabelWidth(['Sep 30'])).toBeGreaterThan(
            estimateLabelWidth(['Oct 3']),
        );
    });

    it('is zero without labels', () => {
        expect(estimateLabelWidth([])).toBe(0);
    });
});
