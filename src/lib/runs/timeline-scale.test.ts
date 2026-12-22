import { afterEach, describe, expect, it } from 'vitest';
import {
    chooseTickStep,
    DAY,
    HOUR,
    MIN_TICK_PX,
    MINUTE,
    majorCells,
    minorTicks,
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

    it('takes the largest step when even it is too narrow', () => {
        expect(chooseTickStep(scale(2, DAY)).ms).toBe(7 * DAY);
    });

    it('takes a second at most, however far in', () => {
        expect(chooseTickStep(scale(5_000, SECOND)).ms).toBe(SECOND);
    });

    it('takes the largest step for a scale that is not a positive number', () => {
        expect(chooseTickStep(0).ms).toBe(7 * DAY);
        expect(chooseTickStep(Number.NaN).ms).toBe(7 * DAY);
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
