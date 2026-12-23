import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    chooseTickStep,
    DAY,
    HOUR,
    MIN_TICK_PX,
    MINUTE,
    majorCells,
    minorTicks,
    heap,
    packLanes,
    SECOND,
    TICK_STEPS,
    timelineWindow,
    zoneOffset,
} from './timeline-scale';
import type { TickStep } from './timeline-scale';

/** 14:00 UTC on Tuesday, December 22nd 2026: 9 AM in New York, 7:30 PM in Kolkata. */
const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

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

const step = (ms: number): TickStep => TICK_STEPS.find((candidate) => candidate.ms === ms)!;

/** The pixels per millisecond at which `ms` takes `px` pixels. */
const scale = (px: number, ms: number) => px / ms;

describe('chooseTickStep', () => {
    /*
     | The axis fits the span shown, from seconds to days: the step is the
     | smallest whose ticks stand far enough apart for their labels, and the
     | header's top row groups them by the next unit up.
     */
    it.each([
        ['a second at 70px', scale(70, SECOND), SECOND, 'minute'],
        ['a second at 20px', scale(20, SECOND), 5 * SECOND, 'minute'],
        ['a minute at 80px', scale(80, MINUTE), MINUTE, 'hour'],
        ['a minute at 10px', scale(10, MINUTE), 10 * MINUTE, 'hour'],
        ['an hour at 100px', scale(100, HOUR), HOUR, 'day'],
        ['an hour at 12px', scale(12, HOUR), 6 * HOUR, 'day'],
        ['a day at 100px', scale(100, DAY), DAY, 'month'],
        ['a day at 20px', scale(20, DAY), 7 * DAY, 'month'],
    ])('picks the step for %s', (_case, pxPerMs, ms, major) => {
        const chosen = chooseTickStep(pxPerMs);

        expect(chosen.ms).toBe(ms);
        expect(chosen.major).toBe(major);
        expect(chosen.ms * pxPerMs).toBeGreaterThanOrEqual(MIN_TICK_PX);
    });

    /* A week too narrow: a month, then a quarter, then a year, then several years. */
    it.each([
        ['a day at 2.5px', scale(2.5, DAY), 1],
        ['a day at 2px', scale(2, DAY), 3],
        ['a year at 70px', scale(70, 365 * DAY), 12],
        ['a year at 20px', scale(20, 365 * DAY), 60],
        ['a year at 0.01px', scale(0.01, 365 * DAY), 120_000],
    ])('takes a step of months or years for %s', (_case, pxPerMs, months) => {
        const chosen = chooseTickStep(pxPerMs);

        expect(chosen.months).toBe(months);
        expect(chosen.ms * pxPerMs).toBeGreaterThanOrEqual(MIN_TICK_PX);
    });

    it('takes a second at most, however far in', () => {
        expect(chooseTickStep(scale(5_000, SECOND)).ms).toBe(SECOND);
    });

    it('takes a year for a scale that is not a positive number', () => {
        expect(chooseTickStep(0).months).toBe(12);
        expect(chooseTickStep(Number.NaN).months).toBe(12);
    });
});

describe('zoneOffset', () => {
    it.each([
        ['UTC', 0],
        ['America/New_York', -5 * HOUR],
        ['Asia/Kolkata', 5.5 * HOUR],
    ])('gives %s its offset', (zone, offset) => {
        expect(zoneOffset(T0, zone)).toBe(offset);
    });

    /* As formatClockTime reads a zone: an empty or unknown one is UTC. */
    it.each(['', 'Not/AZone'])('reads %j as UTC', (zone) => {
        expect(zoneOffset(T0, zone)).toBe(0);
    });

    it('takes the viewer’s own zone without one', () => {
        setMachineTimeZone('Asia/Kolkata');

        expect(zoneOffset(T0)).toBe(5.5 * HOUR);
    });

    it('follows a zone’s clock change', () => {
        expect(zoneOffset(Date.UTC(2026, 6, 1, 12), 'America/New_York')).toBe(-4 * HOUR);
    });
});

