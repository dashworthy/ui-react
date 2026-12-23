import { isMomentMs } from './time';
import type { RunSpan } from './time';

/*
 | The ./timeline Gantt's time axis: the step its ticks are on, the ticks and
 | the header's top-row cells in a zone's wall clock, the window a run's bars
 | are shown in, and the lanes a row's overlapping bars are stacked into.
 |
 | A wall time is what a zone's clock reads, written as an epoch moment read
 | in UTC; a moment is an instant. They differ by the zone's offset, which
 | changes at a clock change: the wall clock then skips a stretch (spring
 | forward) or reads a stretch twice (fall back). The axis walks moments,
 | not wall times, so both runs of a repeated stretch get their ticks, and
 | labels each tick by the wall clock at its moment.
 */

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** The furthest a Date holds a moment from the epoch, either way. */
const DATE_LIMIT_MS = 8.64e15;

/** What the header's top row groups a step's ticks by. */
export type MajorUnit = 'minute' | 'hour' | 'day' | 'month' | 'year';

/** A distance between two ticks, and the unit the top row groups its ticks by. */
export type TickStep = {
    /** How far apart its ticks are, at the least: a calendar step's shortest, as a month of 28 days. */
    ms: number;
    /** A calendar step's length in months, its ticks on the first of a month; none for a step of fixed length. */
    months?: number;
    /** What the top row groups its ticks by; null for a step of years, whose labels are the years. */
    major: MajorUnit | null;
};

/** The steps an axis can tick on, shortest first; a step of several years is made as an axis needs it. */
export const TICK_STEPS: readonly TickStep[] = [
    ...[1, 2, 5, 10, 15, 30].map((count) => ({ ms: count * SECOND, major: 'minute' as const })),
    ...[1, 2, 5, 10, 15, 30].map((count) => ({ ms: count * MINUTE, major: 'hour' as const })),
    ...[1, 2, 3, 6, 12].map((count) => ({ ms: count * HOUR, major: 'day' as const })),
    ...[1, 2, 7].map((count) => ({ ms: count * DAY, major: 'month' as const })),
    { ms: 28 * DAY, months: 1, major: 'year' },
    /* The shortest three months, February to April. */
    { ms: 89 * DAY, months: 3, major: 'year' },
    { ms: 365 * DAY, months: 12, major: null },
];

/** The fewest pixels between two ticks, so that their labels do not run into each other. */
export const MIN_TICK_PX = 64;

/** The most a tick list holds, so that a scale gone wrong cannot hang the page. */
const MAX_TICKS = 1_000;

/** A step of `count` years. */
const years = (count: number): TickStep => ({ ms: count * 365 * DAY, months: 12 * count, major: null });

/**
 * The step for an axis at `pxPerMs`: the shortest whose ticks stand at least
 * `MIN_TICK_PX` apart. Past a year, a step of 2, 5, 10, 20, 50 or more
 * years, labelling only every few years. A year for a scale that is not a
 * positive number.
 */
export function chooseTickStep(pxPerMs: number): TickStep {
    const longest = TICK_STEPS[TICK_STEPS.length - 1];

    if (!(pxPerMs > 0)) {
        return longest;
    }

    const step = TICK_STEPS.find((candidate) => candidate.ms * pxPerMs >= MIN_TICK_PX);

    if (step !== undefined) {
        return step;
    }

    /* A Date spans about 548,000 years, so the step stops by a million. */
    for (let scale = 1; scale <= 1_000_000; scale *= 10) {
        for (const count of [2, 5, 10]) {
            if (count * scale * longest.ms * pxPerMs >= MIN_TICK_PX) {
                return years(count * scale);
            }
        }
    }

    return years(10_000_000);
}

/** The formatters made so far, by zone, to read a zone's wall clock. */
const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
    let formatter = zoneFormatters.get(timeZone);

    if (!formatter) {
        const options: Intl.DateTimeFormatOptions = {
            hourCycle: 'h23',
            era: 'short',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
        };

        try {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
        } catch {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
        }

        zoneFormatters.set(timeZone, formatter);
    }

    return formatter;
}

