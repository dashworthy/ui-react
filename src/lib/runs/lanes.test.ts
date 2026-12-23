import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    axisTicks,
    cleanLanes,
    formatAxisTime,
    handoffPath,
    handoffStart,
    lanesLive,
    lanesWindow,
    nearestBlock,
    placeSpan,
    tickCount,
} from './lanes';
import type { RunLane, RunPart, RunStatus } from './types';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();

const block = (id: string, status: RunStatus, start?: number, end?: number): RunPart => ({
    id,
    name: id,
    status,
    start: start === undefined ? undefined : at(start),
    end: end === undefined ? undefined : at(end),
});

const lane = (id: string, ...blocks: RunPart[]): RunLane => ({ id, name: id, blocks });

describe('lanesLive', () => {
    it('is true while a block has started and runs to now', () => {
        expect(lanesLive([lane('a', block('x', 'done', 0, 60)), lane('b', block('y', 'running', 30))])).toBe(true);
    });

    /*
     | A gate waiting on a person and a wait on another run tick as running
     | work does: their time runs to now.
     */
    it.each<RunStatus>(['needs-person', 'waiting'])('counts a %s block with no end as live', (status) => {
        expect(lanesLive([lane('a', block('x', status, 0))])).toBe(true);
    });

    it('is false when every block has ended, has an end, or has not started', () => {
        expect(
            lanesLive([
                lane('a', block('x', 'done', 0, 60), block('y', 'running', 60, 90)),
                lane('b', block('z', 'not-started'), block('w', 'running')),
            ]),
        ).toBe(false);
    });
});

describe('lanesWindow', () => {
    /*
     | By default the window holds all of the lanes' time: from the first
     | start to now while anything is live, so live blocks reach its right
     | edge.
     */
    it('runs from the first start to now while a block is live', () => {
        const lanes = [lane('a', block('x', 'done', 0, 60)), lane('b', block('y', 'running', 30))];

        expect(lanesWindow(lanes, T0 + 120 * SECOND)).toEqual({ start: T0, end: T0 + 120 * SECOND, live: true });
    });

    /* On a server, and while a page hydrates, there is no now (see `useNow`): a live block is an instant at its start. */
    it('counts a live block as an instant at its start, and is not live, with no now', () => {
        const lanes = [lane('a', block('x', 'done', 0, 60)), lane('b', block('y', 'running', 90))];

        expect(lanesWindow(lanes, null)).toEqual({ start: T0, end: T0 + 90 * SECOND, live: false });
        expect(lanesWindow(lanes, null, 30 * MINUTE)).toEqual({
            start: T0 + 90 * SECOND - 30 * MINUTE,
            end: T0 + 90 * SECOND,
            live: false,
        });
        expect(lanesWindow([lane('a', block('x', 'not-started'))], null, 30 * MINUTE)).toBeNull();
    });

    /* A host's data may hold more blocks than one call takes arguments: the window's ends are found in a loop. */
    it('finds the window of more blocks than a call takes arguments', () => {
        const many: RunPart[] = Array.from({ length: 300_000 }, (_, index) => ({
            id: `b${index}`,
            name: `b${index}`,
            status: 'done',
            start: T0 + index,
            end: T0 + index + 1,
        }));

        expect(lanesWindow([{ id: 'a', name: 'a', blocks: many }], null)).toEqual({ start: T0, end: T0 + 300_000, live: false });
    });

    it('ends at the last end once nothing is live', () => {
        const lanes = [lane('a', block('x', 'done', 0, 60)), lane('b', block('y', 'failed', 30, 90))];

        expect(lanesWindow(lanes, T0 + DAY)).toEqual({ start: T0, end: T0 + 90 * SECOND, live: false });
    });

    /*
     | The app's `windowMs`, such as a host's last half hour, sets how much
     | time shows: it ends where the window would anyway, and starts that
     | long before.
     */
    it('shows the last windowMs when given one', () => {
        const lanes = [lane('a', block('x', 'done', 0, 60), block('y', 'running', 60))];

        expect(lanesWindow(lanes, T0 + HOUR, 30 * MINUTE)).toEqual({
            start: T0 + 30 * MINUTE,
            end: T0 + HOUR,
            live: true,
        });
    });

    it('ends no earlier than a live block’s start, as a viewer’s clock may lag the server’s', () => {
        const lanes = [lane('a', block('x', 'running', 60))];

        expect(lanesWindow(lanes, T0)).toEqual({ start: T0 + 60 * SECOND, end: T0 + 61 * SECOND, live: true });
    });

    it('takes a block with no end and not live as an instant at its start', () => {
        const lanes = [lane('a', block('x', 'done', 0, 10), block('y', 'failed', 40))];

        expect(lanesWindow(lanes, T0 + HOUR)).toEqual({ start: T0, end: T0 + 40 * SECOND, live: false });
    });

    it('gives a window a second long when everything happened at one instant', () => {
        expect(lanesWindow([lane('a', block('x', 'done', 0, 0))], T0 + HOUR)).toEqual({
            start: T0,
            end: T0 + SECOND,
            live: false,
        });
    });

    it('ends a given window at now when nothing has started yet', () => {
        expect(lanesWindow([lane('a', block('x', 'not-started'))], T0, 30 * MINUTE)).toEqual({
            start: T0 - 30 * MINUTE,
            end: T0,
            live: false,
        });
    });

    it('has no window when nothing has started and none is given', () => {
        expect(lanesWindow([], T0)).toBeNull();
        expect(lanesWindow([lane('a', block('x', 'not-started'))], T0)).toBeNull();
    });

    it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])('ignores a windowMs of %s', (windowMs) => {
        const lanes = [lane('a', block('x', 'done', 0, 60))];

        expect(lanesWindow(lanes, T0, windowMs)).toEqual({ start: T0, end: T0 + 60 * SECOND, live: false });
    });
});

