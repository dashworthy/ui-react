import { describe, expect, it } from 'vitest';
import {
    activeRangeCount,
    datesOn,
    formatIsoDate,
    formatRangeLabel,
    hasRangeValue,
    matchingPreset,
    parseIsoDate,
    presetRange,
} from './floating-range-format';

describe('formatRangeLabel', () => {
    it('reads "Any date" for an empty range', () => {
        expect(formatRangeLabel({})).toBe('Any date');
    });

    it('formats both bounds, and an open bound as an ellipsis', () => {
        expect(formatRangeLabel({ from: '2026-07-01', to: '2026-07-16' })).toBe(
            'Jul 1, 2026 – Jul 16, 2026',
        );
        expect(formatRangeLabel({ from: '2026-07-01' })).toBe(
            'Jul 1, 2026 – …',
        );
    });
});

describe('parseIsoDate and formatIsoDate', () => {
    it('round-trips a day as a local date', () => {
        expect(formatIsoDate(parseIsoDate('2026-02-28'))).toBe('2026-02-28');
    });
});

describe('hasRangeValue and activeRangeCount', () => {
    it('counts a range with either bound as active', () => {
        expect(hasRangeValue({})).toBe(false);
        expect(hasRangeValue({ from: '2026-01-01' })).toBe(true);
        expect(hasRangeValue({ to: '2026-01-01' })).toBe(true);
        expect(
            activeRangeCount({
                a: { from: '2026-01-01', to: '2026-01-02' },
                b: {},
                c: { to: '2026-01-05' },
            }),
        ).toBe(2);
    });
});

describe('presetRange', () => {
    it('makes Today, Last 7 days and Last 30 days rolling', () => {
        expect(presetRange('today', '2026-07-16')).toEqual({ days: 1 });
        expect(presetRange('last7', '2026-07-16')).toEqual({ days: 7 });
        expect(presetRange('last30', '2026-07-16')).toEqual({ days: 30 });
    });

    it('runs this month and this year from their first day to today', () => {
        expect(presetRange('thisMonth', '2026-01-01')).toEqual({
            from: '2026-01-01',
            to: '2026-01-01',
        });
        expect(presetRange('thisMonth', '2026-07-16')).toEqual({
            from: '2026-07-01',
            to: '2026-07-16',
        });
        expect(presetRange('thisYear', '2026-07-16')).toEqual({
            from: '2026-01-01',
            to: '2026-07-16',
        });
    });
});

describe('datesOn', () => {
    it('counts today as day 1 of a rolling range', () => {
        expect(datesOn({ days: 1 }, '2026-07-16')).toEqual({
            from: '2026-07-16',
            to: '2026-07-16',
        });
        expect(datesOn({ days: 7 }, '2026-07-16')).toEqual({
            from: '2026-07-10',
            to: '2026-07-16',
        });
        expect(datesOn({ days: 30 }, '2026-07-16')).toEqual({
            from: '2026-06-17',
            to: '2026-07-16',
        });
    });

    it('steps back across month, leap-day and year boundaries', () => {
        expect(datesOn({ days: 7 }, '2026-03-03').from).toBe('2026-02-25');
        expect(datesOn({ days: 7 }, '2028-03-02').from).toBe('2028-02-25');
        expect(datesOn({ days: 30 }, '2026-01-10').from).toBe('2025-12-12');
    });

    it('answers fixed dates as they are', () => {
        expect(datesOn({ from: '2026-01-01' }, '2026-07-16')).toEqual({
            from: '2026-01-01',
        });
    });
});

describe('matchingPreset', () => {
    it('names the rolling preset the value holds, on any day', () => {
        expect(matchingPreset({ days: 7 }, '2026-07-16')).toBe('last7');
        expect(matchingPreset({ days: 7 }, '2030-01-01')).toBe('last7');
    });

    it('names a fixed-date preset by its dates', () => {
        expect(
            matchingPreset(
                { from: '2026-07-01', to: '2026-07-16' },
                '2026-07-16',
            ),
        ).toBe('thisMonth');
    });

    it('never takes fixed dates for a rolling preset', () => {
        expect(
            matchingPreset(
                { from: '2026-07-10', to: '2026-07-16' },
                '2026-07-16',
            ),
        ).toBeNull();
        expect(
            matchingPreset(
                { from: '2026-07-01', to: '2026-07-01' },
                '2026-07-01',
            ),
        ).toBe('thisMonth');
    });

    it('names none for an empty or hand-picked range', () => {
        expect(matchingPreset({}, '2026-07-16')).toBeNull();
        expect(
            matchingPreset(
                { from: '2026-07-09', to: '2026-07-16' },
                '2026-07-16',
            ),
        ).toBeNull();
    });
});

describe('formatRangeLabel for a rolling range', () => {
    it('reads as the preset does', () => {
        expect(formatRangeLabel({ days: 1 })).toBe('Today');
        expect(formatRangeLabel({ days: 30 })).toBe('Last 30 days');
    });
});
