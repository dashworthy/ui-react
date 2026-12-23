import { resolveTimeZone } from './format';
import { spanOf } from './time';
import type { RunSpan } from './time';
import type { RunLane } from './types';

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

/**
 * The stretch of time to show, as of `now`. It ends at the last moment any
 * block reaches: now while a block is live, else the last end (a block with
 * no end counting as an instant at its start). It starts `windowMs` before
 * that, when the app gives a length, or else at the first start, so all of
 * the lanes' time shows. With a length and nothing started, it ends at now;
 * with neither, there is nothing to show. With no now (null, see `useNow`),
 * a live block counts as an instant at its start and the window is not
 * live, and with nothing started there is nothing to show.
 */
export function lanesWindow(lanes: readonly RunLane[], now: number | null, windowMs?: number): LanesWindow | null {
    const length = windowMs !== undefined && Number.isFinite(windowMs) && windowMs > 0 ? windowMs : null;
    const spans = lanes
        .flatMap((lane) => lane.blocks.map((block) => spanOf(block, now ?? Number.NEGATIVE_INFINITY)))
        .filter((span): span is RunSpan => span !== null);

    if (spans.length === 0) {
        return length === null || now === null ? null : { start: now - length, end: now, live: false };
    }

    const live = now !== null && spans.some((span) => span.live);
    // A loop, not a spread into one call: a host may send more blocks than a call takes arguments.
    let first = Number.POSITIVE_INFINITY;
    let last = Number.NEGATIVE_INFINITY;

    for (const span of spans) {
        first = Math.min(first, span.start);
        last = Math.max(last, span.end ?? span.start);
    }

    const end = last;
    const start = length === null ? first : end - length;

    return { start, end: end > start ? end : start + SECOND, live };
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

/** The round steps an axis takes, shortest first. */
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
    30 * DAY,
];

/** At most this many steps fit the axis. */
const MOST_STEPS = 6;

/**
 * The axis for a window: the shortest round step that splits it into at
 * most six, from seconds to days, and its ticks, on whole steps of the
 * epoch, inside the window.
 */
export function axisTicks(window: LanesWindow): { step: number; ticks: number[] } {
    const length = window.end - window.start;
    const step = STEPS.find((candidate) => length / candidate <= MOST_STEPS) ?? STEPS[STEPS.length - 1];
    const ticks: number[] = [];

    for (let tick = Math.ceil(window.start / step) * step; tick <= window.end; tick += step) {
        ticks.push(tick);
    }

    return { step, ticks };
}

/*
 | The axis formatters made so far, by kind and by the zone each resolves to
 | (see `resolveTimeZone`). The zone is a host prop, and may come from server
 | data: a zone spelt many ways keeps one formatter, and one the browser does
 | not know keeps UTC's.
 */
const axisFormatters = new Map<string, Intl.DateTimeFormat>();

function axisFormatter(kind: 'seconds' | 'minutes' | 'days', given: string | undefined): Intl.DateTimeFormat {
    const timeZone = resolveTimeZone(given);
    const key = `${kind}:${timeZone === undefined ? 'viewer' : `zone:${timeZone}`}`;
    let formatter = axisFormatters.get(key);

    if (!formatter) {
        const options: Intl.DateTimeFormatOptions =
            kind === 'days'
                ? { month: 'short', day: 'numeric' }
                : { hour: 'numeric', minute: '2-digit', ...(kind === 'seconds' ? { second: '2-digit' } : {}) };

        try {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
        } catch {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
        }

        axisFormatters.set(key, formatter);
    }

    return formatter;
}

/**
 * A tick's label: the time with seconds for a step under a minute
 * (`2:00:05 PM`), without them under a day (`2:05 PM`), and the date from a
 * day (`Dec 22`). In `timeZone`, the viewer's own without one, and UTC for
 * an empty zone or one the browser does not know.
 */
export function formatAxisTime(ms: number, step: number, timeZone?: string): string {
    const kind = step < MINUTE ? 'seconds' : step < DAY ? 'minutes' : 'days';

    // Some ICU versions put a narrow no-break space before AM or PM.
    return axisFormatter(kind, timeZone).format(ms).replace(/ /g, ' ');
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