describe('placeSpan', () => {
    const window = { start: T0, end: T0 + 100 * SECOND, live: false };

    it('places a span by its share of the window, in percent', () => {
        expect(placeSpan({ start: T0 + 10 * SECOND, end: T0 + 35 * SECOND, live: false }, window)).toEqual({
            left: 10,
            width: 25,
            clippedStart: false,
            clippedEnd: false,
        });
    });

    /*
     | A block that started before the window shows only the part inside
     | it, marked as clipped, so the view can say it began earlier.
     */
    it('clips a span that crosses the window’s start or end', () => {
        expect(placeSpan({ start: T0 - 50 * SECOND, end: T0 + 20 * SECOND, live: false }, window)).toEqual({
            left: 0,
            width: 20,
            clippedStart: true,
            clippedEnd: false,
        });
        expect(placeSpan({ start: T0 + 90 * SECOND, end: T0 + 150 * SECOND, live: false }, window)).toEqual({
            left: 90,
            width: 10,
            clippedStart: false,
            clippedEnd: true,
        });
    });

    it('places nothing wholly outside the window', () => {
        expect(placeSpan({ start: T0 - 50 * SECOND, end: T0 - SECOND, live: false }, window)).toBeNull();
        expect(placeSpan({ start: T0 + 101 * SECOND, end: T0 + 120 * SECOND, live: false }, window)).toBeNull();
    });

    it('places a span with no end as an instant at its start', () => {
        expect(placeSpan({ start: T0 + 50 * SECOND, end: null, live: false }, window)).toEqual({
            left: 50,
            width: 0,
            clippedStart: false,
            clippedEnd: false,
        });
    });
});

