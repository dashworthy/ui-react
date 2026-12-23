import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    contextLevel,
    contextShare,
    formatClockTime,
    formatAgo,
    formatCost,
    formatDuration,
    formatMoment,
    formatTokens,
} from './format';

describe('formatDuration', () => {
    it.each([
        [0, '0s'],
        [1, '<1s'],
        [999, '<1s'],
        [1_000, '1s'],
        [59_999, '59s'],
        [60_000, '1m 00s'],
        [65_000, '1m 05s'],
        [3_599_999, '59m 59s'],
        [3_600_000, '1h 00m'],
        [3_720_000, '1h 02m'],
        [86_399_999, '23h 59m'],
        [86_400_000, '1d 0h'],
        [273_600_000, '3d 4h'],
    ])('writes %d ms as %s', (ms, text) => {
        expect(formatDuration(ms)).toBe(text);
    });

    /*
     | A ticking clock only goes up: 59.9 seconds is still 59s, never a
     | rounded 1m 00s that would then read 1m 00s again a moment later.
     */
    it('rounds down, so a ticking clock never runs ahead', () => {
        expect(formatDuration(59_900)).toBe('59s');
        expect(formatDuration(3_599_500)).toBe('59m 59s');
    });

    it.each([
        ['a negative length', -5_000],
        ['NaN', Number.NaN],
    ])('writes %s as 0s', (_case, ms) => {
        expect(formatDuration(ms)).toBe('0s');
    });
});

const machineTimeZone = process.env.TZ;

/*
 | Node reads process.env.TZ afresh whenever it is set, so a test can put the
 | machine in a zone of its own choosing rather than whatever the runner has.
 */
function setMachineTimeZone(zone: string | undefined): void {
    if (zone === undefined) {
        delete process.env.TZ;
    } else {
        process.env.TZ = zone;
    }
}

afterEach(() => setMachineTimeZone(machineTimeZone));

