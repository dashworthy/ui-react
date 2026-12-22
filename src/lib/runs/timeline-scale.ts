import type { RunSpan } from './time';

/*
 | The ./timeline Gantt's time axis: the step its ticks are on, the ticks and
 | the header's top-row cells in a zone's wall clock, the window a run's bars
 | are shown in, and the lanes a row's overlapping bars are stacked into.
 */

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** What the header's top row groups a step's ticks by. */
export type MajorUnit = 'minute' | 'hour' | 'day' | 'month';

/** A distance between two ticks, and the unit the top row groups its ticks by. */
export type TickStep = {
    ms: number;
    major: MajorUnit;
};

/** The steps an axis can tick on, shortest first. */
export const TICK_STEPS: readonly TickStep[] = [
    ...[1, 2, 5, 10, 15, 30].map((count) => ({ ms: count * SECOND, major: 'minute' as const })),
    ...[1, 2, 5, 10, 15, 30].map((count) => ({ ms: count * MINUTE, major: 'hour' as const })),
    ...[1, 2, 3, 6, 12].map((count) => ({ ms: count * HOUR, major: 'day' as const })),
    ...[1, 2, 7].map((count) => ({ ms: count * DAY, major: 'month' as const })),
];

/** The fewest pixels between two ticks, so that their labels do not run into each other. */
export const MIN_TICK_PX = 64;

/** The most a tick list holds, so that a scale gone wrong cannot hang the page. */
const MAX_TICKS = 1_000;

/**
 * The step for an axis at `pxPerMs`: the shortest whose ticks stand at least
 * `MIN_TICK_PX` apart, or the longest when none does.
 */
export function chooseTickStep(pxPerMs: number): TickStep {
    const longest = TICK_STEPS[TICK_STEPS.length - 1];

    if (!(pxPerMs > 0)) {
        return longest;
    }

    return TICK_STEPS.find((step) => step.ms * pxPerMs >= MIN_TICK_PX) ?? longest;
}