describe('axisTicks', () => {
    const ticksOf = (length: number, start = T0) => axisTicks({ start, end: start + length, live: false });

    /*
     | The axis fits the span shown, from seconds to days: the step is the
     | smallest round one that splits it into at most six.
     */
    it.each([
        [20 * SECOND, 5 * SECOND],
        [90 * SECOND, 15 * SECOND],
        [30 * MINUTE, 5 * MINUTE],
        [2 * HOUR, 30 * MINUTE],
        [26 * HOUR, 6 * HOUR],
        [5 * DAY, DAY],
    ])('picks a round step for a window %i ms long', (length, step) => {
        expect(ticksOf(length).step).toBe(step);
    });

    it('puts ticks on whole steps inside the window', () => {
        const { ticks } = ticksOf(30 * MINUTE, T0 + 2 * MINUTE);

        expect(ticks).toEqual([5, 10, 15, 20, 25, 30].map((minutes) => T0 + minutes * MINUTE));
    });

    /* Past a week the steps are calendar months, then years, so a long window keeps to a few ticks. */
    it('steps by months, then years, for a long window', () => {
        expect(ticksOf(400 * DAY, Date.UTC(2026, 0, 15)).ticks.length).toBeLessThanOrEqual(6);
        expect(axisTicks({ start: Date.UTC(2026, 0, 15), end: Date.UTC(2027, 1, 20), live: false }, 'UTC').ticks).toEqual(
            [Date.UTC(2026, 3, 1), Date.UTC(2026, 6, 1), Date.UTC(2026, 9, 1), Date.UTC(2027, 0, 1)],
        );
    });

    /*
     | One bad timestamp (Go's zero time, epoch 0, a moment at the edge of
     | what a Date holds) must not flood the axis: whatever the window, it
     | keeps to `most` ticks, and never more than 24.
     */
    it.each([
        ['Go’s zero time', Date.parse('0001-01-01T00:00:00Z')],
        ['epoch 0', 0],
        ['the first moment a Date holds', -8.64e15],
    ])('keeps a window from %s to now to a few ticks', (_name, start) => {
        expect(axisTicks({ start, end: T0, live: false }).ticks.length).toBeLessThanOrEqual(6);
        expect(axisTicks({ start, end: T0, live: false }, 'UTC', 24).ticks.length).toBeLessThanOrEqual(24);
        expect(axisTicks({ start, end: T0, live: false }, 'UTC', 1_000).ticks.length).toBeLessThanOrEqual(24);
    });

    it('takes no ticks of a window that is not a stretch of time', () => {
        expect(axisTicks({ start: Number.NaN, end: T0, live: false }).ticks).toEqual([]);
        expect(axisTicks({ start: 0, end: Number.POSITIVE_INFINITY, live: false }).ticks).toEqual([]);
    });

    /* The view's own zone: day ticks fall on its midnight, hour ticks on its whole hours. */
    it('puts day ticks on midnight and hour ticks on the hour in the zone given', () => {
        const days = axisTicks({ start: T0, end: T0 + 5 * DAY, live: false }, 'America/New_York');

        expect(days.step).toBe(DAY);
        expect(days.ticks.map((tick) => formatAxisTime(tick, MINUTE, 'America/New_York'))).toEqual(
            Array(days.ticks.length).fill('12:00 AM'),
        );

        const hours = axisTicks({ start: T0, end: T0 + 5 * HOUR, live: false }, 'Asia/Kolkata');

        expect(hours.step).toBe(HOUR);
        expect(hours.ticks.map((tick) => formatAxisTime(tick, MINUTE, 'Asia/Kolkata')).every((text) => text.endsWith(':00 PM') || text.endsWith(':00 AM'))).toBe(true);
    });
});

describe('tickCount', () => {
    /* An axis label is about 64 px wide: as many fit as the width holds, from 2 to 24, and 6 before it is measured. */
    it('fits a tick to each 64 px, from 2 to 24, and 6 with no width', () => {
        expect(tickCount(0)).toBe(6);
        expect(tickCount(100)).toBe(2);
        expect(tickCount(464)).toBe(7);
        expect(tickCount(10_000)).toBe(24);
        expect(tickCount(Number.NaN)).toBe(6);
    });
});

describe('formatAxisTime', () => {
    it('writes seconds for a step under a minute, minutes under a day, and the date from a day', () => {
        expect(formatAxisTime(T0 + 5 * SECOND, 5 * SECOND, 'UTC')).toBe('2:00:05 PM');
        expect(formatAxisTime(T0 + 5 * MINUTE, 5 * MINUTE, 'UTC')).toBe('2:05 PM');
        expect(formatAxisTime(T0, DAY, 'UTC')).toBe('Dec 22');
    });

    it('writes nothing for a moment past what a Date holds, rather than throw', () => {
        expect(formatAxisTime(8.64e15 + 1, MINUTE, 'UTC')).toBe('');
        expect(formatAxisTime(Number.NaN, DAY)).toBe('');
    });

    it('writes months and years for long steps', () => {
        expect(formatAxisTime(Date.UTC(2026, 3, 1), 91 * DAY, 'UTC')).toBe('Apr 2026');
        expect(formatAxisTime(Date.UTC(2030, 0, 1), 5 * 365 * DAY, 'UTC')).toBe('2030');
    });

    /* Some ICU versions put a narrow no-break space (U+202F) before AM or PM: it is written as a plain space. */
    describe('with an ICU that writes a narrow space', () => {
        afterEach(() => vi.restoreAllMocks());

        it('writes a plain space before AM or PM', () => {
            const format = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')!.get!;

            const prototype = Intl.DateTimeFormat.prototype as unknown as { format: unknown };

            vi.spyOn(prototype, 'format', 'get').mockImplementation(function (this: Intl.DateTimeFormat) {
                const real = format.call(this) as (ms: number) => string;

                return (ms: number) => real(ms).replace(' ', '\u202f');
            });

            expect(formatAxisTime(T0 + 7 * MINUTE + 3 * SECOND, 30 * MINUTE + 1, 'Europe/Lisbon')).toBe('2:07 PM');
        });
    });

    it('writes the time in the zone given, and in UTC for one the browser does not know', () => {
        expect(formatAxisTime(T0, MINUTE, 'America/New_York')).toBe('9:00 AM');
        expect(formatAxisTime(T0, MINUTE, 'Mars/Olympus')).toBe('2:00 PM');
        expect(formatAxisTime(T0, MINUTE, '')).toBe('2:00 PM');
    });
});