/** A UTC moment from its parts, as Date.UTC, but for any year: Date.UTC reads a year under 100 as 1900 and more. */
function utc(year: number, month: number, day = 1, hour = 0, minute = 0, second = 0): number {
    const date = new Date(0);

    date.setUTCFullYear(year, month, day);
    date.setUTCHours(hour, minute, second, 0);

    return date.getTime();
}

/**
 * How far `timeZone`'s wall clock is ahead of UTC at `ms`, in milliseconds:
 * the viewer's own zone without one, and UTC for an empty zone or one the
 * browser does not know, as `formatClockTime` reads a zone. 0 for a time
 * that is no moment, or whose wall time a Date cannot hold, rather than
 * NaN or a throw.
 */
export function zoneOffset(ms: number, timeZone?: string): number {
    if (!isMomentMs(ms)) {
        return 0;
    }

    if (timeZone === undefined) {
        const offset = -new Date(ms).getTimezoneOffset() * MINUTE;

        return Number.isFinite(offset) ? offset : 0;
    }

    const parts = new Map(zoneFormatter(timeZone).formatToParts(ms).map((part) => [part.type, part.value]));
    const year = Number(parts.get('year'));
    const wall = utc(
        /^B/.test(parts.get('era') ?? '') ? 1 - year : year,
        Number(parts.get('month')) - 1,
        Number(parts.get('day')),
        Number(parts.get('hour')),
        Number(parts.get('minute')),
        Number(parts.get('second')),
    );
    const offset = wall - Math.floor(ms / SECOND) * SECOND;

    return Number.isFinite(offset) ? offset : 0;
}

/**
 * The first moment after `from` and no later than `to` at which `timeZone`'s
 * offset is no longer the one it is at `from`. Clocks change on a whole
 * second, so it is found to the second. `to` must have another offset.
 */
function changeBetween(from: number, to: number, timeZone: string | undefined): number {
    const before = zoneOffset(from, timeZone);
    let low = Math.floor(from / SECOND);
    let high = Math.floor(to / SECOND);

    while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);

        if (zoneOffset(middle * SECOND, timeZone) === before) {
            low = middle;
        } else {
            high = middle;
        }
    }

    return high * SECOND;
}

/**
 * The moment `timeZone`'s wall clock reads `wall`: the first of the two for
 * a time the clocks go through twice, and the moment of the jump for a time
 * they skip.
 */
