import { describe, expect, it } from 'vitest';
import { apportion, sliceMs, TIME_SLICE_KINDS } from './time-split';

describe('TIME_SLICE_KINDS', () => {
    /*
     | Where branches overlap, a moment of the run counts once, in the first
     | of these it is in: a person's turn before a wait on another run, before
     | commands running, before the rest of the work.
     */
    it('ranks what a moment of a run was spent on, the first taking it', () => {
        expect(TIME_SLICE_KINDS).toEqual(['needs-person', 'waiting-on-run', 'commands', 'working']);
    });
});

describe('sliceMs', () => {
    const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

    it('counts a slice that is not growing as it stands', () => {
        expect(sliceMs({ id: 'a', name: 'Working', ms: 5_000 }, T0)).toBe(5_000);
    });

    /*
     | A slice still growing says since when; the view grows it into now as
     | its clock ticks, with no new data from the app.
     */
    it('grows a slice from the moment it has been growing since up to now', () => {
        const slice = { id: 'a', name: 'Needs you', ms: 5_000, growingSince: new Date(T0).toISOString() };

        expect(sliceMs(slice, T0 + 3_000)).toBe(8_000);
    });

    it('does not shrink a slice when the viewer’s clock lags, or grow one from a moment it cannot read', () => {
        expect(sliceMs({ id: 'a', name: 'Working', ms: 5_000, growingSince: T0 }, T0 - 1_000)).toBe(5_000);
        expect(sliceMs({ id: 'a', name: 'Working', ms: 5_000, growingSince: 'soon' }, T0)).toBe(5_000);
    });

    /* useNow gives no now on a server and while hydrating: a growing slice is then its counted time, not grown from nothing. */
    it('grows a slice by nothing while there is no now', () => {
        expect(sliceMs({ id: 'a', name: 'Needs you', ms: 5_000, growingSince: T0 - 60_000 }, null)).toBe(5_000);
    });

    /* A date with no time of day is no moment, as #26 reads moments: the slice is not growing. */
    it('grows a slice by nothing from a date with no time of day', () => {
        expect(sliceMs({ id: 'a', name: 'Needs you', ms: 5_000, growingSince: '2026-12-22' }, T0)).toBe(5_000);
    });
});

describe('apportion', () => {
    const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

    it('splits a whole in proportion when the parts divide it evenly', () => {
        expect(apportion([1, 1, 2], 100)).toEqual([25, 25, 50]);
    });

    /*
     | Largest remainder: each part takes the whole units of its exact share,
     | and the units left over go to the parts with the largest fractions, so
     | the parts always sum to the whole.
     */
    it('hands the units rounding leaves over to the largest fractions, the earlier first on a tie', () => {
        expect(apportion([1, 1, 1], 100)).toEqual([34, 33, 33]);
        expect(apportion([2, 3, 5, 7], 100)).toEqual([12, 18, 29, 41]);
    });

    it('always sums to the whole', () => {
        const weights = [3_456, 12, 98_765, 4_321, 1, 77_777, 5];

        for (const whole of [1, 7, 60, 100, 1_000]) {
            expect(sum(apportion(weights, whole))).toBe(whole);
        }
    });

    /*
     | A part with any time gets at least one unit, taken from the largest,
     | so no time spent reads as none, as long as there are units enough.
     */
    it('gives a part with any weight at least one unit, taken from the largest part', () => {
        expect(apportion([994, 3, 3], 100)).toEqual([98, 1, 1]);
        expect(apportion([1_000_000, 1], 60)).toEqual([59, 1]);
    });

    it('leaves a part with no weight at none', () => {
        expect(apportion([0, 5, 0, 5], 100)).toEqual([0, 50, 0, 50]);
    });

    it('cannot give every part a unit when there are more parts than units, and still sums to the whole', () => {
        const parts = apportion([5, 1, 1, 1], 2);

        expect(sum(parts)).toBe(2);
        expect(parts[0]).toBeGreaterThanOrEqual(1);
    });

    it('gives nothing when no part has weight, or the whole is not a positive number of units', () => {
        expect(apportion([0, 0], 100)).toEqual([0, 0]);
        expect(apportion([], 100)).toEqual([]);
        expect(apportion([1, 2], 0)).toEqual([0, 0]);
        expect(apportion([1, 2], -5)).toEqual([0, 0]);
    });

    it('counts a negative or unreadable weight as none', () => {
        expect(apportion([-4, Number.NaN, Number.POSITIVE_INFINITY, 1], 10)).toEqual([0, 0, 0, 10]);
    });
});