describe('lanesWindow bounds', () => {
    const live = [lane('a', block('r', 'running', -1))];

    /* A host's windowMs may be anything: it is held to a second at least and 366 days at most. */
    it.each([
        [1, SECOND],
        [Number.MAX_SAFE_INTEGER, 366 * DAY],
        [1e16, 366 * DAY],
        [1e300, 366 * DAY],
    ])('holds a windowMs of %s to %s', (windowMs, length) => {
        const window = lanesWindow(live, T0, windowMs)!;

        expect(window.end - window.start).toBe(length);
    });

    /* Without a windowMs the window holds the lanes' time, 366 days of it at most, ending at now while live. */
    it('shows at most the last 366 days of the lanes’ time', () => {
        const lanes = [lane('a', { id: 'old', name: 'old', status: 'done', start: '0001-01-01T00:00:00Z' }), ...live];

        expect(lanesWindow(lanes, T0)).toEqual({ start: T0 - 366 * DAY, end: T0, live: true });
    });

    it('keeps the window inside what a Date holds', () => {
        const atEnd = [lane('a', { id: 'e', name: 'e', status: 'done', start: 8.64e15 })];
        const atStart = [lane('a', { id: 's', name: 's', status: 'done', start: -8.64e15, end: -8.64e15 + SECOND / 2 })];

        for (const window of [lanesWindow(atEnd, null)!, lanesWindow(atStart, null)!, lanesWindow(live, T0, 1e300)!]) {
            expect(window.start).toBeGreaterThanOrEqual(-8.64e15);
            expect(window.end).toBeLessThanOrEqual(8.64e15);
            expect(window.end).toBeGreaterThan(window.start);
        }
    });

    /* A block that says it ends far past now is cut at now, a minute later at most, as a viewer's clock may lag. */
    it('ends at now, a minute later at most', () => {
        const future = [lane('a', { id: 'f', name: 'f', status: 'done', start: at(0), end: at(10 * 86_400) })];

        expect(lanesWindow(future, T0 + 10 * SECOND)!.end).toBe(T0 + 70 * SECOND);
    });
});

describe('cleanLanes', () => {
    /*
     | Ids are meant to be unique. As the run model does, the first lane of an
     | id and the first block of an id, across every lane, are kept, and the
     | later ones are left out and named.
     */
    it('keeps the first lane and the first block of each id', () => {
        const { lanes, duplicates } = cleanLanes([
            lane('a', block('x', 'done', 0, 1), block('x', 'done', 2, 3)),
            lane('b', block('x', 'done', 4, 5), block('y', 'done', 6, 7)),
            lane('a', block('z', 'done', 8, 9)),
        ]);

        expect(lanes.map((each) => [each.id, each.blocks.map((part) => part.id)])).toEqual([
            ['a', ['x']],
            ['b', ['y']],
        ]);
        expect(duplicates).toEqual({ lanes: ['a'], blocks: ['x', 'x'] });
    });

    /* A host's JSON may hold anything: what is not a lane or a block is left out, and blocks that are not a list are none. */
    it('leaves out what is not a lane or a block, and reads blocks that are not a list as none', () => {
        const { lanes } = cleanLanes([
            null,
            'lane',
            { id: 'w', name: 'W', blocks: [null, 7, { name: 'no id' }, { id: 'ok', name: 'ok', status: 'done' }] },
            { id: 'v', name: 'V', blocks: null },
            { id: 'u', name: 'U', blocks: 'abc' },
            { name: 'no id', blocks: [] },
        ] as unknown as RunLane[]);

        expect(lanes.map((each) => [each.id, each.blocks.map((part) => part.id)])).toEqual([
            ['w', ['ok']],
            ['v', []],
            ['u', []],
        ]);
        expect(cleanLanes(null as unknown as RunLane[]).lanes).toEqual([]);
        expect(cleanLanes('abc' as unknown as RunLane[]).lanes).toEqual([]);
    });

    it('takes a numeric id as its text, and keeps the lanes it was given when nothing is left out', () => {
        const given = [lane('a', block('x', 'done', 0, 1))];

        expect(cleanLanes(given).lanes[0]).toBe(given[0]);
        expect(cleanLanes([{ id: 7, name: 'n', blocks: [{ id: 8, name: 'b', status: 'done' }] }] as unknown as RunLane[]).lanes).toEqual([
            { id: '7', name: 'n', blocks: [{ id: '8', name: 'b', status: 'done' }] },
        ]);
    });
});