describe('formatClockTime', () => {
    const moment = Date.UTC(2026, 11, 22, 19, 3, 7);

    /*
     | Without a zone it writes the viewer's own. An adapter's zone may be
     | empty: that names no zone the browser knows, so it is UTC, as the grid
     | shows it. Neither takes the other's place, whichever is written first.
     | A fresh module each time, as it keeps its formatters.
     */
    it.each([
        ['an empty zone first', ['', undefined]],
        ['no zone first', [undefined, '']],
    ])('writes no zone in the viewer’s own and an empty one in UTC, %s', async (_case, zones) => {
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const fresh = await import('./format');
        const written = zones.map((zone) => [zone ?? 'none', fresh.formatClockTime(moment, zone)]);

        expect(Object.fromEntries(written)).toEqual({ '': '7:03:07 PM', none: '12:33:07 AM' });
    });

    it('writes the time of day in the zone given, with seconds', () => {
        expect(formatClockTime(moment, 'UTC')).toBe('7:03:07 PM');
        expect(formatClockTime(moment, 'America/New_York')).toBe('2:03:07 PM');
    });

    it('falls back to UTC for a zone it does not know', () => {
        expect(formatClockTime(moment, 'Nowhere/Special')).toBe('7:03:07 PM');
    });

    it.each([
        ['1e20', 1e20],
        ['-1e20', -1e20],
        ['NaN', Number.NaN],
    ])('writes nothing for %s, which is no moment, rather than throw', (_case, ms) => {
        expect(formatClockTime(ms, 'UTC')).toBe('');
    });

    /*
     | The zone is a host prop, and may come from server data. Formatters are
     | kept by the zone each resolves to, so a zone spelt many ways keeps
     | one, and a zone the browser does not know is never kept: its UTC
     | fallback is kept as UTC. (A spelling is remembered apart, in a map of
     | 32: see the next tests.)
     */
    it('keeps formatters by the zone they resolve to, and none for a zone it does not know', async () => {
        vi.resetModules();

        const fresh = await import('./format');
        const set = vi.spyOn(Map.prototype, 'set');
        let written: string[];
        let keys: unknown[];

        try {
            written = ['America/New_York', 'america/new_york', 'AMERICA/NEW_YORK', 'Nowhere/1', 'Nowhere/2', ''].map(
                (zone) => fresh.formatClockTime(moment, zone),
            );
            keys = set.mock.calls.filter(([, value]) => value instanceof Intl.DateTimeFormat).map(([key]) => key);
        } finally {
            set.mockRestore();
        }

        expect(written).toEqual(['2:03:07 PM', '2:03:07 PM', '2:03:07 PM', '7:03:07 PM', '7:03:07 PM', '7:03:07 PM']);
        expect([...new Set(keys)].sort()).toEqual(['America/New_York', 'UTC']);
    });

    /*
     | A zone spelt another way than it resolves to (`US/Eastern`, or
     | `america/new_york`) is remembered by its spelling too, so writing it
     | again makes no formatter. Only the last 32 spellings are kept.
     */
    it('makes one formatter for a zone spelt another way, however often it is written', async () => {
        vi.resetModules();

        const fresh = await import('./format');
        const made = vi.spyOn(Intl, 'DateTimeFormat');
        const counts: number[] = [];

        try {
            for (const zone of ['US/Eastern', 'america/new_york']) {
                made.mockClear();

                for (let call = 0; call < 100; call += 1) {
                    expect(fresh.formatClockTime(moment, zone)).toBe('2:03:07 PM');
                }

                counts.push(made.mock.calls.length);
            }
        } finally {
            made.mockRestore();
        }

        expect(counts).toEqual([1, 1]);
    });

    it('remembers only the last 32 spellings of a zone', async () => {
        vi.resetModules();

        const fresh = await import('./format');
        /* 40 spellings of America/New_York, each its own mix of capitals. */
        const spellings = Array.from({ length: 40 }, (_, n) =>
            [...'america/new_york'].map((letter, i) => (i < 6 && (n >> i) & 1 ? letter.toUpperCase() : letter)).join(''),
        );
        const made = vi.spyOn(Intl, 'DateTimeFormat');
        let first: number;
        let last: number;

        try {
            spellings.forEach((zone) => fresh.formatClockTime(moment, zone));
            made.mockClear();
            fresh.formatClockTime(moment, spellings[39]);
            last = made.mock.calls.length;
            fresh.formatClockTime(moment, spellings[0]);
            first = made.mock.calls.length - last;
        } finally {
            made.mockRestore();
        }

        expect(new Set(spellings).size).toBe(40);
        expect([last, first]).toEqual([0, 1]);
    });
});

describe('formatAgo', () => {
    it.each([
        [0, 'just now'],
        [999, 'just now'],
        [1_000, '1s ago'],
        [59_999, '59s ago'],
        [60_000, '1m ago'],
        [3_599_999, '59m ago'],
        [3_600_000, '1h ago'],
        [86_399_999, '23h ago'],
        [86_400_000, '1d ago'],
        [40 * 86_400_000, '40d ago'],
    ])('writes %d ms ago as %s', (ms, text) => {
        expect(formatAgo(ms)).toBe(text);
    });

    /* A viewer's clock may lag the server's, so a moment can seem to be in the future. */
    it.each([
        ['a moment ahead', -5_000],
        ['NaN', Number.NaN],
    ])('writes %s as just now', (_case, ms) => {
        expect(formatAgo(ms)).toBe('just now');
    });
});

describe('formatMoment', () => {
    /** 7:03:07 PM UTC on Tuesday, December 22nd 2026: 2:03:07 PM in New York. */
    const now = Date.UTC(2026, 11, 22, 19, 3, 7);
    const hours = (count: number) => count * 3_600_000;

    it('writes a moment on the same day as now as its time of day', () => {
        expect(formatMoment(now - hours(5), now, 'UTC')).toBe('2:03:07 PM');
        expect(formatMoment(now, now, 'America/New_York')).toBe('2:03:07 PM');
    });

    /*
     | The day is the zone's: 11 PM in New York on the 21st is already the
     | 22nd in UTC, where now is the 22nd as well.
     */
    it('puts the date in front of a moment on another day, by the zone’s own days', () => {
        const lateOnThe21st = Date.UTC(2026, 11, 22, 4, 0, 0);

        expect(formatMoment(lateOnThe21st, now, 'America/New_York')).toBe('Dec 21, 11:00:00 PM');
        expect(formatMoment(lateOnThe21st, now, 'UTC')).toBe('4:00:00 AM');
    });

    it('adds the year to a moment in another year', () => {
        expect(formatMoment(Date.UTC(2025, 11, 31, 23, 0, 0), now, 'UTC')).toBe('Dec 31, 2025, 11:00:00 PM');
    });

    it('falls back to UTC for a zone it does not know, as the clock times do', () => {
        expect(formatMoment(now, now, 'Nowhere/Special')).toBe('7:03:07 PM');
        expect(formatMoment(now - hours(24), now, '')).toBe('Dec 21, 7:03:07 PM');
    });
});