/** The formatters made so far, by zone, to read a zone's wall clock. */
const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
    let formatter = zoneFormatters.get(timeZone);

    if (!formatter) {
        const options: Intl.DateTimeFormatOptions = {
            hourCycle: 'h23',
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

/**
 * How far `timeZone`'s wall clock is ahead of UTC at `ms`, in milliseconds:
 * the viewer's own zone without one, and UTC for an empty zone or one the
 * browser does not know, as `formatClockTime` reads a zone.
 */
export function zoneOffset(ms: number, timeZone?: string): number {
    if (timeZone === undefined) {
        return -new Date(ms).getTimezoneOffset() * MINUTE;
    }

    const parts = Object.fromEntries(
        zoneFormatter(timeZone)
            .formatToParts(ms)
            .map((part) => [part.type, Number(part.value)]),
    );
    const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);

    return wall - Math.floor(ms / SECOND) * SECOND;
}

/** The wall-clock time at `ms` in `timeZone`, as an epoch moment read in UTC. */
function toWall(ms: number, timeZone: string | undefined): number {
    return ms + zoneOffset(ms, timeZone);
}

/**
 * The moment `timeZone`'s wall clock reads `wall`. A time the clocks jump
 * over comes out as the moment after the jump's start.
 */
function fromWall(wall: number, timeZone: string | undefined): number {
    return wall - zoneOffset(wall - zoneOffset(wall, timeZone), timeZone);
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

/** A wall-clock date, short: `Dec 22`. */
export function formatWallDate(wall: number): string {
    const parts = partsOf(wall);

    return `${MONTHS[parts.month]} ${parts.day}`;
}

/** A tick's label for a step: `:05` by the second, `9:05` by the minute, `2 PM` by the hour, `Dec 22` by the day. */
function minorLabel(wall: number, step: TickStep): string {
    const parts = partsOf(wall);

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

/** A top-row cell's label: `2:03 PM`, `Dec 22, 2 PM`, `Tue, Dec 22` or `December 2026`. */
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
    }
}

/** Week ticks fall on Mondays: the epoch was a Thursday, four days before one. */
const MONDAY = 4 * DAY;

/** The first wall-clock time a step's ticks fall on at or after `wall`. */
function firstTickWall(wall: number, step: TickStep): number {
    const origin = step.ms === 7 * DAY ? MONDAY : 0;

    return Math.ceil((wall - origin) / step.ms) * step.ms + origin;
}

/** A tick on the axis: its moment and its label. */
export type Tick = {
    ms: number;
    label: string;
};

/**
 * The ticks from `from` to `to`, both included, on `step`'s boundaries in
 * `timeZone`'s wall clock (the viewer's own zone without one), labelled by
 * that clock. At most a thousand.
 */
export function minorTicks(from: number, to: number, step: TickStep, timeZone?: string): Tick[] {
    const ticks: Tick[] = [];

    for (
        let wall = firstTickWall(toWall(from, timeZone), step);
        ticks.length < MAX_TICKS;
        wall += step.ms
    ) {
        const ms = fromWall(wall, timeZone);

        if (ms > to) {
            break;
        }

        // A time the clocks jump over lands on a tick already taken.
        if (ms >= from && (ticks.length === 0 || ms > ticks[ticks.length - 1].ms)) {
            ticks.push({ ms, label: minorLabel(toWall(ms, timeZone), step) });
        }
    }

    return ticks;
}

/** The start of the wall-clock `unit` that holds `wall`. */
function unitStart(wall: number, unit: MajorUnit): number {
    if (unit === 'month') {
        const parts = partsOf(wall);

        return Date.UTC(parts.year, parts.month, 1);
    }

    const length = unit === 'minute' ? MINUTE : unit === 'hour' ? HOUR : DAY;

    return Math.floor(wall / length) * length;
}

/** The start of the wall-clock `unit` after the one that starts at `start`. */
function nextUnit(start: number, unit: MajorUnit): number {
    if (unit === 'month') {
        const parts = partsOf(start);

        return Date.UTC(parts.year, parts.month + 1, 1);
    }

    return start + (unit === 'minute' ? MINUTE : unit === 'hour' ? HOUR : DAY);
}

/** A cell of the header's top row: the stretch of one unit, clipped to the range shown. */
export type MajorCell = {
    start: number;
    end: number;
    label: string;
};

/**
 * The header's top row from `from` to `to`: a cell for each of `step`'s
 * major unit (a minute, an hour, a day, a month) in `timeZone`'s wall clock,
 * labelled by it, the first and last clipped to the range.
 */
export function majorCells(from: number, to: number, step: TickStep, timeZone?: string): MajorCell[] {
    const cells: MajorCell[] = [];

    if (to < from) {
        return cells;
    }

    for (
        let wall = unitStart(toWall(from, timeZone), step.major);
        cells.length < MAX_TICKS;
        wall = nextUnit(wall, step.major)
    ) {
        const start = fromWall(wall, timeZone);

        if (start >= to) {
            break;
        }

        const end = fromWall(nextUnit(wall, step.major), timeZone);

        cells.push({
            start: Math.max(start, from),
            end: Math.min(end, to),
            label: majorLabel(wall, step.major),
        });
    }

    return cells;
}

/** A bar's stretch, for packing: where it starts and ends, in epoch milliseconds. */
export type LaneSpan = {
    start: number;
    end: number;
};

/**
 * The lane each bar of a row goes in: bars taken in order of start (in the
 * order given, for bars that start together), each into the first lane whose
 * last bar has ended by its start. A stage's visit and the command runs inside
 * it then sit one above the other. `count` is at least one.
 */
export function packLanes(spans: readonly LaneSpan[]): { lanes: number[]; count: number } {
    const lanes: number[] = new Array(spans.length);
    const laneEnds: number[] = [];
    const order = spans.map((_, index) => index).sort((a, b) => spans[a].start - spans[b].start || a - b);

    for (const index of order) {
        const { start, end } = spans[index];
        let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);

        if (lane === -1) {
            lane = laneEnds.length;
            laneEnds.push(end);
        } else {
            laneEnds[lane] = end;
        }

        lanes[index] = lane;
    }

    return { lanes, count: Math.max(1, laneEnds.length) };
}

/** The shortest window shown, so a run of a moment is not stretched across the axis. */
export const MIN_WINDOW_MS = 10 * SECOND;

/** The room left either side of the bars, as a share of the window. */
const WINDOW_ROOM = 0.02;

/**
 * The stretch of time the axis shows at its widest: from the first start to
 * the last end (a bar with no end counting as ending where it starts), at
 * least ten seconds, with 2% of room either side. Null with nothing to show.
 */
export function timelineWindow(
    spans: readonly Pick<RunSpan, 'start' | 'end'>[],
): { start: number; end: number } | null {
    if (spans.length === 0) {
        return null;
    }

    const first = Math.min(...spans.map((span) => span.start));
    const last = Math.max(...spans.map((span) => span.end ?? span.start));
    const length = Math.max(last - first, MIN_WINDOW_MS);
    const room = length * WINDOW_ROOM;

    return { start: first - room, end: first + length + room };
}