describe('handoffStart', () => {
    const giver = { start: T0, end: T0 + 600 * SECOND, live: true };

    /* A giver that is still live hands work on at the handoff's moment, never at now. */
    it('starts a handoff at its moment, inside the giver’s time', () => {
        expect(handoffStart(giver, T0 + 60 * SECOND, T0 + 60 * SECOND)).toBe(T0 + 60 * SECOND);
        expect(handoffStart(giver, T0 - 60 * SECOND, T0 + 60 * SECOND)).toBe(T0);
        expect(handoffStart(giver, T0 + 900 * SECOND, T0 + 60 * SECOND)).toBe(T0 + 600 * SECOND);
    });

    it('starts a handoff with no moment at the earlier of the giver’s end and the receiver’s start', () => {
        expect(handoffStart(giver, null, T0 + 200 * SECOND)).toBe(T0 + 200 * SECOND);
        expect(handoffStart({ start: T0, end: T0 + 100 * SECOND, live: false }, null, T0 + 200 * SECOND)).toBe(T0 + 100 * SECOND);
        expect(handoffStart({ start: T0, end: null, live: false }, null, T0 + 200 * SECOND)).toBe(T0);
    });
});

describe('nearestBlock', () => {
    const blocks = [
        { id: 'a', start: 0, end: 10 },
        { id: 'b', start: 20, end: 30 },
        { id: 'c', start: 50, end: 60 },
    ];

    /*
     | Up and Down land on the block in the next lane that shares the most
     | time with the one left, and with none sharing any, on the one whose
     | middle is nearest; the earlier on a tie.
     */
    it('takes the block that shares the most time with the span', () => {
        expect(nearestBlock(blocks, { start: 22, end: 28 })).toBe('b');
        expect(nearestBlock(blocks, { start: 8, end: 30 })).toBe('b');
        expect(nearestBlock(blocks, { start: 5, end: 25 })).toBe('a');
    });

    it('takes the block whose middle is nearest when none shares any time, the earlier on a tie', () => {
        expect(nearestBlock(blocks, { start: 40, end: 44 })).toBe('c');
        expect(nearestBlock(blocks, { start: 15, end: 15 })).toBe('a');
    });

    it('has none for no blocks', () => {
        expect(nearestBlock([], { start: 5, end: 5 })).toBeUndefined();
    });
});

describe('handoffPath', () => {
    /** Every y the path names, control points included. */
    const ys = (path: string) =>
        [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((match) => Number(match[2]));

    /*
     | A handoff along one lane bridges the two blocks inside the lane's own
     | track, above the blocks: it never rises out of the track into the lane
     | above, or into the axis over the first lane.
     */
    it('keeps a handoff along one lane inside the lane’s track', () => {
        const path = handoffPath({ x: 100, top: 50, height: 44 }, { x: 100, top: 50, height: 44 }, true);

        expect(Math.min(...ys(path))).toBeGreaterThanOrEqual(50);
        expect(Math.max(...ys(path))).toBeLessThanOrEqual(50 + 6);
        expect(path.startsWith('M 94 56')).toBe(true);
        expect(path.endsWith('106 56')).toBe(true);
    });

    it('runs a handoff between lanes from the middle of the giver’s lane to the middle of the receiver’s', () => {
        const path = handoffPath({ x: 100, top: 0, height: 40 }, { x: 300, top: 80, height: 40 }, false);

        expect(path).toBe('M 100 20 C 200 20, 200 100, 300 100');
    });
});
