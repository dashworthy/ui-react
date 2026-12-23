import { describe, expect, it } from 'vitest';
import { axisTicks, formatAxisTime, handoffPath, lanesLive, lanesWindow, nearestBlock, placeSpan } from './lanes';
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

    it('takes the largest step for a window too long for any', () => {
        expect(ticksOf(400 * DAY).step).toBe(30 * DAY);
    });
});

describe('formatAxisTime', () => {
    it('writes seconds for a step under a minute, minutes under a day, and the date from a day', () => {
        expect(formatAxisTime(T0 + 5 * SECOND, 5 * SECOND, 'UTC')).toBe('2:00:05 PM');
        expect(formatAxisTime(T0 + 5 * MINUTE, 5 * MINUTE, 'UTC')).toBe('2:05 PM');
        expect(formatAxisTime(T0, DAY, 'UTC')).toBe('Dec 22');
    });

    it('writes the time in the zone given, and in UTC for one the browser does not know', () => {
        expect(formatAxisTime(T0, MINUTE, 'America/New_York')).toBe('9:00 AM');
        expect(formatAxisTime(T0, MINUTE, 'Mars/Olympus')).toBe('2:00 PM');
        expect(formatAxisTime(T0, MINUTE, '')).toBe('2:00 PM');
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