const ticksOf = (from: number, to: number, ms: number, zone?: string) =>
    minorTicks(from, to, step(ms), zone).map((tick) => [new Date(tick.ms).toISOString(), tick.label]);

describe('minorTicks', () => {
    it('ticks on the seconds, labelled by the second', () => {
        expect(ticksOf(T0 + 2_500, T0 + 21_000, 5 * SECOND, 'UTC')).toEqual([
            ['2026-12-22T14:00:05.000Z', ':05'],
            ['2026-12-22T14:00:10.000Z', ':10'],
            ['2026-12-22T14:00:15.000Z', ':15'],
            ['2026-12-22T14:00:20.000Z', ':20'],
        ]);
    });

    it('ticks on the minutes, labelled by the zone’s clock', () => {
        expect(ticksOf(T0 + MINUTE, T0 + 16 * MINUTE, 5 * MINUTE, 'America/New_York')).toEqual([
            ['2026-12-22T14:05:00.000Z', '9:05'],
            ['2026-12-22T14:10:00.000Z', '9:10'],
            ['2026-12-22T14:15:00.000Z', '9:15'],
        ]);
    });

    /* Kolkata is 5½ hours ahead of UTC: its hours start on UTC's half hours. */
    it('ticks on the zone’s own hours', () => {
        expect(ticksOf(T0, T0 + 3 * HOUR, HOUR, 'Asia/Kolkata')).toEqual([
            ['2026-12-22T14:30:00.000Z', '8 PM'],
            ['2026-12-22T15:30:00.000Z', '9 PM'],
            ['2026-12-22T16:30:00.000Z', '10 PM'],
        ]);
    });

    it('labels midnight and noon by the twelve-hour clock', () => {
        expect(ticksOf(Date.UTC(2026, 11, 22, 23), Date.UTC(2026, 11, 23, 12), 12 * HOUR, 'UTC')).toEqual([
            ['2026-12-23T00:00:00.000Z', '12 AM'],
            ['2026-12-23T12:00:00.000Z', '12 PM'],
        ]);
    });

    it('ticks on the days, labelled by the date', () => {
        expect(ticksOf(T0, Date.UTC(2026, 11, 25), DAY, 'UTC')).toEqual([
            ['2026-12-23T00:00:00.000Z', 'Dec 23'],
            ['2026-12-24T00:00:00.000Z', 'Dec 24'],
            ['2026-12-25T00:00:00.000Z', 'Dec 25'],
        ]);
    });

    it('ticks a week at a time on Mondays', () => {
        expect(ticksOf(T0, Date.UTC(2027, 0, 20), 7 * DAY, 'UTC')).toEqual([
            ['2026-12-28T00:00:00.000Z', 'Dec 28'],
            ['2027-01-04T00:00:00.000Z', 'Jan 4'],
            ['2027-01-11T00:00:00.000Z', 'Jan 11'],
            ['2027-01-18T00:00:00.000Z', 'Jan 18'],
        ]);
    });

    /* On March 8th 2026 New York's clocks go from 2 AM straight to 3 AM. */
    it('skips the hour a zone’s clocks jump over', () => {
        expect(
            ticksOf(Date.UTC(2026, 2, 8, 5), Date.UTC(2026, 2, 8, 9), HOUR, 'America/New_York'),
        ).toEqual([
            ['2026-03-08T05:00:00.000Z', '12 AM'],
            ['2026-03-08T06:00:00.000Z', '1 AM'],
            ['2026-03-08T07:00:00.000Z', '3 AM'],
            ['2026-03-08T08:00:00.000Z', '4 AM'],
            ['2026-03-08T09:00:00.000Z', '5 AM'],
        ]);
    });

    it('ticks in the viewer’s own zone without one', () => {
        setMachineTimeZone('Asia/Kolkata');

        expect(ticksOf(T0, T0 + 3 * HOUR, HOUR)).toEqual(ticksOf(T0, T0 + 3 * HOUR, HOUR, 'Asia/Kolkata'));
    });

    it('ticks in UTC for an empty or unknown zone', () => {
        expect(ticksOf(T0, T0 + 2 * HOUR, HOUR, '')).toEqual(ticksOf(T0, T0 + 2 * HOUR, HOUR, 'UTC'));
        expect(ticksOf(T0, T0 + 2 * HOUR, HOUR, 'Not/AZone')).toEqual(ticksOf(T0, T0 + 2 * HOUR, HOUR, 'UTC'));
    });

    it('ticks a range of one moment once, and a backward range not at all', () => {
        expect(minorTicks(T0, T0, step(SECOND), 'UTC')).toEqual([{ ms: T0, label: ':00' }]);
        expect(minorTicks(T0 + 1, T0, step(SECOND), 'UTC')).toEqual([]);
    });

    it('stops at a thousand ticks', () => {
        expect(minorTicks(T0, T0 + 10 * DAY, step(SECOND), 'UTC')).toHaveLength(1_000);
    });
});

