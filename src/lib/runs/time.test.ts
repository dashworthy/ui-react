import { afterEach, describe, expect, it, vi } from 'vitest';
import { runsToNow, spanMs, spanOf, toMs } from './time';
import type { RunStatus } from './types';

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

describe('toMs', () => {
    it.each([
        ['an ISO string with Z', '2026-12-22T14:00:00Z', T0],
        ['an ISO string with an offset', '2026-12-22T09:00:00-05:00', T0],
        ['an ISO string with milliseconds', '2026-12-22T14:00:00.250Z', T0 + 250],
        ['epoch milliseconds', T0, T0],
        ['a Date', new Date(T0), T0],
    ])('reads %s', (_case, moment, expected) => {
        expect(toMs(moment)).toBe(expected);
    });

    /*
     | As the grid reads database moments: one with no offset is UTC, whether
     | written with a T or a space, so a Laravel timestamp is not shifted by
     | the viewer's zone. The machine is put in a zone that is not UTC, or a
     | runner in UTC could not tell.
     */
    it.each(['2026-12-22T14:00:00', '2026-12-22 14:00:00', '2026-12-22 14:00'])(
        'reads %s, which names no offset, as UTC',
        (moment) => {
            setMachineTimeZone('Asia/Kolkata');

            expect(toMs(moment)).toBe(T0);
        },
    );

    /*
     | Databases write a moment with an offset as `2026-12-22 14:03:07+00`:
     | a space, an hour-only offset, maybe microseconds. Only the ISO form,
     | with a T and an offset of hours and minutes, is read alike by every
     | browser, so that is all the browser's own parser is handed.
     */
    it.each([
        ['2026-12-22 14:00:00+00', T0],
        ['2026-12-22T14:00:00+00', T0],
        ['2026-12-22 09:00:00-05', T0],
        ['2026-12-22 19:30:00+0530', T0],
        ['2026-12-22 19:30:00+05:30', T0],
        ['2026-12-22 14:00:00Z', T0],
        ['2026-12-22 14:00:00.250Z', T0 + 250],
        ['2026-12-22 14:00:00.250123+00', T0 + 250],
        ['2026-12-22 14:00+00', T0],
    ])('reads %s, which has an offset, in the form every browser reads', (moment, expected) => {
        const parse = vi.spyOn(Date, 'parse');

        try {
            expect(toMs(moment)).toBe(expected);
            parse.mock.calls.forEach(([text]) =>
                expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|[+-]\d{2}:\d{2})$/),
            );
        } finally {
            parse.mockRestore();
        }
    });

    it.each([
        ['null', null],
        ['undefined', undefined],
        ['words', 'soon'],
        ['an empty string', ''],
        ['an invalid Date', new Date('nope')],
        ['NaN', Number.NaN],
        ['Infinity', Number.POSITIVE_INFINITY],
    ])('has no moment for %s', (_case, moment) => {
        expect(toMs(moment)).toBeNull();
    });

    /*
     | Only the ISO and database forms are read. Any other string would go to
     | the browser's own parser, which reads one with no offset in the
     | viewer's zone, not UTC, and each browser in its own way.
     */
    it.each(['2026/12/22 14:03:07', 'Tue, 22 Dec 2026 14:03:07', 'December 22, 2026 14:03:07', '2026-12-22'])(
        'has no moment for %s, which is neither ISO nor a database moment',
        (moment) => {
            setMachineTimeZone('America/New_York');

            expect(toMs(moment)).toBeNull();
        },
    );

    /*
     | A Date holds a moment up to 8.64e15 ms either side of the epoch. A
     | number past that, such as epoch nanoseconds (OpenTelemetry's
     | startTimeUnixNano), is no moment, and writing it would throw.
     */
    it.each([
        ['1e20', 1e20],
        ['9e15', 9e15],
        ['-1e20', -1e20],
        ['epoch nanoseconds', 1_766_412_187_000_000_000],
    ])('has no moment for %s, past what a Date holds', (_case, moment) => {
        expect(toMs(moment)).toBeNull();
    });

    it('reads the furthest moments a Date holds', () => {
        expect(toMs(8.64e15)).toBe(8.64e15);
        expect(toMs(-8.64e15)).toBe(-8.64e15);
    });
});

describe('spanOf', () => {
    const now = T0 + 90_000;
    const part = (status: RunStatus, start?: number | null, end?: number | null) => ({
        status,
        start,
        end,
    });

    it('runs a finished part from its start to its end', () => {
        expect(spanOf(part('done', T0, T0 + 65_000), now)).toEqual({
            start: T0,
            end: T0 + 65_000,
            live: false,
        });
    });

    it.each(['running', 'needs-person', 'waiting'] as const)(
        'runs a %s part with no end up to now, live',
        (status) => {
            expect(spanOf(part(status, T0), now)).toEqual({ start: T0, end: now, live: true });
        },
    );

    it('keeps the end a live part was given', () => {
        expect(spanOf(part('running', T0, T0 + 5_000), now)).toEqual({
            start: T0,
            end: T0 + 5_000,
            live: false,
        });
    });

    /*
     | An ended part that does not say when it ended has a start but no
     | known length: its time is unknown, not zero and not up to now.
     */
    it('leaves the end unknown for an ended part with none', () => {
        expect(spanOf(part('failed', T0), now)).toEqual({ start: T0, end: null, live: false });
    });

    it('has no span for a part not started, even one given a start', () => {
        expect(spanOf(part('not-started', T0), now)).toBeNull();
    });

    it('has no span without a start', () => {
        expect(spanOf(part('done', null, T0), now)).toBeNull();
    });

    /*
     | A viewer's clock a little behind the server's puts now before a part's
     | start; the span is empty rather than negative.
     */
    it('never ends before it starts', () => {
        expect(spanOf(part('running', T0), T0 - 3_000)).toEqual({ start: T0, end: T0, live: true });
        expect(spanOf(part('done', T0, T0 - 1), now)).toEqual({ start: T0, end: T0, live: false });
    });

    it('reads its moments in any form', () => {
        expect(
            spanOf({ status: 'done', start: '2026-12-22T14:00:00Z', end: new Date(T0 + 1_000) }, now),
        ).toEqual({ start: T0, end: T0 + 1_000, live: false });
    });
});

describe('runsToNow', () => {
    it('is true for a live part that says no end it can read, with or without a start', () => {
        expect(runsToNow({ status: 'running' })).toBe(true);
        expect(runsToNow({ status: 'waiting', end: 'not a moment' })).toBe(true);
        expect(runsToNow({ status: 'needs-person' })).toBe(true);
    });

    it('is false for a part that has ended, or says when it ended', () => {
        expect(runsToNow({ status: 'done' })).toBe(false);
        expect(runsToNow({ status: 'running', end: '2026-12-22T14:00:00Z' })).toBe(false);
        expect(runsToNow({ status: 'not-started' })).toBe(false);
    });
});

describe('spanMs', () => {
    it('measures a span', () => {
        expect(spanMs({ start: T0, end: T0 + 1_500, live: false })).toBe(1_500);
    });

    it('has no length for no span or an unknown end', () => {
        expect(spanMs(null)).toBeNull();
        expect(spanMs({ start: T0, end: null, live: false })).toBeNull();
    });
});
