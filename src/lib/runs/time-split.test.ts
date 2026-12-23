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

    it('sums to the whole at each whole when the parts too small for a unit hold under half a unit together', () => {
        const weights = [3_456, 12, 98_765, 4_321, 1, 77_777, 5];

        for (const whole of [1, 7, 60, 100, 1_000]) {
            expect(sum(apportion(weights, whole))).toBe(whole);
        }
    });

    /*
     | No minimum: a part under half a unit gets none (the view writes it
     | `<1%` and draws it no tick), and no unit is taken from a larger part
     | to give it one.
     */
    it('gives a part under half a unit none, and takes nothing from the largest part for it', () => {
        expect(apportion([994, 3, 3], 100)).toEqual([99, 0, 0]);
        expect(apportion([1_000_000, 1], 60)).toEqual([60, 0]);
    });

    /* The review's case: a 2 h gate and 24 stage visits of 33 s each. The gate is 90.09% of the time. */
    it('keeps a large part beside many small ones at its share, in per cents and in ticks', () => {
        const weights = [7_200_000, ...Array<number>(24).fill(33_000)];
        const shares = apportion(weights, 100);
        const ticks = apportion(weights, 60);

        expect(Math.abs(shares[0]! - 90.09)).toBeLessThanOrEqual(1);
        expect(Math.abs(ticks[0]! - 54.05)).toBeLessThanOrEqual(1);
        expect(shares.slice(1).every((share) => share === 0)).toBe(true);
        expect(ticks.slice(1).every((tick) => tick === 0)).toBe(true);
    });

    it('reads a 1 h part beside 99 parts of 1 s as 97%', () => {
        expect(apportion([3_600_000, ...Array<number>(99).fill(1_000)], 100)[0]).toBe(97);
    });

    /* Near a tie, a larger part never shows less than a smaller one. */
    it('never gives a larger part fewer units than a smaller one', () => {
        expect(apportion([50, 49.6, 0.4], 100)).toEqual([50, 50, 0]);
        expect(apportion([500, 496, 4], 60)).toEqual([30, 30, 0]);

        let seed = 7;
        const random = () => {
            seed = (seed * 16_807) % 2_147_483_647;

            return seed / 2_147_483_647;
        };

        for (let round = 0; round < 200; round += 1) {
            const weights = Array.from({ length: 2 + Math.floor(random() * 30) }, () => random() ** 4 * 1_000);

            for (const whole of [60, 100]) {
                const parts = apportion(weights, whole);

                weights.forEach((one, i) =>
                    weights.forEach((other, j) => {
                        if (one > other) {
                            expect(parts[i]!).toBeGreaterThanOrEqual(parts[j]!);
                        }
                    }),
                );
            }
        }
    });

    /*
     | The units handed out are the rounded share of the parts that take
     | any: the whole, unless the parts under half a unit hold half a unit
     | or more together, which no part is inflated to cover.
     */
    it('sums to the whole when the parts under half a unit hold under half a unit together', () => {
        expect(apportion([60, 39.8, 0.1, 0.1], 100)).toEqual([60, 40, 0, 0]);
        expect(apportion([1, 1, 1], 100)).toEqual([34, 33, 33]);
    });

    /* Times past what a number sums to: scaled by the largest part first, so they still split. */
    it('splits weights too large to sum', () => {
        expect(apportion([1e308, 1e308], 100)).toEqual([50, 50]);
        expect(apportion([1.7e308, 1.7e308, 1_000], 100)).toEqual([50, 50, 0]);
    });

    /* No spread into Math.max, which overflows the stack past about 120,000 parts. */
    it('splits 300,000 parts without overflowing the stack', () => {
        const parts = apportion([1e9, 1, ...Array<number>(300_000).fill(0)], 100);

        expect(parts).toHaveLength(300_002);
        expect(parts[0]).toBe(100);
        expect(sum(parts)).toBe(100);
    });

    it('leaves a part with no weight at none', () => {
        expect(apportion([0, 5, 0, 5], 100)).toEqual([0, 50, 0, 50]);
    });

    it('gives the units to the largest parts when there are more parts than units', () => {
        expect(apportion([5, 3, 1, 1], 2)).toEqual([1, 1, 0, 0]);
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