const cellsOf = (from: number, to: number, ms: number, zone?: string) =>
    majorCells(from, to, step(ms), zone).map((cell) => [
        new Date(cell.start).toISOString(),
        new Date(cell.end).toISOString(),
        cell.label,
    ]);

describe('majorCells', () => {
    it('groups second ticks by the minute, clipped to the range', () => {
        expect(cellsOf(T0 + 30 * SECOND, T0 + 150 * SECOND, 5 * SECOND, 'UTC')).toEqual([
            ['2026-12-22T14:00:30.000Z', '2026-12-22T14:01:00.000Z', '2:00 PM'],
            ['2026-12-22T14:01:00.000Z', '2026-12-22T14:02:00.000Z', '2:01 PM'],
            ['2026-12-22T14:02:00.000Z', '2026-12-22T14:02:30.000Z', '2:02 PM'],
        ]);
    });

    it('groups minute ticks by the zone’s hour, with its date', () => {
        expect(cellsOf(T0 - 30 * MINUTE, T0 + 70 * MINUTE, 5 * MINUTE, 'America/New_York')).toEqual([
            ['2026-12-22T13:30:00.000Z', '2026-12-22T14:00:00.000Z', 'Dec 22, 8 AM'],
            ['2026-12-22T14:00:00.000Z', '2026-12-22T15:00:00.000Z', 'Dec 22, 9 AM'],
            ['2026-12-22T15:00:00.000Z', '2026-12-22T15:10:00.000Z', 'Dec 22, 10 AM'],
        ]);
    });

    it('groups hour ticks by the day', () => {
        expect(cellsOf(T0, Date.UTC(2026, 11, 23, 6), 3 * HOUR, 'UTC')).toEqual([
            ['2026-12-22T14:00:00.000Z', '2026-12-23T00:00:00.000Z', 'Tue, Dec 22'],
            ['2026-12-23T00:00:00.000Z', '2026-12-23T06:00:00.000Z', 'Wed, Dec 23'],
        ]);
    });

    it('groups day ticks by the month', () => {
        expect(cellsOf(Date.UTC(2026, 11, 20), Date.UTC(2027, 0, 10), DAY, 'UTC')).toEqual([
            ['2026-12-20T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 'December 2026'],
            ['2027-01-01T00:00:00.000Z', '2027-01-10T00:00:00.000Z', 'January 2027'],
        ]);
    });

    it('gives no cells for a backward range', () => {
        expect(majorCells(T0 + 1, T0, step(SECOND), 'UTC')).toEqual([]);
    });
});

describe('packLanes', () => {
    it('keeps bars one after another in one lane', () => {
        expect(
            packLanes([
                { start: 0, end: 10 },
                { start: 10, end: 20 },
                { start: 20, end: 30 },
            ]),
        ).toEqual({ lanes: [0, 0, 0], count: 1 });
    });

    /* A stage's visit, and the two command runs inside it. */
    it('puts a bar that overlaps another in the next lane free', () => {
        expect(
            packLanes([
                { start: 0, end: 100 },
                { start: 5, end: 40 },
                { start: 50, end: 90 },
            ]),
        ).toEqual({ lanes: [0, 1, 1], count: 2 });
    });

    it('packs by start, whatever order the bars come in', () => {
        expect(
            packLanes([
                { start: 50, end: 90 },
                { start: 0, end: 100 },
                { start: 5, end: 40 },
            ]),
        ).toEqual({ lanes: [1, 0, 1], count: 2 });
    });

    it('keeps the given order for bars that start together', () => {
        expect(
            packLanes([
                { start: 0, end: 50 },
                { start: 0, end: 100 },
            ]),
        ).toEqual({ lanes: [0, 1], count: 2 });
    });

    it('counts one lane for no bars', () => {
        expect(packLanes([])).toEqual({ lanes: [], count: 1 });
    });
});

describe('timelineWindow', () => {
    it('is null with nothing to show', () => {
        expect(timelineWindow([])).toBeNull();
    });

    it('spans the first start to the last end, with a little room either side', () => {
        expect(
            timelineWindow([
                { start: T0 + 20_000, end: T0 + 100_000 },
                { start: T0, end: T0 + 30_000 },
            ]),
        ).toEqual({ start: T0 - 2_000, end: T0 + 102_000 });
    });

    it('counts a bar with no end as ending where it starts', () => {
        expect(timelineWindow([{ start: T0, end: null }, { start: T0 + 50_000, end: null }])).toEqual({
            start: T0 - 1_000,
            end: T0 + 51_000,
        });
    });

    it('shows at least ten seconds', () => {
        expect(timelineWindow([{ start: T0, end: T0 + 1_000 }])).toEqual({
            start: T0 - 200,
            end: T0 + 10_200,
        });
    });
});

/*
 | A loop that never ends would hang the test run rather than fail it. Each
 | zone read spends from a budget, and one past it throws, so such a loop
 | fails the test that runs it.
 */
function withinBudget<T>(read: () => T, calls = 200_000): T {
    let left = calls;
    const spend = () => {
        left -= 1;

        if (left < 0) {
            throw new Error(`More than ${calls} zone reads: a loop that does not end.`);
        }
    };
    const offset = Date.prototype.getTimezoneOffset;
    const parts = Intl.DateTimeFormat.prototype.formatToParts;
    const spies = [
        vi.spyOn(Date.prototype, 'getTimezoneOffset').mockImplementation(function (this: Date) {
            spend();

            return offset.call(this);
        }),
        vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(function (
            this: Intl.DateTimeFormat,
            date?: Date | number,
        ) {
            spend();

            return parts.call(this, date);
        }),
    ];

    try {
        return read();
    } finally {
        spies.forEach((spy) => spy.mockRestore());
    }
}

/** The furthest a Date holds a moment from the epoch, either way. */
const FURTHEST = 8.64e15;

describe('the scale at the ends of what a Date holds', () => {
    it.each([undefined, 'UTC'])('gives no ticks or cells for a range it cannot read, in %s', (zone) => {
        withinBudget(() => {
            expect(minorTicks(Number.NaN, Number.NaN, TICK_STEPS[0], zone)).toEqual([]);
            expect(minorTicks(0, Number.POSITIVE_INFINITY, TICK_STEPS[0], zone)).toEqual([]);
            expect(majorCells(Number.NaN, Number.NaN, TICK_STEPS[0], zone)).toEqual([]);
        });
    });

    it.each([undefined, 'UTC', 'America/New_York', 'Asia/Kolkata'])(
        'ticks the last and the first seconds a Date holds, and returns, in %s',
        (zone) => {
            withinBudget(() => {
                for (const [from, to] of [
                    [FURTHEST - 10_200, FURTHEST],
                    [-FURTHEST, -FURTHEST + 10_200],
                ]) {
                    expect(Array.isArray(minorTicks(from, to, step(SECOND), zone))).toBe(true);
                    expect(Array.isArray(majorCells(from, to, step(SECOND), zone))).toBe(true);
                }
            });
        },
    );

    it('reads no offset for a time that is no moment, rather than throw', () => {
        for (const ms of [Number.NaN, 1e20, -1e20, FURTHEST + 1]) {
            expect(zoneOffset(ms, 'UTC')).toBe(0);
            expect(zoneOffset(ms, 'America/New_York')).toBe(0);
            expect(zoneOffset(ms)).toBe(0);
        }
    });

    it('keeps the window, room and all, inside what a Date holds', () => {
        expect(timelineWindow([{ start: FURTHEST - 1_000, end: FURTHEST - 500 }])!.end).toBeLessThanOrEqual(FURTHEST);
        expect(timelineWindow([{ start: -FURTHEST, end: -FURTHEST + 10 }])!.start).toBeGreaterThanOrEqual(-FURTHEST);
    });

    /* A spread into Math.min or Math.max overflows the stack past about 120,000 arguments. */
    it('takes the window of 200,000 bars', () => {
        const spans = Array.from({ length: 200_000 }, (_, i) => ({ start: T0 + i, end: T0 + i + 1 }));

        expect(timelineWindow(spans)).toEqual({ start: T0 - 4_000, end: T0 + 204_000 });
    });
});

/*
 | At a clock change the wall clock skips an hour (spring forward) or runs
 | one twice (fall back). Ticks fall on the zone's own minutes, hours and
 | days through both, each labelled by the wall clock at its moment.
 */
describe('the scale at a zone’s clock change', () => {
    /* Berlin falls back at 01:00Z on October 25th 2026: 03:00 summer time becomes 02:00 winter time. */
    it('ticks both runs of an hour the clocks go through twice, by the second', () => {
        const berlin = (from: string, to: string) =>
            minorTicks(Date.parse(from), Date.parse(to), step(5 * SECOND), 'Europe/Berlin');

        expect(berlin('2026-10-25T00:30:00Z', '2026-10-25T00:31:00Z')).toHaveLength(13);
        expect(berlin('2026-10-25T00:50:00Z', '2026-10-25T00:51:00Z')).toHaveLength(13);
        expect(
            ticksOf(Date.parse('2026-10-25T01:30:00Z'), Date.parse('2026-10-25T01:30:10Z'), 5 * SECOND, 'Europe/Berlin'),
        ).toEqual([
            ['2026-10-25T01:30:00.000Z', ':00'],
            ['2026-10-25T01:30:05.000Z', ':05'],
            ['2026-10-25T01:30:10.000Z', ':10'],
        ]);
    });

    /* New York falls back at 06:00Z on November 1st 2026: 1 AM comes twice, an hour apart. */
    it('ticks the second 1 AM of New York’s fall back, by the hour and by the minute', () => {
        expect(ticksOf(Date.UTC(2026, 10, 1, 4), Date.UTC(2026, 10, 1, 8), HOUR, 'America/New_York')).toEqual([
            ['2026-11-01T04:00:00.000Z', '12 AM'],
            ['2026-11-01T05:00:00.000Z', '1 AM'],
            ['2026-11-01T06:00:00.000Z', '1 AM'],
            ['2026-11-01T07:00:00.000Z', '2 AM'],
            ['2026-11-01T08:00:00.000Z', '3 AM'],
        ]);
        expect(
            minorTicks(Date.UTC(2026, 10, 1, 6, 30), Date.UTC(2026, 10, 1, 6, 32), step(MINUTE), 'America/New_York').map(
                (tick) => tick.label,
            ),
        ).toEqual(['1:30', '1:31', '1:32']);
    });

    it('gives each run of a repeated minute its own header cell, none ending before it starts', () => {
        const cells = majorCells(
            Date.UTC(2026, 10, 1, 6, 30),
            Date.UTC(2026, 10, 1, 6, 31, 30),
            step(5 * SECOND),
            'America/New_York',
        );

        expect(cells.map((cell) => [new Date(cell.start).toISOString(), new Date(cell.end).toISOString(), cell.label])).toEqual([
            ['2026-11-01T06:30:00.000Z', '2026-11-01T06:31:00.000Z', '1:30 AM'],
            ['2026-11-01T06:31:00.000Z', '2026-11-01T06:31:30.000Z', '1:31 AM'],
        ]);
    });

    /* New York springs forward at 07:00Z on March 8th 2026: 2 AM never comes. */
    it('gives no header cell to an hour the clocks skip', () => {
        expect(cellsOf(Date.UTC(2026, 2, 8, 5), Date.UTC(2026, 2, 8, 9), 5 * MINUTE, 'America/New_York')).toEqual([
            ['2026-03-08T05:00:00.000Z', '2026-03-08T06:00:00.000Z', 'Mar 8, 12 AM'],
            ['2026-03-08T06:00:00.000Z', '2026-03-08T07:00:00.000Z', 'Mar 8, 1 AM'],
            ['2026-03-08T07:00:00.000Z', '2026-03-08T08:00:00.000Z', 'Mar 8, 3 AM'],
            ['2026-03-08T08:00:00.000Z', '2026-03-08T09:00:00.000Z', 'Mar 8, 4 AM'],
        ]);
    });

    /* Santiago springs forward at 04:00Z on September 6th 2026, from midnight straight to 1 AM. */
    it('starts a day whose midnight the clocks skip at the jump', () => {
        const cells = cellsOf(Date.UTC(2026, 8, 5, 12), Date.UTC(2026, 8, 6, 12), 3 * HOUR, 'America/Santiago');

        expect(cells.map(([, , label]) => label)).toEqual(['Sat, Sep 5', 'Sun, Sep 6']);
        expect(cells[1][0]).toBe('2026-09-06T04:00:00.000Z');
        expect(cells[0][1]).toBe('2026-09-06T04:00:00.000Z');
    });

    /*
     | A point the clocks skip is ticked at the jump; the points after it are
     | the zone's own again, not a step on from the jump. New York skips 2 AM
     | (an even hour) and lands on 3 AM (an odd one); Santiago's day after the
     | skipped midnight starts at its own midnight.
     */
    it('ticks on the zone’s grid again after a point the clocks skip', () => {
        expect(
            ticksOf(Date.UTC(2026, 2, 8, 3), Date.UTC(2026, 2, 8, 13), 2 * HOUR, 'America/New_York').map(([, label]) => label),
        ).toEqual(['10 PM', '12 AM', '3 AM', '4 AM', '6 AM', '8 AM']);

        const cells = cellsOf(Date.UTC(2026, 8, 5, 12), Date.UTC(2026, 8, 8, 12), 3 * HOUR, 'America/Santiago');

        expect(cells.find(([, , label]) => label === 'Mon, Sep 7')![0]).toBe('2026-09-07T03:00:00.000Z');
    });

    /* Lord Howe moves its clocks on by half an hour, from 2:00 to 2:30, at 15:30Z on October 3rd 2026. */
    it('ticks on the hour after Lord Howe’s half-hour jump', () => {
        const ticks = ticksOf(Date.UTC(2026, 9, 3, 13, 30), Date.UTC(2026, 9, 3, 18), HOUR, 'Australia/Lord_Howe');

        expect(ticks.filter(([ms]) => ms > '2026-10-03T15:30:00.000Z')).toEqual([
            ['2026-10-03T16:00:00.000Z', '3 AM'],
            ['2026-10-03T17:00:00.000Z', '4 AM'],
            ['2026-10-03T18:00:00.000Z', '5 AM'],
        ]);
    });
});

/*
 | A run of months or years ticks by the month, the quarter or the year,
 | and by several years when even a year is too close for its label.
 */
describe('the scale of a long run', () => {
    it('ticks a run of three years on a 1,022px axis far enough apart for their labels', () => {
        const pxPerMs = 1_022 / (3 * 365 * DAY);
        const chosen = chooseTickStep(pxPerMs);

        expect(chosen.ms * pxPerMs).toBeGreaterThanOrEqual(MIN_TICK_PX);

        const ticks = minorTicks(T0, T0 + 3 * 365 * DAY, chosen, 'UTC');

        for (let i = 1; i < ticks.length; i += 1) {
            expect((ticks[i].ms - ticks[i - 1].ms) * pxPerMs).toBeGreaterThanOrEqual(MIN_TICK_PX);
        }
    });

    it('ticks by the month on the first of each, grouped by the year', () => {
        const pxPerMs = 80 / (28 * DAY);
        const chosen = chooseTickStep(pxPerMs);

        expect(ticksOf(Date.UTC(2026, 10, 15), Date.UTC(2027, 1, 10), chosen.ms, 'UTC')).toEqual([
            ['2026-12-01T00:00:00.000Z', 'Dec'],
            ['2027-01-01T00:00:00.000Z', 'Jan'],
            ['2027-02-01T00:00:00.000Z', 'Feb'],
        ]);
        expect(majorCells(Date.UTC(2026, 10, 15), Date.UTC(2027, 1, 10), chosen, 'UTC').map((cell) => cell.label)).toEqual([
            '2026',
            '2027',
        ]);
    });

    /* A bar that starts at the epoch, as a database's default would, and one that ends now. */
    it('ticks the whole axis of a run from the epoch to now, far enough apart for their labels', () => {
        const window = timelineWindow([{ start: 0, end: T0 }])!;
        const pxPerMs = 1_022 / (window.end - window.start);
        const chosen = chooseTickStep(pxPerMs);
        const ticks = minorTicks(window.start, window.end, chosen, 'UTC');

        expect(ticks.length).toBeGreaterThan(1);
        expect(ticks[ticks.length - 1].ms).toBeGreaterThan(window.end - 1.01 * chosen.ms);

        for (let i = 1; i < ticks.length; i += 1) {
            expect((ticks[i].ms - ticks[i - 1].ms) * pxPerMs).toBeGreaterThanOrEqual(MIN_TICK_PX);
        }
    });
});

describe('packing lanes', () => {
    /*
     | A bar is drawn at least a few pixels wide: a gate answered in the
     | second it opened, and a command that starts in that second, would sit
     | one on the other in one lane.
     */
    it('packs a bar by the stretch it is drawn over, at least the length given', () => {
        expect(
            packLanes(
                [
                    { start: 1_000, end: 1_000 },
                    { start: 1_000, end: 61_000 },
                ],
                500,
            ),
        ).toEqual({ lanes: [0, 1], count: 2 });
    });

    /*
     | Packing n bars that all overlap takes about n log n, not n². Counted
     | in reads of the bars' times rather than timed, so a busy machine
     | cannot pass or fail it: four times the bars may take about four times
     | the reads (and a little more), not sixteen.
     */
    it('packs many overlapping bars in about n log n reads of their times', () => {
        let reads = 0;
        const time = (ms: number) => ({
            valueOf: () => {
                reads += 1;

                return ms;
            },
        });
        const readsFor = (count: number) => {
            reads = 0;
            packLanes(Array.from({ length: count }, (_, i) => ({ start: time(i), end: time(1e9) })) as never);

            return reads;
        };
        const small = readsFor(1_000);
        const large = readsFor(4_000);

        expect(large / small).toBeLessThan(8);
        expect(large).toBeLessThan(4_000 * 64);
    });
});

/*
 | The heaps under packLanes: a push and a pop each take about log n
 | comparisons, so n of each take a small multiple of n log n. Counted
 | through the comparator, so a heap that sorted on each push would fail
 | it, where the reads of packLanes' input would not notice.
 */
describe('heap', () => {
    it('pushes and pops 4,000 items in order, in at most 4·n·log2(n) comparisons', () => {
        const n = 4_000;
        let comparisons = 0;
        const items = heap<number>((a, b) => {
            comparisons += 1;

            return a < b;
        });
        /* 4,000 numbers in a scrambled order: 7,919 is prime, so i·7,919 mod 4,000 visits each once. */
        const values = Array.from({ length: n }, (_, i) => (i * 7_919) % n);

        values.forEach((value) => items.push(value));

        const popped: number[] = [];

        while (items.size() > 0) {
            popped.push(items.pop());
        }

        expect(popped).toEqual([...values].sort((a, b) => a - b));
        expect(comparisons).toBeLessThanOrEqual(4 * n * Math.log2(n));
    });
});
