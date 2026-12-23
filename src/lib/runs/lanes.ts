import { resolveTimeZone } from './format';
import { isMomentMs, spanOf } from './time';
import type { RunSpan } from './time';
import type { RunLane, RunPart } from './types';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The stretch of time a lanes view shows, in epoch milliseconds; `live` while anything in it runs to now. */
export type LanesWindow = {
    start: number;
    end: number;
    live: boolean;
};

/** True while a block in the lanes has started and runs to now. A view's clock ticks only then. */
export function lanesLive(lanes: readonly RunLane[]): boolean {
    return lanes.some((lane) => lane.blocks.some((block) => spanOf(block, 0)?.live === true));
}

/** What the lanes were given, cleaned: the lanes to draw, and the ids left out because they came before. */
export type CleanLanes = {
    lanes: RunLane[];
    duplicates: { lanes: string[]; blocks: string[] };
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isId = (value: unknown): value is string | number => typeof value === 'string' || typeof value === 'number';

/**
 * The lanes as a view draws them. A host's JSON may hold anything, and ids
 * are meant to be unique: as the run model does, an entry that is not an
 * object with a string or number id is left out, `blocks` that is not a
 * list is none, and the first lane of each id and the first block of each
 * id, across every lane, are kept, the later ones named in `duplicates`. A
 * numeric id is read as its text. A lane with nothing left out is the one
 * given.
 */
export function cleanLanes(given: readonly RunLane[]): CleanLanes {
    const lanes: RunLane[] = [];
    const duplicates: CleanLanes['duplicates'] = { lanes: [], blocks: [] };
    const laneIds = new Set<string>();
    const blockIds = new Set<string>();

    if (!Array.isArray(given)) {
        return { lanes, duplicates };
    }

    for (const lane of given as readonly unknown[]) {
        if (!isRecord(lane) || !isId(lane.id)) {
            continue;
        }

        const laneId = String(lane.id);

        if (laneIds.has(laneId)) {
            duplicates.lanes.push(laneId);
            continue;
        }

        laneIds.add(laneId);

        const listed: readonly unknown[] = Array.isArray(lane.blocks) ? lane.blocks : [];
        const blocks: RunPart[] = [];

        for (const block of listed) {
            if (!isRecord(block) || !isId(block.id)) {
                continue;
            }

            const id = String(block.id);

            if (blockIds.has(id)) {
                duplicates.blocks.push(id);
                continue;
            }

            blockIds.add(id);
            blocks.push((block.id === id ? block : { ...block, id }) as RunPart);
        }

        const same = lane.id === laneId && Array.isArray(lane.blocks) && blocks.length === listed.length;

        lanes.push(same ? (lane as unknown as RunLane) : ({ ...lane, id: laneId, blocks } as unknown as RunLane));
    }

    return { lanes, duplicates };
}

/** The furthest a Date holds a moment from the epoch, either way. */
const FURTHEST_MS = 8.64e15;

/** The shortest and longest a window may be: a second, and 366 days. */
const LEAST_WINDOW = SECOND;
const MOST_WINDOW = 366 * DAY;

/** How far past now a window may end, as a viewer's clock may lag the server's. */
const LAG = MINUTE;

const clamp = (value: number, least: number, most: number) => Math.min(Math.max(value, least), most);

/**
 * What the lanes' time is made of, without now: the first start, the last
 * end of the blocks not live (an instant at its start for one with no end),
 * and the last start of those live. A view finds it once per change of the
 * data, and its window at each tick in one step (see `windowOf`).
 */
export type LanesExtent = { first: number; lastEnded: number; lastLive: number; hasLive: boolean };

export function lanesExtent(lanes: readonly RunLane[]): LanesExtent {
    // A loop, not a spread into one call: a host may send more blocks than a call takes arguments.
    const extent: LanesExtent = {
        first: Number.POSITIVE_INFINITY,
        lastEnded: Number.NEGATIVE_INFINITY,
        lastLive: Number.NEGATIVE_INFINITY,
        hasLive: false,
    };

    for (const lane of lanes) {
        for (const block of lane.blocks) {
            const span = spanOf(block, Number.NEGATIVE_INFINITY);

            if (span === null) {
                continue;
            }

            extent.first = Math.min(extent.first, span.start);

            if (span.live) {
                extent.hasLive = true;
                extent.lastLive = Math.max(extent.lastLive, span.start);
            } else {
                extent.lastEnded = Math.max(extent.lastEnded, span.end ?? span.start);
            }
        }
    }

    return extent;
}

/**
 * The stretch of time to show, as of `now`. It ends at the last moment any
 * block reaches: now while a block is live, else the last end (a block with
 * no end counting as an instant at its start), and a minute past now at
 * most, as a viewer's clock may lag the server's. It is `windowMs` long when
 * the app gives a length, held to a second at least and 366 days at most,
 * and else runs from the first start, 366 days back at most. A block that
 * began before it is cut at its start. With a length and nothing started,
 * it ends at now; with neither, there is nothing to show. With no now
 * (null, see `useNow`), a live block counts as an instant at its start and
 * the window is not live, and with nothing started there is nothing to
 * show. It stays inside what a Date holds.
 */
export function lanesWindow(lanes: readonly RunLane[], now: number | null, windowMs?: number): LanesWindow | null {
    return windowOf(lanesExtent(lanes), now, windowMs);
}

/** The window of lanes whose time is `extent` (see `lanesWindow`). */
export function windowOf(extent: LanesExtent, now: number | null, windowMs?: number): LanesWindow | null {
    const given =
        windowMs !== undefined && Number.isFinite(windowMs) && windowMs > 0 ? clamp(windowMs, LEAST_WINDOW, MOST_WINDOW) : null;
    const { first } = extent;

    if (first === Number.POSITIVE_INFINITY) {
        return given === null || now === null ? null : { start: now - given, end: now, live: false };
    }

    const live = extent.hasLive && now !== null;
    let end = live ? Math.max(now!, extent.lastLive) : Math.max(extent.lastEnded, extent.lastLive);

    if (now !== null) {
        end = Math.min(end, now + LAG);
    }

    end = clamp(end, -FURTHEST_MS, FURTHEST_MS);

    const length = given ?? clamp(end - first, 0, MOST_WINDOW);
    let start = Math.max(end - length, -FURTHEST_MS);

    if (end - start < LEAST_WINDOW) {
        end = Math.min(start + LEAST_WINDOW, FURTHEST_MS);
        start = end - LEAST_WINDOW;
    }

    return { start, end, live };
}

/**
 * Where a span sits in a window, in percent of the window's length, and
 * whether it was cut at either edge.
 */
export type SpanPlace = {
    left: number;
    width: number;
    clippedStart: boolean;
    clippedEnd: boolean;
};

/**
 * Where `span` sits in `window`: only the part inside it, marked as clipped
 * where it runs past an edge. A span with no end is an instant at its
 * start. Null for a span wholly outside the window.
 */
export function placeSpan(span: RunSpan, window: LanesWindow): SpanPlace | null {
    const end = span.end ?? span.start;

    if (end < window.start || span.start > window.end) {
        return null;
    }

    const length = window.end - window.start;
    const from = Math.max(span.start, window.start);
    const to = Math.min(end, window.end);

    return {
        left: ((from - window.start) / length) * 100,
        width: ((to - from) / length) * 100,
        clippedStart: span.start < window.start,
        clippedEnd: end > window.end,
    };
}

/** The round steps of a fixed length an axis takes, shortest first. */
const STEPS = [
    SECOND,
    2 * SECOND,
    5 * SECOND,
    10 * SECOND,
    15 * SECOND,
    30 * SECOND,
    MINUTE,
    2 * MINUTE,
    5 * MINUTE,
    10 * MINUTE,
    15 * MINUTE,
    30 * MINUTE,
    HOUR,
    2 * HOUR,
    3 * HOUR,
    6 * HOUR,
    12 * HOUR,
    DAY,
    2 * DAY,
    7 * DAY,
];

/** A month's mean length, to compare a calendar step with a window. */
const MONTH = 30.436875 * DAY;

/** The calendar steps past a week, in months: 1, 2, 3 and 6 months, then 1, 2 and 5 years times each power of ten. */
const MONTH_STEPS = [1, 2, 3, 6, ...[1, 10, 100, 1_000, 10_000, 100_000].flatMap((power) => [12, 24, 60].map((months) => months * power))];

/** Ticks before the axis is measured, and the most it ever takes. */
const DEFAULT_TICKS = 6;
const MOST_TICKS = 24;

/** About how wide a tick's label is, in pixels. */
const TICK_WIDTH = 64;

/** How many ticks fit an axis `width` pixels wide: one per 64 px, 2 at least and 24 at most, and 6 before it is measured. */
export function tickCount(width: number): number {
    return Number.isFinite(width) && width > 0 ? clamp(Math.floor(width / TICK_WIDTH), 2, MOST_TICKS) : DEFAULT_TICKS;
}

/*
 | A zone's wall clock, for ticks on its whole hours, its midnights and its
 | months. One formatter per zone the browser resolves, as the axis labels
 | keep theirs.
 */
const wallFormatters = new Map<string, Intl.DateTimeFormat>();

function wallFormatter(timeZone: string | undefined): Intl.DateTimeFormat {
    const key = timeZone ?? '';
    let formatter = wallFormatters.get(key);

    if (!formatter) {
        const options: Intl.DateTimeFormatOptions = {
            era: 'short',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
            hourCycle: 'h23',
        };

        try {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
        } catch {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
        }

        wallFormatters.set(key, formatter);
    }

    return formatter;
}

type Wall = { year: number; month: number; day: number; hour: number; minute: number; second: number };

/** What the wall clock in `timeZone` reads at `ms`: a year before 1 is 0, -1 and so on. */
function wallOf(ms: number, timeZone: string | undefined): Wall {
    const parts = new Map(wallFormatter(timeZone).formatToParts(ms).map((part) => [part.type, part.value]));
    const year = Number(parts.get('year'));

    return {
        year: parts.get('era') === 'BC' ? 1 - year : year,
        month: Number(parts.get('month')) - 1,
        day: Number(parts.get('day')),
        hour: Number(parts.get('hour')) % 24,
        minute: Number(parts.get('minute')),
        second: Number(parts.get('second')),
    };
}

/** The epoch milliseconds a wall clock reading would be in UTC, or NaN past what a Date holds. */
function utcOf(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number {
    const date = new Date(0);

    date.setUTCFullYear(year, month, day);
    date.setUTCHours(hour, minute, second, 0);

    return date.getTime();
}

/** How far the wall clock in `timeZone` runs ahead of UTC at `ms`; 0 past what a Date holds. */
function offsetAt(ms: number, timeZone: string | undefined): number {
    if (!isMomentMs(ms)) {
        return 0;
    }

    const wall = wallOf(ms, timeZone);

    return utcOf(wall.year, wall.month, wall.day, wall.hour, wall.minute, wall.second) - Math.floor(ms / SECOND) * SECOND;
}

/**
 * The axis for a window: the shortest round step that splits it into at
 * most `most` (6 by default, 24 at most), from a second up to a week, then
 * calendar months and years, and its ticks inside the window, on the
 * step's whole multiples of the wall clock in `timeZone` (the viewer's own
 * without one): hours on the hour, days at midnight, months on the first.
 * `step` is the step's length, a month's mean for a calendar step. A
 * window that is no stretch of time takes no ticks.
 */
export function axisTicks(window: LanesWindow, timeZone?: string, most: number = DEFAULT_TICKS): { step: number; ticks: number[] } {
    const length = window.end - window.start;
    const fits = clamp(Math.floor(most), 1, MOST_TICKS);
    const ticks: number[] = [];

    if (!Number.isFinite(length) || length <= 0 || !isMomentMs(window.start) || !isMomentMs(window.end)) {
        return { step: STEPS[0], ticks };
    }

    const zone = resolveTimeZone(timeZone);
    const origin = offsetAt(window.start, zone);
    const fixed = STEPS.find((candidate) => length / candidate <= fits);
    // Each tick is the instant its wall clock reading falls on, as the zone's offset then has it.
    const instant = (wall: number) => wall - offsetAt(wall - origin, zone);

    if (fixed !== undefined) {
        let wall = Math.ceil((window.start + origin) / fixed) * fixed;

        for (let count = 0; count <= fits + 1; count += 1, wall += fixed) {
            const tick = instant(wall);

            if (tick > window.end) {
                break;
            }

            if (tick >= window.start) {
                ticks.push(tick);
            }
        }

        return { step: fixed, ticks };
    }

    const months = MONTH_STEPS.find((candidate) => length / (candidate * MONTH) <= fits) ?? MONTH_STEPS[MONTH_STEPS.length - 1];
    const start = wallOf(window.start, zone);
    const index = start.year * 12 + start.month;
    const onMonth = start.day === 1 && start.hour === 0 && start.minute === 0 && start.second === 0;
    let at = Math.ceil(index / months) * months;

    if (at === index && !onMonth) {
        at += months;
    }

    for (let count = 0; count <= fits + 1; count += 1, at += months) {
        const year = Math.floor(at / 12);
        const wall = utcOf(year, at - year * 12, 1);

        if (Number.isNaN(wall)) {
            break;
        }

        const tick = instant(wall);

        if (tick > window.end) {
            break;
        }

        if (tick >= window.start) {
            ticks.push(tick);
        }
    }

    return { step: months * MONTH, ticks };
}

type AxisKind = 'seconds' | 'minutes' | 'days' | 'months' | 'years';

const AXIS_OPTIONS: Record<AxisKind, Intl.DateTimeFormatOptions> = {
    seconds: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
    minutes: { hour: 'numeric', minute: '2-digit' },
    days: { month: 'short', day: 'numeric' },
    months: { month: 'short', year: 'numeric' },
    years: { year: 'numeric' },
};

/*
 | The axis formatters made so far, by kind and by the zone each resolves to
 | (see `resolveTimeZone`). The zone is a host prop, and may come from server
 | data: a zone spelt many ways keeps one formatter, and one the browser does
 | not know keeps UTC's.
 */
const axisFormatters = new Map<string, Intl.DateTimeFormat>();

function axisFormatter(kind: AxisKind, given: string | undefined): Intl.DateTimeFormat {
    const timeZone = resolveTimeZone(given);
    const key = `${kind}:${timeZone === undefined ? 'viewer' : `zone:${timeZone}`}`;
    let formatter = axisFormatters.get(key);

    if (!formatter) {
        try {
            formatter = new Intl.DateTimeFormat('en-US', { ...AXIS_OPTIONS[kind], timeZone });
        } catch {
            formatter = new Intl.DateTimeFormat('en-US', { ...AXIS_OPTIONS[kind], timeZone: 'UTC' });
        }

        axisFormatters.set(key, formatter);
    }

    return formatter;
}

/** Some ICU versions put a narrow no-break space (U+202F) before AM or PM. */
const NARROW_SPACE = /\u202f/g;

/**
 * A tick's label: the time with seconds for a step under a minute
 * (`2:00:05 PM`), without them under a day (`2:05 PM`), the date under a
 * month (`Dec 22`), the month and year under a year (`Apr 2026`), and the
 * year from a year (`2030`). In `timeZone`, the viewer's own without one,
 * and UTC for an empty zone or one the browser does not know. Nothing for a
 * moment past what a Date holds.
 */
export function formatAxisTime(ms: number, step: number, timeZone?: string): string {
    if (!isMomentMs(ms)) {
        return '';
    }

    const kind: AxisKind =
        step < MINUTE ? 'seconds' : step < DAY ? 'minutes' : step < 28 * DAY ? 'days' : step < 360 * DAY ? 'months' : 'years';

    return axisFormatter(kind, timeZone).format(ms).replace(NARROW_SPACE, ' ');
}

/** A stretch of time in epoch milliseconds, for moving between lanes. */
export type TimeRange = { start: number; end: number };

/**
 * The id of the block nearest to `range`: the one sharing the most time with
 * it, or, with none sharing any, the one whose middle is nearest its middle;
 * the earlier on a tie. Up and Down move between lanes by it.
 */
export function nearestBlock(blocks: readonly (TimeRange & { id: string })[], range: TimeRange): string | undefined {
    const middle = (stretch: TimeRange) => (stretch.start + stretch.end) / 2;
    let nearest: { id: string; shared: number; distance: number } | undefined;

    for (const block of blocks) {
        const shared = Math.max(0, Math.min(block.end, range.end) - Math.max(block.start, range.start));
        const distance = Math.abs(middle(block) - middle(range));
        const closer =
            nearest === undefined ||
            shared > nearest.shared ||
            (shared === nearest.shared && shared === 0 && distance < nearest.distance);

        if (closer) {
            nearest = { id: block.id, shared, distance };
        }
    }

    return nearest?.id;
}

/**
 * Where a handoff's line starts, in epoch milliseconds: at the handoff's
 * moment, inside the giver's time, as a giver still live (a lead that keeps
 * running while it hands work to its workers) hands work on then, not at
 * now. Without a moment, at the earlier of the giver's end and the
 * receiver's start.
 */
export function handoffStart(giver: RunSpan, at: number | null, receiverStart: number): number {
    const end = giver.end ?? giver.start;

    return clamp(at ?? Math.min(end, receiverStart), giver.start, end);
}

/** How far a lane's blocks sit below the top of its track, in pixels: the room a handoff along the lane bridges in. */
const BLOCK_INSET = 6;

/**
 * The path of a handoff from the end of the block that gave it to the start
 * of the block given it, in pixels inside the lanes' body. Between lanes it
 * curves from the middle of the giver's lane to the middle of the
 * receiver's. Along one lane it bridges the two blocks in the room above
 * them, inside the lane's own track, so it never rises into the lane above
 * or the axis.
 */
export function handoffPath(
    from: { x: number; top: number; height: number },
    to: { x: number; top: number; height: number },
    sameLane: boolean,
): string {
    if (sameLane) {
        const base = to.top + BLOCK_INSET;
        const crest = to.top + 2;
        const left = Math.min(from.x, to.x) - BLOCK_INSET;
        const right = Math.max(from.x, to.x) + BLOCK_INSET;

        return `M ${left} ${base} Q ${left} ${crest}, ${left + 4} ${crest} L ${right - 4} ${crest} Q ${right} ${crest}, ${right} ${base}`;
    }

    const y1 = from.top + from.height / 2;
    const y2 = to.top + to.height / 2;
    const dx = Math.max(16, Math.abs(to.x - from.x) / 2);

    return `M ${from.x} ${y1} C ${from.x + dx} ${y1}, ${to.x - dx} ${y2}, ${to.x} ${y2}`;
}