function fromWall(wall: number, timeZone: string | undefined): number {
    const before = zoneOffset(wall - DAY, timeZone);
    const after = zoneOffset(wall + DAY, timeZone);

    if (before === after) {
        return wall - before;
    }

    const [early, late] = before > after ? [wall - before, wall - after] : [wall - after, wall - before];

    if (zoneOffset(early, timeZone) === wall - early) {
        return early;
    }

    if (zoneOffset(late, timeZone) === wall - late) {
        return late;
    }

    /* Skipped: the clocks jump from before the wall time to after it, between the two. */
    return changeBetween(early, late, timeZone);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (value: number) => String(value).padStart(2, '0');

/** The parts of a wall-clock time, read in UTC. */
function partsOf(wall: number) {
    const date = new Date(wall);
    const hour = date.getUTCHours();

    return {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth(),
        day: date.getUTCDate(),
        weekday: date.getUTCDay(),
        hour12: hour % 12 || 12,
        meridiem: hour < 12 ? 'AM' : 'PM',
        minute: date.getUTCMinutes(),
        second: date.getUTCSeconds(),
    };
}

/** A wall-clock date, short: `Dec 22`. Nothing for a time a Date cannot hold. */
export function formatWallDate(wall: number): string {
    if (!isMomentMs(wall)) {
        return '';
    }

    const parts = partsOf(wall);

    return `${MONTHS[parts.month]} ${parts.day}`;
}

/** A tick's label: `:05` by the second, `9:05` by the minute, `2 PM` by the hour, `Dec 22` by the day, `Dec` by the month, `2026` by the year. */
function minorLabel(wall: number, step: TickStep): string {
    const parts = partsOf(wall);

    if (step.months !== undefined) {
        return step.months >= 12 ? String(parts.year) : MONTHS[parts.month];
    }

    if (step.ms < MINUTE) {
        return `:${pad(parts.second)}`;
    }

    if (step.ms < HOUR) {
        return `${parts.hour12}:${pad(parts.minute)}`;
    }

    if (step.ms < DAY) {
        return `${parts.hour12} ${parts.meridiem}`;
    }

    return formatWallDate(wall);
}

/** A top-row cell's label: `2:03 PM`, `Dec 22, 2 PM`, `Tue, Dec 22`, `December 2026` or `2026`. */
function majorLabel(wall: number, unit: MajorUnit): string {
    const parts = partsOf(wall);

    switch (unit) {
        case 'minute':
            return `${parts.hour12}:${pad(parts.minute)} ${parts.meridiem}`;
        case 'hour':
            return `${formatWallDate(wall)}, ${parts.hour12} ${parts.meridiem}`;
        case 'day':
            return `${WEEKDAYS[parts.weekday]}, ${formatWallDate(wall)}`;
        case 'month':
            return `${LONG_MONTHS[parts.month]} ${parts.year}`;
        case 'year':
            return String(parts.year);
    }
}

/** Week ticks fall on Mondays: the epoch was a Thursday, four days before one. */
const MONDAY = 4 * DAY;

/** The first wall time at or after `wall` on a grid of `length` from `origin`. */
function firstOnGrid(wall: number, length: number, origin: number): number {
    return Math.ceil((wall - origin) / length) * length + origin;
}

/** A point of the axis's grid: its moment, and the zone's wall time and offset there. */
type GridPoint = {
    ms: number;
    wall: number;
    offset: number;
};

/**
 * The moments from `from` to `to`, both included, at which the zone's wall
 * clock reads a whole number of `length`s from `origin` (every 5 seconds,
 * every hour, every Monday). It walks from point to point of the wall
 * clock's grid while the offset holds, and at a clock change takes up the
 * grid again from the change: both runs of a repeated hour get their
 * points, a point the clocks skip falls on the moment of the jump, and the
 * points after it are the grid's own again. Points whose
 * wall time a Date cannot hold are left out. Bounded by the steps the range
 * holds, so a range that cannot be read gives none.
 */
function fixedGrid(
    from: number,
    to: number,
    length: number,
    origin: number,
    timeZone: string | undefined,
    limit: number,
): GridPoint[] {
    const points: GridPoint[] = [];

    if (!isMomentMs(from) || !isMomentMs(to) || to < from || !(length > 0)) {
        return points;
    }

    let offset = zoneOffset(from, timeZone);
    /** A moment known to be at `offset`: where a clock change is looked for after. */
    let known = from;
    let ms = firstOnGrid(from + offset, length, origin) - offset;
    /* A step for each point the range holds, and a few for clock changes. */
    const most = Math.ceil((to - from) / length) + 16;

    for (let step = 0; step < most && ms <= to && points.length < limit; step += 1) {
        const here = zoneOffset(ms, timeZone);

        if (here === offset) {
            const wall = ms + offset;

            if (isMomentMs(wall)) {
                points.push({ ms, wall, offset });
            }

            known = ms;
            /*
             | The next point on the zone's grid, not a step on from this one:
             | after a jump to a time off the grid (2:00 skipped to 3:00 with
             | a step of two hours, or Lord Howe's half hour) they differ.
             */
            ms = firstOnGrid(wall + 1, length, origin) - offset;
            continue;
        }

        /*
         | The clocks changed after `known`. The grid goes on from the change:
         | at its next point on the wall clock, or at the change itself when
         | the clocks skip that point.
         */
        const change = changeBetween(known, ms, timeZone);
        const next = zoneOffset(change, timeZone);
        const wall = firstOnGrid(change + Math.min(offset, next), length, origin);

        ms = wall < change + next ? change : wall - next;
        offset = next;
        known = change;
    }

    return points;
}

/** The first of the month that starts a stretch of `months` (a quarter starts in January, April, July or October), at or before `wall`. */
function calendarStart(wall: number, months: number): number {
    const { year, month } = partsOf(wall);
    const count = year * 12 + month;
    const start = count - (((count % months) + months) % months);

    return utc(Math.floor(start / 12), start % 12 < 0 ? (start % 12) + 12 : start % 12);
}

/** The first of the month `months` after the first of the month `wall`. */
function addMonths(wall: number, months: number): number {
    const { year, month } = partsOf(wall);

    return utc(year, month + months);
}

/**
 * The moments from `from` to `to`, both included, at which the zone's wall
 * clock reads midnight on the first of a stretch of `months`. Bounded by
 * the steps the range holds.
 */
function calendarGrid(
    from: number,
    to: number,
    months: number,
    timeZone: string | undefined,
    limit: number,
): GridPoint[] {
    const points: GridPoint[] = [];

    if (!isMomentMs(from) || !isMomentMs(to) || to < from) {
        return points;
    }

    const most = Math.ceil((to - from) / (28 * DAY * months)) + 4;
    let wall = calendarStart(from + zoneOffset(from, timeZone), months);

    for (let step = 0; step < most && isMomentMs(wall) && points.length < limit; step += 1) {
        const ms = fromWall(wall, timeZone);

        if (ms > to) {
            break;
        }

        if (ms >= from) {
            points.push({ ms, wall, offset: wall - ms });
        }

        wall = addMonths(wall, months);
    }

    return points;
}

/** A tick on the axis: its moment and its label. */
export type Tick = {
    ms: number;
    label: string;
};

/**
 * The ticks from `from` to `to`, both included, on `step`'s boundaries in
 * `timeZone`'s wall clock (the viewer's own zone without one), labelled by
 * that clock. At most a thousand, and none for a range that cannot be read.
 */
export function minorTicks(from: number, to: number, step: TickStep, timeZone?: string): Tick[] {
    const points =
        step.months !== undefined
            ? calendarGrid(from, to, step.months, timeZone, MAX_TICKS)
            : fixedGrid(from, to, step.ms, step.ms === 7 * DAY ? MONDAY : 0, timeZone, MAX_TICKS);

    return points.map(({ ms, wall }) => ({ ms, label: minorLabel(wall, step) }));
}

/** A cell of the header's top row: the stretch of one unit, clipped to the range shown. */
export type MajorCell = {
    start: number;
    end: number;
    label: string;
    /** Its unit's wall time and offset: the same as the axis scrolls, and apart for each run of a repeated hour. */
    key: string;
};

const UNIT_MS: Record<'minute' | 'hour' | 'day', number> = { minute: MINUTE, hour: HOUR, day: DAY };

/**
 * The header's top row from `from` to `to`: a cell for each of `step`'s
 * major unit (a minute, an hour, a day, a month, a year) in `timeZone`'s
 * wall clock, labelled by it, the first and last clipped to the range. None
 * for a step of years, and none for a range that cannot be read.
 */
export function majorCells(from: number, to: number, step: TickStep, timeZone?: string): MajorCell[] {
    const unit = step.major;

    if (unit === null || !isMomentMs(from) || !isMomentMs(to) || to < from) {
        return [];
    }

    /* Where each unit starts after `from` and before `to`. */
    const boundaries =
        unit === 'month' || unit === 'year'
            ? calendarGrid(from, to, unit === 'month' ? 1 : 12, timeZone, MAX_TICKS)
            : fixedGrid(from, to, UNIT_MS[unit], 0, timeZone, MAX_TICKS);
    const inside = boundaries.filter((point) => point.ms < to);
    const offset = zoneOffset(from, timeZone);
    const opening: GridPoint[] =
        inside.length > 0 && inside[0].ms === from
            ? []
            : [
                  {
                      ms: from,
                      wall:
                          unit === 'month' || unit === 'year'
                              ? calendarStart(from + offset, unit === 'month' ? 1 : 12)
                              : Math.floor((from + offset) / UNIT_MS[unit]) * UNIT_MS[unit],
                      offset,
                  },
              ];
    const starts = [...opening, ...inside];

    return starts.map((point, index) => ({
        start: point.ms,
        end: index + 1 < starts.length ? starts[index + 1].ms : to,
        label: majorLabel(point.wall, unit),
        key: `${point.wall}${point.offset < 0 ? '' : '+'}${point.offset}`,
    }));
}

/** A bar's stretch, for packing: where it starts and ends, in epoch milliseconds; an end of Infinity for a bar still growing. */
export type LaneSpan = {
    start: number;
    end: number;
};

/** A binary min-heap, by `before`: a push and a pop each take about log n comparisons. Internal: the `./timeline` entry does not export it. */
export function heap<T>(before: (a: T, b: T) => boolean) {
    const items: T[] = [];

    return {
        size: () => items.length,
        peek: () => items[0],
        push(item: T) {
            items.push(item);

            for (let i = items.length - 1; i > 0; ) {
                const parent = (i - 1) >> 1;

                if (!before(items[i], items[parent])) {
                    break;
                }

                [items[i], items[parent]] = [items[parent], items[i]];
                i = parent;
            }
        },
        pop(): T {
            const top = items[0];
            const last = items.pop()!;

            if (items.length > 0) {
                items[0] = last;

                for (let i = 0; ; ) {
                    const [left, right] = [2 * i + 1, 2 * i + 2];
                    let least = i;

                    if (left < items.length && before(items[left], items[least])) {
                        least = left;
                    }

                    if (right < items.length && before(items[right], items[least])) {
                        least = right;
                    }

                    if (least === i) {
                        break;
                    }

                    [items[i], items[least]] = [items[least], items[i]];
                    i = least;
                }
            }

            return top;
        },
    };
}

/**
 * The lane each bar of a row goes in: bars taken in order of start (in the
 * order given, for bars that start together), each into the first lane whose
 * last bar has ended by its start. A stage's visit and the command runs inside
 * it then sit one above the other. A bar takes at least `minLength` of its
 * lane, as a bar is drawn at least a few pixels wide. `count` is at least
 * one. Two heaps, of the lanes in use by when they come free and of the
 * lanes free by number, make it n log n.
 */
export function packLanes(spans: readonly LaneSpan[], minLength = 0): { lanes: number[]; count: number } {
    const lanes: number[] = new Array(spans.length);
    const order = spans.map((_, index) => index).sort((a, b) => spans[a].start - spans[b].start || a - b);
    const busy = heap<{ end: number; lane: number }>((a, b) => a.end < b.end || (a.end === b.end && a.lane < b.lane));
    const free = heap<number>((a, b) => a < b);
    let count = 0;

    for (const index of order) {
        const { start } = spans[index];
        const end = Math.max(spans[index].end, start + minLength);

        while (busy.size() > 0 && busy.peek().end <= start) {
            free.push(busy.pop().lane);
        }

        const lane = free.size() > 0 ? free.pop() : count++;

        busy.push({ end, lane });
        lanes[index] = lane;
    }

    return { lanes, count: Math.max(1, count) };
}

/** The shortest window shown, so a run of a moment is not stretched across the axis. */
export const MIN_WINDOW_MS = 10 * SECOND;

/** The room left either side of the bars, as a share of the window. */
const WINDOW_ROOM = 0.02;

/** A live window grows by a tenth at a time, when now comes within 2% of its end. */
const LIVE_GROWTH = 1.1;
const LIVE_MARGIN = 0.02;

/**
 * The stretch of time the axis shows at its widest: from the first start to
 * the last end (a bar with no end counting as ending where it starts), at
 * least ten seconds, with 2% of room either side. Null with nothing to
 * show. While a bar is `live` (its end is now), the window's length is the
 * shortest of ten seconds times a power of 1.1 that leaves 2% of it ahead
 * of the last end: it grows in steps of a tenth, so most ticks of the clock
 * leave it as it is. It stays within what a Date holds.
 */
export function timelineWindow(
    spans: readonly Pick<RunSpan, 'start' | 'end'>[],
    live = false,
): { start: number; end: number } | null {
    let first = Number.POSITIVE_INFINITY;
    let last = Number.NEGATIVE_INFINITY;

    for (const span of spans) {
        const end = span.end ?? span.start;

        if (span.start < first) {
            first = span.start;
        }

        if (end > last) {
            last = end;
        }
    }

    if (!Number.isFinite(first) || !Number.isFinite(last)) {
        return null;
    }

    let length = Math.max(last - first, MIN_WINDOW_MS);

    if (live) {
        length = MIN_WINDOW_MS;

        while (length * (1 - LIVE_MARGIN) < last - first) {
            length *= LIVE_GROWTH;
        }
    }

    const room = length * WINDOW_ROOM;

    return {
        start: Math.max(-DATE_LIMIT_MS, first - room),
        end: Math.min(DATE_LIMIT_MS, first + length + room),
    };
}
