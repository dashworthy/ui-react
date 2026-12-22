import { isLive } from './status';
import type { RunMoment, RunPart } from './types';

/*
 | A date and time as a database or ISO writes it: a T or a space between the
 | two, seconds and a fraction maybe, and an offset maybe, as Z, ±HH, ±HHMM or
 | ±HH:MM. One that names no offset is UTC, as the grid reads a database
 | moment.
 */
const MOMENT =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * The ISO form of a moment `MOMENT` matches: a T, a fraction of at most three
 * digits and an offset of hours and minutes, which every browser reads alike.
 */
function isoOf(match: RegExpExecArray): string {
    const [, date, time, seconds, fraction, offset] = match;
    const secondsPart = seconds === undefined ? '' : `:${seconds}`;
    const fractionPart =
        seconds === undefined || fraction === undefined
            ? ''
            : `.${fraction.slice(0, 3).padEnd(3, '0')}`;

    return `${date}T${time}${secondsPart}${fractionPart}${isoOffset(offset)}`;
}

function isoOffset(offset: string | undefined): string {
    if (offset === undefined || offset.toUpperCase() === 'Z') {
        return 'Z';
    }

    const digits = offset.slice(1).replace(':', '');

    return `${offset[0]}${digits.slice(0, 2)}:${digits.slice(2) || '00'}`;
}

/**
 * Milliseconds since the epoch of a moment, or null when it is missing or
 * cannot be read. A string with no offset is UTC, and one with a space for
 * its T or an hour-only offset is read as its ISO form.
 */
export function toMs(moment: RunMoment | null | undefined): number | null {
    if (moment === null || moment === undefined) {
        return null;
    }

    if (typeof moment === 'number') {
        return Number.isFinite(moment) ? moment : null;
    }

    if (moment instanceof Date) {
        const ms = moment.getTime();

        return Number.isNaN(ms) ? null : ms;
    }

    const text = moment.trim();
    const match = MOMENT.exec(text);
    const ms = Date.parse(match ? isoOf(match) : text);

    return Number.isNaN(ms) ? null : ms;
}

/**
 * When a part ran, in epoch milliseconds. `end` is null when an ended part
 * does not say when it ended; `live` when its time runs up to now.
 */
export type RunSpan = {
    start: number;
    end: number | null;
    live: boolean;
};

/**
 * True when `part` is live and says no end: whatever time it has runs up to
 * now. It may have no start of its own, like a branch between commands.
 */
export function runsToNow(part: Pick<RunPart, 'status' | 'end'>): boolean {
    return isLive(part.status) && toMs(part.end) === null;
}

/**
 * When `part` ran, as of `now`: from its start to its end, or, while it is
 * live with no end, to now. Null for a part not started or with no start.
 * The end is never before the start, as a viewer's clock may lag the
 * server's.
 */
export function spanOf(
    part: Pick<RunPart, 'status' | 'start' | 'end'>,
    now: number,
): RunSpan | null {
    const start = toMs(part.start);

    if (start === null || part.status === 'not-started') {
        return null;
    }

    const end = toMs(part.end);

    if (end !== null) {
        return { start, end: Math.max(end, start), live: false };
    }

    if (isLive(part.status)) {
        return { start, end: Math.max(now, start), live: true };
    }

    return { start, end: null, live: false };
}

/** How long a span lasted, or null for no span or one whose end is unknown. */
export function spanMs(span: RunSpan | null): number | null {
    return span === null || span.end === null ? null : span.end - span.start;
}