describe('formatMoment with what is no moment, and its formatters', () => {
    const now = Date.UTC(2026, 11, 22, 19, 3, 7);

    it.each([
        ['a moment of 1e20', 1e20, now],
        ['a now of 1e20', now, 1e20],
        ['a moment of NaN', Number.NaN, now],
    ])('writes nothing for %s, rather than throw', (_case, ms, at) => {
        expect(formatMoment(ms, at, 'UTC')).toBe('');
    });

    /*
     | The zone is a host prop: a moment's formatters are kept as the clock
     | time's are, by the zone each resolves to, and none for a zone the
     | browser does not know.
     */
    it('keeps its formatters by the zone they resolve to, and none for a zone it does not know', async () => {
        vi.resetModules();

        const fresh = await import('./format');
        const set = vi.spyOn(Map.prototype, 'set');
        let written: string[];
        let keys: unknown[];

        try {
            written = ['America/New_York', 'america/new_york', 'Nowhere/1', 'Nowhere/2', ''].map((zone) =>
                fresh.formatMoment(now - 2 * 86_400_000, now, zone),
            );
            keys = set.mock.calls.map(([key]) => key);
        } finally {
            set.mockRestore();
        }

        expect(written).toEqual(['Dec 20, 2:03:07 PM', 'Dec 20, 2:03:07 PM', 'Dec 20, 7:03:07 PM', 'Dec 20, 7:03:07 PM', 'Dec 20, 7:03:07 PM']);
        /* A spelling that resolves to a zone is remembered too (#26's F4), and a zone it does not know is not. */
        expect([...new Set(keys)].sort()).toEqual(['America/New_York', 'UTC', 'america/new_york']);
    });
});

describe('formatTokens', () => {
    it.each([
        [0, '0'],
        [950, '950'],
        [1_000, '1k'],
        [1_250, '1.2k'],
        [9_960, '9.9k'],
        [12_345, '12k'],
        [999_600, '999k'],
        [1_000_000, '1M'],
        [1_550_000, '1.5M'],
        [23_000_000, '23M'],
    ])('writes %d tokens as %s', (tokens, text) => {
        expect(formatTokens(tokens)).toBe(text);
    });
});

describe('formatCost', () => {
    it.each([
        [0, '$0.00'],
        [0.004, '<$0.01'],
        [0.005, '$0.01'],
        [0.42, '$0.42'],
        [1234.5, '$1,234.50'],
    ])('writes %d as %s', (amount, text) => {
        expect(formatCost(amount)).toBe(text);
    });
});

describe('context', () => {
    it('measures how full the window is, from 0 to 1', () => {
        expect(contextShare({ used: 50_000, limit: 200_000 })).toBe(0.25);
        expect(contextShare({ used: 250_000, limit: 200_000 })).toBe(1);
        expect(contextShare({ used: -1, limit: 200_000 })).toBe(0);
        expect(contextShare({ used: 10, limit: 0 })).toBe(1);
    });

    /*
     | A window past four fifths full is getting tight, and past 95% it is
     | about to run out.
     */
    it.each([
        [0, 'ok'],
        [159_999, 'ok'],
        [160_000, 'high'],
        [189_999, 'high'],
        [190_000, 'full'],
        [300_000, 'full'],
    ] as const)('calls %d of 200k tokens %s', (used, level) => {
        expect(contextLevel({ used, limit: 200_000 })).toBe(level);
    });
});
