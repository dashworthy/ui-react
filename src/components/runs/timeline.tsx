import { Anchor as PopoverAnchor } from '@radix-ui/react-popover';
import { ChevronDownIcon, ChevronRightIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FocusEvent, KeyboardEvent, PointerEvent } from 'react';
import { formatClockTime, formatDuration, resolveTimeZone } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { isKnownStatus, isLive, statusBadgeVariant, statusIcon, statusLabel, statusRank } from '../../lib/runs/status';
import { cutText, dataText, isolate, nodeName, plainText } from '../../lib/runs/text';
import { toMs } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import {
    chooseTickStep,
    DAY,
    formatWallDate,
    majorCells,
    MIN_WINDOW_MS,
    minorTicks,
    packLanes,
    timelineWindow,
    zoneOffset,
} from '../../lib/runs/timeline-scale';
import type { RunMoment, RunPart, RunStatus, TimelineRow } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { badgeVariants } from '../badge';
import { Button } from '../button';
import { Popover, PopoverContent } from '../popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../tooltip';

export type TimelineProps = {
    /**
     * The rows, in order: a stage of the run each, its bars its visits (and
     * a gate's wait or a command's run on it), with the rows nested under it
     * after it. Row ids are unique, and so are bar ids: a later row with an
     * id already drawn is left out, with the rows under it, and a later bar
     * likewise, with a warning in development.
     */
    rows: readonly TimelineRow[];
    /** The grid's accessible name; `Timeline` by default. */
    label?: string;
    /**
     * Called with a bar and its row when the person selects the bar, by a
     * click, a tap or with Enter or Space. Without it, bars are not
     * selectable.
     */
    onSelect?: (bar: RunPart, row: TimelineRow) => void;
    /**
     * The selected bar's id, for an app that holds the selection (null for
     * none), marked with or without `onSelect`. Without it, the timeline
     * remembers the last bar selected.
     */
    selectedId?: string | null;
    /**
     * Now, for live bars: the app's clock (its server's time, or a fixed
     * moment). Without one the timeline ticks on the viewer's clock, each
     * second while a bar is live. A timeline drawn on a server draws a live
     * bar as a mark at its start without one, as the server's clock is not
     * the viewer's, and the browser grows it once the page has hydrated.
     */
    now?: RunMoment | null;
    /** The ids of the rows that start collapsed. */
    defaultCollapsed?: readonly string[];
    /**
     * The IANA zone the axis and a bar's times are shown in: pass the
     * adapter's `timezone`. The viewer's own zone without one, and UTC for an
     * empty zone or one the browser does not know. A timeline drawn on a
     * server, without one, is drawn in UTC until the page has hydrated, as
     * the server's zone is not the viewer's.
     */
    timeZone?: string;
    className?: string;
};

/** The row panel's width, beside the time axis, where the box has room: at most 40% of it. */
export const ROW_PANEL_PX = 224;

/** The share of the box the row panel takes at most, so a phone keeps most of it for the axis. */
const ROW_PANEL_SHARE = 0.4;

/** The time axis's width where the grid's box cannot be measured. */
export const TRACK_FALLBACK_PX = 720;

/** Zooming in stops at about 400px a second. */
export const MAX_PX_PER_MS = 0.4;

/** Zooming in also stops before the axis is a million pixels wide, as a run of days would pass what a browser lays out. */
export const MAX_CONTENT_PX = 1_000_000;

/** The narrowest a bar is drawn, so that a moment's bar can still be seen and clicked. */
const MIN_BAR_PX = 4;
/** A lane of a row: a bar and the gap under it. */
const LANE_PX = 28;
const BAR_PX = 22;
/** The room above a row's first lane and below its last. */
const TRACK_PAD_PX = 5;
/** Each of the header's two rows. */
const HEADER_ROW_PX = 24;
/** All of the sticky header: its two rows and the 1px edge under them. A row the keys move to scrolls clear of it. */
const HEADER_PX = 2 * HEADER_ROW_PX + 1;
/** How far each level of rows is indented. */
const INDENT_PX = 16;
/** Where a header cell's label sticks when its cell starts under the row panel: just right of the panel. */
const STICKY_LABEL_GAP_PX = 6;
/** The Now marker's width: it is kept this far, halved, inside either end of the axis. */
const NOW_MARKER_PX = 32;
/** The widest a live bar's growing end is drawn. */
const LIVE_EDGE_PX = 4;
/** The most rows drawn at first, in reading order, and the most a press of "Show more" adds. */
export const ROW_BUDGET = 2_000;
/** The most of a reason a tooltip holds; the popover a tap opens, and the bar's description, hold all of it. */
const TOOLTIP_REASON_CHARACTERS = 280;

/*
 | Each bar's colours: whole class names, so Tailwind finds them in this
 | file. Every bar has an edge of full-strength muted-foreground, 3:1 or
 | more against the page in both themes, as some fills are not; its label
 | stands 4.5:1 or more on its fill. A Map, as a status comes from a host's
 | data: one the library does not know (or one named like a key of Object's
 | own) is drawn plainly.
 */
const BAR_COLOURS: ReadonlyMap<string, string> = new Map([
    ['not-started', 'border-dashed bg-background text-muted-foreground'],
    ['running', 'bg-info text-info-foreground'],
    ['needs-person', 'bg-warning text-warning-foreground'],
    ['waiting', 'bg-secondary text-secondary-foreground'],
    ['done', 'bg-success text-success-foreground'],
    ['failed', 'bg-destructive text-white'],
    ['stopped', 'border-dashed bg-secondary text-secondary-foreground'],
]);
const UNKNOWN_COLOURS = 'bg-background text-foreground';

/**
 * A focused row's or bar's outline: 3:1 or more in both themes, and apart
 * from the selected bar's ring. Tailwind 4's outline-none sets the
 * outline's style to none, so focus gives it a style again. A row's is
 * drawn on a layer over the row, inside its edges, so the sticky row panel
 * does not cover it and the sticky header does; a bar's 4px out, past the
 * selection's ring and its offset.
 */
const ROW_FOCUS =
    'relative outline-none focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:z-[15] focus-visible:after:outline-2 focus-visible:after:outline-solid focus-visible:after:-outline-offset-2 focus-visible:after:outline-foreground';
const BAR_FOCUS =
    'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-foreground';

/** A bar as the index holds it: its part, when it ran apart from now, and its place among the timeline's bars. */
type IndexedBar = {
    /** Its id as text: a number from the data is held as its text. */
    id: string;
    /** The bar as it is drawn: its name, caption and reason read as text (see `readBar`). */
    bar: RunPart;
    /** The host's own bar, for `onSelect`. */
    source: RunPart;
    start: number;
    /** Its end; null while it is live, or when it ended without one. */
    end: number | null;
    live: boolean;
    /** Its place in the timeline, depth first, for a DOM id that no data goes into. */
    serial: number;
};

/** A status and where it was found, depth first, to pick the most urgent and the first of those alike. */
type Urgent = { status: RunStatus; rank: number; order: number };

/** A row as the index holds it: where it sits, what it holds, and its bars that started. */
type RowEntry = {
    id: string;
    row: TimelineRow;
    name: string;
    parent: string | null;
    level: number;
    position: number;
    siblings: number;
    children: string[];
    /** How many rows are under it, at any depth. */
    inside: number;
    /** The most urgent status of the bars of the rows under it, or null for none. */
    urgent: RunStatus | null;
    /** Its bars that started, in order of start. */
    bars: IndexedBar[];
    /** True when one of its bars runs to now. */
    live: boolean;
};

/** The rows of a timeline, indexed once per `rows`. */
type RowIndex = {
    rows: ReadonlyMap<string, RowEntry>;
    roots: string[];
    /** The row each bar is on, by the bar's id. */
    barRows: ReadonlyMap<string, string>;
    /** The rows with a bar that runs to now. */
    liveRows: string[];
    /** The first start of a bar, and the last end (a live bar's start), over every row; Infinity and -Infinity for none. */
    first: number;
    last: number;
    /** The ids of rows, and of bars, left out as an id already used. */
    duplicates: { rows: string[]; bars: string[] };
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * A bar as the timeline draws it, read once from the host's data: its name
 * as text, or its id when the name has none; its caption and reason as
 * text, or none (see `dataText`). Any other value React would refuse as a
 * child, and an object one would unmount the host's page.
 */
function readBar(bar: Record<string, unknown>, id: string): RunPart {
    const caption = dataText(bar.caption);
    const reason = dataText(bar.reason);

    return {
        ...(bar as RunPart),
        name: nodeName({ id, name: bar.name }),
        caption: caption === '' ? undefined : caption,
        reason: reason === '' ? undefined : reason,
    };
}

/** A row's or a bar's id as the timeline holds it: a string, or a finite number as its text; null for anything else. */
const idOf = (value: unknown): string | null =>
    typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : null;

/** The more urgent of two, the first found of two alike. */
const moreUrgent = (one: Urgent | null, other: Urgent | null): Urgent | null =>
    one === null ? other : other === null ? one : other.rank < one.rank || (other.rank === one.rank && other.order < one.order) ? other : one;

/**
 * The rows indexed in one pass, depth first, with no recursion: each row's
 * place, parent and children, its bars that started (missing bars read as
 * none), how many rows it holds and the most urgent status among their
 * bars. Each id keeps its first row, and each bar id its first bar; a later
 * row with an id already used is left out, with the rows under it, and a
 * later bar likewise.
 */
function indexRows(rows: readonly TimelineRow[]): RowIndex {
    const entries = new Map<string, RowEntry>();
    const order: RowEntry[] = [];
    const roots: string[] = [];
    const barRows = new Map<string, string>();
    const liveRows: string[] = [];
    const duplicates = { rows: [] as string[], bars: [] as string[] };
    /** The most urgent status of each row's own bars. */
    const own = new Map<string, Urgent | null>();
    let serial = 0;
    let first = Number.POSITIVE_INFINITY;
    let last = Number.NEGATIVE_INFINITY;
    const stack: { row: unknown; parent: string | null; level: number }[] = [];
    const push = (list: unknown, parent: string | null, level: number) => {
        if (Array.isArray(list)) {
            for (let i = list.length - 1; i >= 0; i -= 1) {
                stack.push({ row: list[i], parent, level });
            }
        }
    };

    push(rows, null, 1);

    while (stack.length > 0) {
        const { row, parent, level } = stack.pop()!;
        const id = isObject(row) ? idOf(row.id) : null;

        if (!isObject(row) || id === null) {
            continue;
        }

        if (entries.has(id)) {
            duplicates.rows.push(id);
            continue;
        }

        const bars: IndexedBar[] = [];
        let urgent: Urgent | null = null;
        let live = false;

        for (const bar of Array.isArray(row.bars) ? (row.bars as unknown[]) : []) {
            const barId = isObject(bar) ? idOf(bar.id) : null;

            if (!isObject(bar) || barId === null) {
                continue;
            }

            if (barRows.has(barId)) {
                duplicates.bars.push(barId);
                continue;
            }

            const part = readBar(bar, barId);

            barRows.set(barId, id);
            urgent = moreUrgent(urgent, { status: part.status, rank: statusRank(part.status), order: order.length });

            const start = toMs(part.start);
            const ordinal = serial;

            serial += 1;

            if (start === null || part.status === 'not-started') {
                continue;
            }

            const end = toMs(part.end);
            const runs = end === null && isLive(part.status);

            bars.push({
                id: barId,
                bar: part,
                source: bar as RunPart,
                start,
                end: end === null ? null : Math.max(end, start),
                live: runs,
                serial: ordinal,
            });
            live ||= runs;
            first = Math.min(first, start);
            last = Math.max(last, end === null ? start : Math.max(end, start));
        }

        bars.sort((a, b) => a.start - b.start);

        const entry: RowEntry = {
            id,
            row: row as TimelineRow,
            /* Its name as text, or its id when the name has none. */
            name: nodeName({ id, name: row.name }),
            parent,
            level,
            position: 1,
            siblings: 1,
            children: [],
            inside: 0,
            urgent: null,
            bars,
            live,
        };

        entries.set(id, entry);
        order.push(entry);
        own.set(id, urgent);

        if (live) {
            liveRows.push(id);
        }

        if (parent === null) {
            roots.push(id);
        } else {
            entries.get(parent)!.children.push(id);
        }

        push(row.children, id, level + 1);
    }

    const number = (ids: string[]) =>
        ids.forEach((id, index) => {
            const entry = entries.get(id)!;

            entry.position = index + 1;
            entry.siblings = ids.length;
        });

    number(roots);

    /* Last to first, so each row's own counts are in before its parent's take them up. */
    const within = new Map<string, Urgent | null>();

    for (let i = order.length - 1; i >= 0; i -= 1) {
        const entry = order[i];

        number(entry.children);
        entry.urgent = within.get(entry.id)?.status ?? null;

        if (entry.parent !== null) {
            const parent = entries.get(entry.parent)!;

            parent.inside += 1 + entry.inside;
            within.set(
                entry.parent,
                moreUrgent(within.get(entry.parent) ?? null, moreUrgent(own.get(entry.id) ?? null, within.get(entry.id) ?? null)),
            );
        }
    }

    return { rows: entries, roots, barRows, liveRows, first, last, duplicates };
}

/** The rows shown, in reading order: depth first, a collapsed row's rows left out. */
function shownRows(index: RowIndex, collapsed: ReadonlySet<string>): string[] {
    const shown: string[] = [];
    const stack: string[] = [];

    for (let i = index.roots.length - 1; i >= 0; i -= 1) {
        stack.push(index.roots[i]);
    }

    while (stack.length > 0) {
        const id = stack.pop()!;
        const { children } = index.rows.get(id)!;

        shown.push(id);

        if (!collapsed.has(id)) {
            for (let i = children.length - 1; i >= 0; i -= 1) {
                stack.push(children[i]);
            }
        }
    }

    return shown;
}

/** A bar drawn on the axis: its part, when it ran as of now, its lane on its row, and its place for a DOM id. */
type DrawnBar = {
    /** Its id as text (see `IndexedBar`). */
    id: string;
    /** The bar as it is drawn, and the host's own (see `IndexedBar`). */
    bar: RunPart;
    source: RunPart;
    span: RunSpan;
    lane: number;
    serial: number;
};

/** A row's bars that can be drawn, in order of start, and how many lanes they take. */
type RowBars = {
    bars: DrawnBar[];
    lanes: number;
};

/**
 * Each row's bars in their lanes, packed once per `rows` (and again only
 * when the least time a bar is drawn over changes). A bar takes at least
 * `minLength` of its lane, as it is drawn at least a few pixels wide, and a
 * live bar all of its lane from its start, as it grows into whatever comes
 * after it; so a tick of the clock never moves a bar to another lane.
 */
function packRows(index: RowIndex, minLength: number): ReadonlyMap<string, RowBars> {
    const packed = new Map<string, RowBars>();

    for (const [id, entry] of index.rows) {
        const { lanes, count } = packLanes(
            entry.bars.map((bar) => ({ start: bar.start, end: bar.live ? Number.POSITIVE_INFINITY : (bar.end ?? bar.start) })),
            minLength,
        );

        packed.set(id, {
            lanes: count,
            bars: entry.bars.map((bar, i) => ({
                id: bar.id,
                bar: bar.bar,
                source: bar.source,
                span: { start: bar.start, end: bar.live ? bar.start : bar.end, live: bar.live },
                lane: lanes[i],
                serial: bar.serial,
            })),
        });
    }

    return packed;
}

/**
 * The rows' bars as of `now`: the live rows' bars grow to now, and every
 * other row's are the ones packed, unchanged, so a tick draws again only
 * the live rows. With no now (see `useNow`), a live bar is drawn as a mark
 * at its start, with no running length, until the viewer's clock comes.
 */
function barsAsOf(index: RowIndex, packed: ReadonlyMap<string, RowBars>, now: number | null): ReadonlyMap<string, RowBars> {
    if (index.liveRows.length === 0 || now === null) {
        return packed;
    }

    const drawn = new Map(packed);

    for (const id of index.liveRows) {
        const { bars, lanes } = packed.get(id)!;

        drawn.set(id, {
            lanes,
            bars: bars.map((drawnBar) =>
                drawnBar.span.live
                    ? { ...drawnBar, span: { ...drawnBar.span, end: Math.max(now, drawnBar.span.start) } }
                    : drawnBar,
            ),
        });
    }

    return drawn;
}

/** How a moment is written: its time of day, and its date too on an axis that crosses midnight. */
type MomentWriter = (ms: number) => string;

/** A bar's name as a person reads it: `Edit (stage), visit 2`. */
function barTitle(bar: RunPart): string {
    return [
        bar.caption ? `${bar.name} (${bar.caption})` : bar.name,
        typeof bar.visit === 'number' ? `visit ${bar.visit}` : null,
        (bar.attempt ?? 1) > 1 ? `attempt ${bar.attempt}` : null,
    ]
        .filter((part): part is string => part !== null)
        .join(', ');
}

/** A bar's name as `barTitle` writes it, its name and caption from the data each isolated. */
function BarName({ bar }: { bar: RunPart }) {
    const rest = [
        typeof bar.visit === 'number' ? `visit ${bar.visit}` : null,
        (bar.attempt ?? 1) > 1 ? `attempt ${bar.attempt}` : null,
    ].filter((part): part is string => part !== null);

    return (
        <>
            <Isolated>{bar.name}</Isolated>
            {bar.caption ? (
                <>
                    {' ('}
                    <Isolated>{bar.caption}</Isolated>)
                </>
            ) : null}
            {rest.length > 0 ? `, ${rest.join(', ')}` : null}
        </>
    );
}

/** When a bar ran, in words: `from 2:03:07 PM to 2:05:10 PM, 2m 03s`; a live bar's length only once there is a now. */
function timesText(span: RunSpan, moment: MomentWriter, hasNow: boolean): string {
    const from = `from ${moment(span.start)}`;

    if (span.live) {
        return hasNow ? `${from}, still going, ${formatDuration(span.end! - span.start)}` : `${from}, still going`;
    }

    return span.end === null
        ? `${from}, end not known`
        : `${from} to ${moment(span.end)}, ${formatDuration(span.end - span.start)}`;
}

/**
 * A bar's details, in its tooltip and the popover a tap opens: its name, its
 * status, when it ran and how long, and why it failed or what it asks. The
 * reason is cut to `reasonCharacters` when given, as a tooltip does not
 * scroll; it wraps anywhere, as a command's output may have no spaces.
 */
function BarDetails({
    drawn,
    moment,
    hasNow,
    reasonCharacters,
}: {
    drawn: DrawnBar;
    moment: MomentWriter;
    hasNow: boolean;
    reasonCharacters?: number;
}) {
    const { bar, span } = drawn;
    const reason =
        reasonCharacters !== undefined && typeof bar.reason === 'string' ? cutText(bar.reason, reasonCharacters) : bar.reason;
    const from = `From ${moment(span.start)}`;
    const when = span.live ? `${from}, still going` : span.end === null ? `${from}, end not known` : `${from} to ${moment(span.end)}`;

    return (
        <div className="flex flex-col gap-0.5">
            <p className="font-medium">
                <BarName bar={bar} />
            </p>
            <p>{isKnownStatus(bar.status) ? statusLabel(bar.status) : <Isolated>{statusLabel(bar.status)}</Isolated>}</p>
            <p>{when}</p>
            {span.end !== null && (hasNow || !span.live) ? (
                <p className="tabular-nums">{formatDuration(span.end - span.start)}</p>
            ) : null}
            {reason ? (
                <p className="max-w-xs whitespace-normal opacity-80 [overflow-wrap:anywhere]">
                    <Isolated>{reason}</Isolated>
                </p>
            ) : null}
        </div>
    );
}

/** The key an item of the grid is found by: `row:<id>` for a row, `bar:<id>` for a bar. */
const rowKey = (id: string) => `row:${id}`;
const barKey = (id: string) => `bar:${id}`;

/** How far to scroll an axis so that the share of it at centre is in the middle of the view. */
function scrollFor(centre: number, contentWidth: number, trackWidth: number): number {
    return Math.max(0, centre * contentWidth - trackWidth / 2);
}

/** True outside a production build: a bundler writes the build's NODE_ENV in, and a page with none has no process. */
function isDevelopment(): boolean {
    try {
        return process.env.NODE_ENV !== 'production';
    } catch {
        return true;
    }
}

const subscribeToNothing = () => () => undefined;

/** How many of the ids used twice the development warning names, of rows and of bars each. */
const DUPLICATES_NAMED = 20;

/** The controls and the bidirectional characters, which the warning writes as escapes. */
const UNPRINTABLE = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** An id as the warning names it: quoted, a control or a bidirectional character in it written as `\u{…}`, as the run tree does. */
function quotedId(id: string): string {
    const escaped = id
        .replace(/["\\]/g, '\\$&')
        .replace(UNPRINTABLE, (character) => `\\u{${character.codePointAt(0)!.toString(16).toUpperCase()}}`);

    return `"${escaped}"`;
}

/** A count as a person reads it: `2,000`. */
const countText = (count: number) => count.toLocaleString('en-US');

type BarProps = {
    drawn: DrawnBar;
    row: TimelineRow;
    left: number;
    width: number;
    tabbable: boolean;
    /** Whether it is selected; undefined when the timeline shows no selection. */
    selected: boolean | undefined;
    descriptionId: string;
    moment: MomentWriter;
    hasNow: boolean;
    select?: (bar: RunPart, row: TimelineRow) => void;
    register: (key: string, element: HTMLElement | null) => void;
    onTap: (key: string) => void;
};

/**
 * A bar, with its tooltip. Memoised: a tick of the clock draws again only
 * the bars that grow, as the others keep their props. Its label is not
 * sticky: when the bar starts under the row panel, the timeline moves the
 * label to the panel's edge itself.
 */
const Bar = memo(function TimelineBar({
    drawn,
    row,
    left,
    width,
    tabbable,
    selected,
    descriptionId,
    moment,
    hasNow,
    select,
    register,
    onTap,
}: BarProps) {
    const { id, bar, span, lane } = drawn;
    const key = barKey(id);
    const ref = useCallback((element: HTMLElement | null) => register(key, element), [register, key]);
    /** How the last press on the bar came: a tap opens its details, as a tooltip does not open on touch. */
    const pointer = useRef<string | null>(null);
    const Icon = statusIcon(bar.status);

    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <div
                    ref={ref}
                    role="gridcell"
                    data-key={key}
                    data-bar-id={id}
                    data-status={bar.status}
                    data-live={span.live || undefined}
                    data-lane={lane}
                    tabIndex={tabbable ? 0 : -1}
                    aria-label={plainText(`${barTitle(bar)}, ${statusLabel(bar.status)}, ${timesText(span, moment, hasNow)}`)}
                    aria-describedby={bar.reason ? descriptionId : undefined}
                    aria-selected={selected}
                    onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
                        pointer.current = event.pointerType;
                    }}
                    onClick={() => {
                        if (pointer.current === 'touch') {
                            onTap(key);
                        }

                        pointer.current = null;
                        select?.(drawn.source, row);
                    }}
                    className={cn(
                        'absolute flex items-center overflow-clip rounded-sm border border-muted-foreground text-xs font-medium whitespace-nowrap',
                        BAR_FOCUS,
                        BAR_COLOURS.get(bar.status) ?? UNKNOWN_COLOURS,
                        select && 'cursor-pointer',
                        selected && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
                    )}
                    style={{ left, width, top: TRACK_PAD_PX + lane * LANE_PX, height: BAR_PX }}
                >
                    <span aria-hidden="true" data-part="label" className="flex min-w-0 items-center gap-1 px-1.5">
                        <Icon aria-hidden="true" className="size-3 shrink-0" />
                        <span className="truncate">
                            <Isolated>{bar.name}</Isolated>
                        </span>
                    </span>
                    {bar.reason ? (
                        <span id={descriptionId} className="sr-only">
                            <Isolated>{bar.reason}</Isolated>
                        </span>
                    ) : null}
                    {span.live ? (
                        /*
                         | The growing end, in the foreground colour: 3:1 or more against
                         | each live fill and the page, in both themes. It does not
                         | pulse; the bar growing into the now line shows it is live.
                         | 4px wide at most, and at most half of the box inside the
                         | bar's 1px border, so a bar just started still shows its
                         | status colour.
                         */
                        <span
                            aria-hidden="true"
                            data-part="live-edge"
                            className="absolute inset-y-0 right-0 bg-foreground"
                            style={{ width: Math.min(LIVE_EDGE_PX, Math.max(1, (width - 2) / 2)) }}
                        />
                    ) : null}
                </div>
            </TooltipTrigger>
            <TooltipContent side="top">
                <BarDetails drawn={drawn} moment={moment} hasNow={hasNow} reasonCharacters={TOOLTIP_REASON_CHARACTERS} />
            </TooltipContent>
        </Tooltip>
    );
});

type RowViewProps = {
    entry: RowEntry;
    rowBars: RowBars;
    open: boolean;
    /** The grid's tab stop, when it is this row or one of its bars; null otherwise. */
    tabKey: string | null;
    /** The selected bar's id, when it is on this row; null otherwise. */
    selectedId: string | null;
    selectable: boolean;
    /** The window's start and the axis's scale: where a moment is drawn. */
    start: number;
    pxPerMs: number;
    contentWidth: number;
    panelWidth: number;
    moment: MomentWriter;
    hasNow: boolean;
    idBase: string;
    select?: (bar: RunPart, row: TimelineRow) => void;
    register: (key: string, element: HTMLElement | null) => void;
    focusItem: (key: string) => void;
    toggle: (id: string) => void;
    /** The bar on this row whose details a tap opened; null for none. */
    tappedId: string | null;
    onTap: (key: string) => void;
    closeTap: () => void;
};

/**
 * A row: its header in the row panel, and its bars on the axis. Memoised:
 * a tick of the clock, or a move elsewhere in the grid, does not draw it
 * again unless its own props change.
 */
const RowView = memo(function TimelineRowView({
    entry,
    rowBars,
    open,
    tabKey,
    selectedId,
    selectable,
    start,
    pxPerMs,
    contentWidth,
    panelWidth,
    moment,
    hasNow,
    idBase,
    select,
    register,
    focusItem,
    toggle,
    tappedId,
    onTap,
    closeTap,
}: RowViewProps) {
    const key = rowKey(entry.id);
    const ref = useCallback((element: HTMLElement | null) => register(key, element), [register, key]);
    const hasChildren = entry.children.length > 0;
    const name = plainText(entry.name);
    const warn = !open && entry.urgent !== null && entry.urgent !== 'done' ? entry.urgent : null;
    const UrgentIcon = warn ? statusIcon(warn) : null;
    const toggleText = (rowName: string) =>
        open
            ? `Collapse ${rowName}`
            : `Expand ${rowName}, ${entry.inside} ${entry.inside === 1 ? 'row' : 'rows'} inside${warn ? `, most urgent: ${statusLabel(warn)}` : ''}`;
    const toggleLabel = toggleText(name);
    const x = (ms: number) => (ms - start) * pxPerMs;
    const placed = rowBars.bars.map((drawn) => {
        const left = x(drawn.span.start);
        const width = drawn.span.end === null ? MIN_BAR_PX : Math.max(MIN_BAR_PX, x(drawn.span.end) - left);

        return { drawn, left, width };
    });
    const tapped = tappedId === null ? undefined : placed.find(({ drawn }) => drawn.id === tappedId);

    return (
        <div
            ref={ref}
            role="row"
            data-key={key}
            data-row-id={entry.id}
            tabIndex={tabKey === key ? 0 : -1}
            aria-label={name}
            aria-level={entry.level}
            aria-posinset={entry.position}
            aria-setsize={entry.siblings}
            aria-expanded={hasChildren ? open : undefined}
            className={cn('group/row flex border-b last:border-b-0 hover:bg-muted/40 focus-visible:bg-accent/60', ROW_FOCUS)}
        >
            <div
                role="rowheader"
                className="sticky left-0 z-10 flex shrink-0 items-center gap-1 border-r bg-background pr-2 text-sm group-hover/row:bg-muted group-focus-visible/row:bg-accent"
                style={{ width: panelWidth, paddingLeft: 8 + (entry.level - 1) * INDENT_PX }}
            >
                {hasChildren ? (
                    <button
                        type="button"
                        tabIndex={-1}
                        data-part="toggle"
                        data-status={warn ?? undefined}
                        aria-label={toggleLabel}
                        /*
                         | A title is laid out as one line: the name is set apart, so a
                         | right-to-left one cannot move the count. An accessible name
                         | is read in order, and stays plain.
                         */
                        title={toggleText(isolate(name))}
                        /* A press leaves focus on the row, so the arrow keys go on working. */
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                            toggle(entry.id);
                            focusItem(key);
                        }}
                        className="flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm text-muted-foreground hover:text-foreground"
                    >
                        {open ? (
                            <ChevronDownIcon aria-hidden="true" className="size-4" />
                        ) : (
                            <ChevronRightIcon aria-hidden="true" className="size-4" />
                        )}
                        {warn && UrgentIcon ? (
                            <span className={cn(badgeVariants({ variant: statusBadgeVariant(warn) }), 'px-1 py-0')}>
                                <UrgentIcon aria-hidden="true" />
                            </span>
                        ) : null}
                    </button>
                ) : (
                    <span aria-hidden="true" className="size-4 shrink-0" />
                )}
                <span className="truncate" title={name}>
                    <Isolated>{entry.name}</Isolated>
                </span>
            </div>
            <div
                role="none"
                data-part="track"
                className="relative shrink-0"
                style={{
                    width: contentWidth,
                    height: rowBars.lanes * LANE_PX + 2 * TRACK_PAD_PX - (LANE_PX - BAR_PX),
                }}
            >
                {placed.map(({ drawn, left, width }) => (
                    <Bar
                        key={drawn.id}
                        drawn={drawn}
                        row={entry.row}
                        left={left}
                        width={width}
                        tabbable={tabKey === barKey(drawn.id)}
                        selected={selectable ? selectedId === drawn.id : undefined}
                        descriptionId={`${idBase}-reason-${drawn.serial}`}
                        moment={moment}
                        hasNow={hasNow}
                        select={select}
                        register={register}
                        onTap={onTap}
                    />
                ))}
                {tapped ? (
                    /* Drawn only while open: an anchor over the tapped bar, and its details by it. */
                    <Popover open onOpenChange={(next) => (next ? undefined : closeTap())}>
                        <PopoverAnchor asChild>
                            <span
                                aria-hidden="true"
                                className="pointer-events-none absolute"
                                style={{
                                    left: tapped.left,
                                    width: tapped.width,
                                    top: TRACK_PAD_PX + tapped.drawn.lane * LANE_PX,
                                    height: BAR_PX,
                                }}
                            />
                        </PopoverAnchor>
                        <PopoverContent
                            side="top"
                            data-part="bar-details"
                            aria-label={plainText(barTitle(tapped.drawn.bar))}
                            /* Within the screen, however long the reason: it scrolls, and wraps anywhere. */
                            className="max-h-[min(20rem,var(--radix-popover-content-available-height))] w-auto max-w-xs overflow-y-auto px-3 py-1.5 text-xs [overflow-wrap:anywhere]"
                            onOpenAutoFocus={(event) => event.preventDefault()}
                        >
                            <BarDetails drawn={tapped.drawn} moment={moment} hasNow={hasNow} />
                        </PopoverContent>
                    </Popover>
                ) : null}
            </div>
        </div>
    );
});

/**
 * A run over time, as a Gantt: a panel of rows beside a time axis with a
 * header of two rows, a row per stage (a group's stages and a parallel
 * stage's branches nested under it, collapsible), and on each row its bars,
 * a stage's visits, a gate's wait and a command's run, from start to end.
 * Bars that overlap on a row stack into lanes. The axis fits the run, from
 * seconds to years, and zooms; live bars grow into now, where a line is
 * drawn. A bar's tooltip, its accessible name and, on a touch screen, the
 * popover a tap opens give its times.
 *
 * Row ids are unique, and so are bar ids: each id is its first row's,
 * depth first, and a later row with it is left out, with the rows under
 * it, and named in a warning in development; a later bar with a bar id
 * already used likewise.
 */
export function Timeline({
    rows,
    label = 'Timeline',
    onSelect,
    selectedId,
    now: clock,
    defaultCollapsed,
    timeZone,
    className,
}: TimelineProps) {
    const idBase = useId();
    const index = useMemo(() => indexRows(rows), [rows]);
    const now = useNow(index.liveRows.length > 0, clock);
    const hasNow = now !== null;
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolvedZone = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /* With no zone, UTC until the page has hydrated: the server's zone is not the viewer's. */
    const zone = resolvedZone ?? (hydrated ? undefined : 'UTC');
    /** Live bars grow the window once there is a now, in steps (see `timelineWindow`). */
    const growing = index.liveRows.length > 0 && now !== null;
    const range =
        index.first <= index.last
            ? timelineWindow([{ start: index.first, end: growing ? Math.max(index.last, now) : index.last }], growing)
            : null;
    const length = range === null ? MIN_WINDOW_MS : range.end - range.start || 1;

    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
        () => new Set((defaultCollapsed ?? []).map(idOf).filter((id): id is string => id !== null)),
    );
    const [ownSelectedId, setOwnSelectedId] = useState<string | null>(null);
    const [activeKey, setActiveKey] = useState<string | null>(null);
    /** The bar whose details a tap opened. */
    const [tappedKey, setTappedKey] = useState<string | null>(null);
    /**
     * How far in the axis is zoomed: a multiple of its fitted width, set
     * when the window was `length` long. Zoomed in, a live run's window may
     * grow; the axis then keeps its scale and grows wider, so what is in
     * view stays where it is, and never narrower than it fits.
     */
    const [zoom, setZoom] = useState({ factor: 1, length: 0 });
    /** How many of the rows shown are drawn: `ROW_BUDGET` at first, and as many more at each press of "Show more". */
    const [budget, setBudget] = useState(ROW_BUDGET);
    /** What the last press of "Show more" did, for a screen reader. */
    const [announcement, setAnnouncement] = useState('');
    /** The time axis's width and the row panel's, as the box last measured. */
    const [box, setBox] = useState({ track: TRACK_FALLBACK_PX, panel: ROW_PANEL_PX });
    /** Which view's width of the axis is scrolled to: ticks are drawn only for it and its neighbours. */
    const [scrolledTo, setScrolledTo] = useState(0);
    /**
     * Which run is drawn: its first row and its first start, which a live
     * run's growth leaves as they are. Rows of another run start at Fit,
     * scrolled to its start (as `zoomTo` sets the two together), with the
     * first `ROW_BUDGET` rows drawn.
     */
    const run = `${index.roots[0] ?? ''} ${index.first}`;
    const [drawnRun, setDrawnRun] = useState(run);

    if (drawnRun !== run) {
        setDrawnRun(run);
        setZoom({ factor: 1, length: 0 });
        setScrolledTo(0);
        setBudget(ROW_BUDGET);
        setAnnouncement('');
    }
    const scroller = useRef<HTMLDivElement>(null);
    /** Where the view's middle was, as a share of the axis, before a zoom: kept in the middle after it. */
    const pendingCentre = useRef<number | null>(null);
    /** The window's start and the axis's scale as last drawn, to keep the moment at the view's left edge there. */
    const drawnAt = useRef<{ start: number; pxPerMs: number } | null>(null);
    const items = useRef(new Map<string, HTMLElement>());
    /** The rows drawn and where their bars are, as last drawn, for moving labels as the axis scrolls; and the labels moved. */
    const drawnView = useRef<{ rows: readonly string[]; bars: ReadonlyMap<string, RowBars>; start: number; pxPerMs: number }>({
        rows: [],
        bars: new Map(),
        start: 0,
        pxPerMs: 1,
    });
    const movedLabels = useRef(new Set<string>());
    /** The row to focus once drawn: the first a press of "Show more" added, when the button goes with it. */
    const pendingFocus = useRef<string | null>(null);
    const warned = useRef('');
    const latestSelect = useRef(onSelect);

    useLayoutEffect(() => {
        latestSelect.current = onSelect;
    });

    /*
     | A development warning, once for each set of ids used twice: it names
     | the first 20 of each kind, their controls written as escapes, and
     | counts the rest. A production build does none of this work.
     */
    useEffect(() => {
        const { rows: rowIds, bars: barIds } = index.duplicates;

        if (rowIds.length + barIds.length === 0 || !isDevelopment()) {
            return;
        }

        const key = JSON.stringify([rowIds, barIds]);

        if (key === warned.current) {
            return;
        }

        warned.current = key;

        const named = (ids: string[]) => {
            const unique = [...new Set(ids)];
            const shown = unique.slice(0, DUPLICATES_NAMED).map(quotedId);
            const more = unique.length - shown.length;

            return `${shown.join(', ')}${more > 0 ? `, and ${more} more,` : ''} ${unique.length === 1 ? 'is an id' : 'are ids'}`;
        };

        console.warn(
            [
                'Timeline:',
                rowIds.length > 0
                    ? `${named(rowIds)} of more than one row. Each id keeps its first row, depth first; the later ones are left out, with the rows under them.`
                    : null,
                barIds.length > 0
                    ? `${named(barIds)} of more than one bar. Each id keeps its first bar; the later ones are left out.`
                    : null,
            ]
                .filter((part): part is string => part !== null)
                .join(' '),
        );
    }, [index]);

    const hasRange = range !== null;

    useLayoutEffect(() => {
        const element = scroller.current;

        if (!element) {
            return;
        }

        const measure = () => {
            const width = element.clientWidth;
            const panel = width > 0 ? Math.min(ROW_PANEL_PX, Math.floor(width * ROW_PANEL_SHARE)) : ROW_PANEL_PX;
            const track = width - panel > 0 ? width - panel : TRACK_FALLBACK_PX;

            setBox((current) => (current.track === track && current.panel === panel ? current : { track, panel }));
            setScrolledTo(Math.floor(element.scrollLeft / track));
        };

        measure();

        const observer = new ResizeObserver(measure);

        observer.observe(element);

        return () => observer.disconnect();
    }, [hasRange]);

    const trackWidth = box.track;
    const panelWidth = box.panel;
    const zoomFactor = zoom.factor === 1 ? 1 : Math.max(1, zoom.factor * (length / zoom.length));
    const contentWidth = Math.min(zoomFactor * trackWidth, Math.max(trackWidth, MAX_CONTENT_PX));
    const pxPerMs = contentWidth / length;
    const zoomed = contentWidth > trackWidth;
    /** The least time a bar is drawn over at the fitted scale, the widest it is: lanes packed with it stay apart at any zoom. */
    const minLength = (MIN_BAR_PX * length) / trackWidth;
    const packed = useMemo(() => packRows(index, minLength), [index, minLength]);
    const drawn = useMemo(() => barsAsOf(index, packed, now), [index, packed, now]);
    const shown = useMemo(() => shownRows(index, collapsed), [index, collapsed]);
    /** The rows drawn: the first `budget` of those shown, in reading order. */
    const visible = useMemo(() => (shown.length > budget ? shown.slice(0, budget) : shown), [shown, budget]);
    const rangeStart = range?.start ?? 0;
    const rangeEnd = range?.end ?? 0;
    const step = chooseTickStep(pxPerMs);
    /*
     | The ticks and header cells near the view: from a view's width before
     | it to two after, so a scroll of up to a view's width needs no redraw
     | before the next scroll event.
     */
    const nearStart = Math.max(rangeStart, rangeStart + ((scrolledTo - 1) * trackWidth) / pxPerMs);
    const nearEnd = Math.min(rangeEnd, rangeStart + ((scrolledTo + 2) * trackWidth) / pxPerMs);
    const ticks = useMemo(
        () => (hasRange ? minorTicks(nearStart, nearEnd, step, zone) : []),
        /* By the step's lengths: a step of years is made afresh each time. */
        [hasRange, nearStart, nearEnd, step.ms, step.months, zone],
    );
    const cells = useMemo(
        () => (hasRange ? majorCells(nearStart, nearEnd, step, zone) : []),
        [hasRange, nearStart, nearEnd, step.ms, step.months, zone],
    );
    const wallDay = (ms: number) => Math.floor((ms + zoneOffset(ms, zone)) / DAY);
    /** Times carry their date when the window crosses a midnight in the zone. */
    const dated = hasRange && wallDay(rangeStart) !== wallDay(rangeEnd);
    const moment = useMemo<MomentWriter>(
        () => (ms) => {
            const time = formatClockTime(ms, zone);

            return dated ? `${formatWallDate(ms + zoneOffset(ms, zone))}, ${time}` : time;
        },
        [zone, dated],
    );
    const register = useCallback((key: string, element: HTMLElement | null) => {
        if (element) {
            items.current.set(key, element);
        } else {
            items.current.delete(key);
        }
    }, []);
    const focusItem = useCallback((key: string | undefined) => {
        if (key !== undefined) {
            items.current.get(key)?.focus();
        }
    }, []);
    const toggle = useCallback(
        (id: string) =>
            setCollapsed((current) => {
                const next = new Set(current);

                if (!next.delete(id)) {
                    next.add(id);
                }

                return next;
            }),
        [],
    );
    const select = useCallback((bar: RunPart, row: TimelineRow) => {
        setOwnSelectedId(idOf(bar.id));
        latestSelect.current?.(bar, row);
    }, []);
    const onTap = useCallback((key: string) => setTappedKey(key), []);
    const closeTap = useCallback(() => setTappedKey(null), []);

    /**
     * Moves the label of each bar in view that starts under the row panel,
     * and runs on past it, to the panel's edge. Only the rows in view are
     * looked at: those in the part of the box that is on the screen (a box
     * with no fixed height is as tall as its rows, and the page scrolls
     * instead), found by halving. A scroll or a tick touches the labels in
     * view, however many rows are drawn. Where nothing is laid out (the box
     * has no height), every row is looked at.
     */
    const moveLabels = useCallback(() => {
        const element = scroller.current;

        if (!element) {
            return;
        }

        const { rows: drawnRows, bars, start, pxPerMs: scale } = drawnView.current;
        const edge = element.scrollLeft;
        const moved = new Set<string>();
        const labelOf = (key: string) => items.current.get(key)?.querySelector<HTMLElement>(':scope > [data-part="label"]');
        let first = 0;
        let last = drawnRows.length;

        if (element.clientHeight > 0 && drawnRows.length > 0) {
            const box = element.getBoundingClientRect();
            /* The part of the box on the screen; none when it is scrolled off. */
            const top = Math.max(box.top, 0);
            const bottom = Math.min(box.bottom, window.innerHeight);
            const place = (i: number) => items.current.get(rowKey(drawnRows[i]))?.getBoundingClientRect();
            let low = 0;
            let high = drawnRows.length;

            /* The first row whose bottom is below that part's top. */
            while (low < high) {
                const middle = (low + high) >> 1;

                if ((place(middle)?.bottom ?? top) <= top) {
                    low = middle + 1;
                } else {
                    high = middle;
                }
            }

            first = low;
            last = first;

            while (bottom > top && last < drawnRows.length && (place(last)?.top ?? bottom) < bottom) {
                last += 1;
            }
        }

        for (let i = first; i < last; i += 1) {
            for (const { id, span } of bars.get(drawnRows[i])?.bars ?? []) {
                const left = (span.start - start) * scale;
                const right = span.end === null ? left + MIN_BAR_PX : Math.max(left + MIN_BAR_PX, (span.end - start) * scale);
                const label = left < edge && right > edge ? labelOf(barKey(id)) : undefined;

                if (label) {
                    label.style.transform = `translateX(${edge - left}px)`;
                    moved.add(barKey(id));
                }
            }
        }

        for (const key of movedLabels.current) {
            const label = moved.has(key) ? undefined : labelOf(key);

            if (label) {
                label.style.transform = '';
            }
        }

        movedLabels.current = moved;
    }, []);

    /*
     | A scroll of the page, or of any box the timeline is in, and a resize
     | of the window bring other rows into view: their labels are moved too,
     | once a frame. The scroller's own scrolls have their handler.
     */
    useEffect(() => {
        let frame = 0;
        const schedule = (event: Event) => {
            if (event.type === 'scroll' && event.target === scroller.current) {
                return;
            }

            if (frame === 0) {
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    moveLabels();
                });
            }
        };

        window.addEventListener('scroll', schedule, { capture: true, passive: true });
        window.addEventListener('resize', schedule, { passive: true });

        return () => {
            window.removeEventListener('scroll', schedule, { capture: true });
            window.removeEventListener('resize', schedule);

            if (frame !== 0) {
                cancelAnimationFrame(frame);
            }
        };
    }, [moveLabels]);

    /*
     | Zoomed in, a step of a live window moves its start: the view is
     | scrolled with it, so the moment at its left edge, and all in view,
     | stays where it was. Before the zoom's own scroll, which it leaves be.
     */
    useLayoutEffect(() => {
        const element = scroller.current;
        const before = drawnAt.current;

        if (
            element &&
            range !== null &&
            before !== null &&
            zoomed &&
            pendingCentre.current === null &&
            (before.start !== range.start || before.pxPerMs !== pxPerMs)
        ) {
            const leftEdge = before.start + element.scrollLeft / before.pxPerMs;

            element.scrollLeft = Math.max(0, (leftEdge - range.start) * pxPerMs);
        }

        drawnAt.current = range === null ? null : { start: range.start, pxPerMs };
    });

    useLayoutEffect(() => {
        const element = scroller.current;
        const centre = pendingCentre.current;

        if (element && centre !== null) {
            element.scrollLeft = scrollFor(centre, contentWidth, trackWidth);
            pendingCentre.current = null;
        }
    }, [zoom, contentWidth, trackWidth]);

    useLayoutEffect(() => {
        drawnView.current = { rows: visible, bars: drawn, start: rangeStart, pxPerMs };
        moveLabels();

        if (pendingFocus.current !== null) {
            focusItem(pendingFocus.current);
            pendingFocus.current = null;
        }
    });

    if (range === null) {
        return (
            <div data-slot="timeline" className={cn('flex min-w-0 flex-col gap-2', className)}>
                <p className="text-sm text-muted-foreground">Nothing to show yet.</p>
            </div>
        );
    }

    const x = (ms: number) => (ms - range.start) * pxPerMs;
    const canZoomIn = pxPerMs * 2 <= MAX_PX_PER_MS && contentWidth * 2 <= MAX_CONTENT_PX;
    const onScroll = () => {
        const element = scroller.current!;
        const next = Math.floor(element.scrollLeft / trackWidth);

        if (next !== scrolledTo) {
            setScrolledTo(next);
        }

        moveLabels();
    };

    const zoomTo = (next: number) => {
        const element = scroller.current!;
        const centre = next <= 1 ? 0 : (element.scrollLeft + trackWidth / 2) / contentWidth;

        pendingCentre.current = centre;
        // Set with the zoom, so that the ticks of where the view lands come in the same render.
        setScrolledTo(next <= 1 ? 0 : Math.floor(scrollFor(centre, next * trackWidth, trackWidth) / trackWidth));
        setZoom(next <= 1 ? { factor: 1, length } : { factor: next, length });
    };

    /** Draws the next `ROW_BUDGET` rows shown, and says how many it drew; the focus goes to the first of them when no more are left. */
    const showMore = () => {
        const added = Math.min(ROW_BUDGET, shown.length - visible.length);
        const total = visible.length + added;

        setBudget(total);
        setAnnouncement(
            `${countText(added)} more ${added === 1 ? 'row' : 'rows'} shown, ${
                total < shown.length ? `${countText(total)} of ${countText(shown.length)}` : `all ${countText(shown.length)}`
            }.`,
        );

        if (total >= shown.length) {
            pendingFocus.current = rowKey(shown[visible.length]);
        }
    };
    const hiddenRows = shown.length - visible.length;

    const shownIds = new Set(visible);
    /** The row an item belongs to: a row itself, or a bar's row. */
    const rowOf = (key: string) => (key.startsWith('row:') ? key.slice(4) : index.barRows.get(key.slice(4)));
    const isShownKey = (key: string) => {
        const id = rowOf(key);

        return id !== undefined && shownIds.has(id) && (key.startsWith('row:') || drawn.get(id)!.bars.some((drawnBar) => barKey(drawnBar.id) === key));
    };
    /**
     * The one tab stop: the item last focused while it is shown, else the
     * nearest row shown above it (a collapsed row that hides it), else the
     * first row. The walk up visits each row at most once.
     */
    const tabKey = (() => {
        if (activeKey !== null) {
            if (isShownKey(activeKey)) {
                return activeKey;
            }

            const seen = new Set<string>();

            for (let id = rowOf(activeKey) ?? null; id !== null && !seen.has(id); id = index.rows.get(id)?.parent ?? null) {
                seen.add(id);

                if (shownIds.has(id)) {
                    return rowKey(id);
                }
            }
        }

        return rowKey(visible[0]);
    })();
    const selectable = onSelect !== undefined || selectedId !== undefined;
    /* A host's own id read as the timeline reads ids: a JSON host may hold the number onSelect gave it. */
    const currentSelectedId = selectedId !== undefined ? (selectedId === null ? null : idOf(selectedId)) : ownSelectedId;
    const selectedRow = currentSelectedId === null ? undefined : index.barRows.get(currentSelectedId);
    const tabRow = rowOf(tabKey);
    const tappedId = tappedKey === null ? null : tappedKey.slice(4);
    const tappedRow = tappedId === null ? undefined : index.barRows.get(tappedId);

    const onFocus = (event: FocusEvent<HTMLDivElement>) => {
        const key = (event.target as HTMLElement).dataset.key;

        if (key !== undefined) {
            setActiveKey(key);
        }
    };

    /** The bar of `bars` nearest in time to the middle of `from`. */
    const nearest = (bars: DrawnBar[], from: DrawnBar) => {
        const middle = (from.span.start + (from.span.end ?? from.span.start)) / 2;
        const distance = ({ span }: DrawnBar) => {
            const end = span.end ?? span.start;

            return middle < span.start ? span.start - middle : middle > end ? middle - end : 0;
        };

        return bars.reduce((best, candidate) => (distance(candidate) < distance(best) ? candidate : best));
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const key = (event.target as HTMLElement).dataset.key;

        if (key === undefined) {
            return;
        }

        const rowId = rowOf(key);
        const place = visible.findIndex((id) => id === rowId);

        if (place === -1) {
            return;
        }

        const entry = index.rows.get(visible[place])!;
        const { bars } = drawn.get(entry.id)!;
        const hasChildren = entry.children.length > 0;
        const open = hasChildren && !collapsed.has(entry.id);

        if (key.startsWith('row:')) {
            switch (event.key) {
                case 'ArrowDown':
                case 'ArrowUp': {
                    const next = visible[place + (event.key === 'ArrowDown' ? 1 : -1)];

                    focusItem(next !== undefined ? rowKey(next) : undefined);
                    break;
                }
                case 'Home':
                    focusItem(rowKey(visible[0]));
                    break;
                case 'End':
                    focusItem(rowKey(visible[visible.length - 1]));
                    break;
                case 'ArrowRight':
                    if (hasChildren && !open) {
                        toggle(entry.id);
                    } else {
                        focusItem(bars[0] ? barKey(bars[0].id) : undefined);
                    }
                    break;
                case 'ArrowLeft':
                    if (open) {
                        toggle(entry.id);
                    } else {
                        focusItem(entry.parent !== null ? rowKey(entry.parent) : undefined);
                    }
                    break;
                case 'Enter':
                case ' ':
                    if (!hasChildren) {
                        return;
                    }
                    toggle(entry.id);
                    break;
                default:
                    return;
            }
        } else {
            const at = bars.findIndex((drawnBar) => barKey(drawnBar.id) === key);

            if (at === -1) {
                return;
            }

            const current = bars[at];

            switch (event.key) {
                case 'ArrowRight':
                    focusItem(bars[at + 1] ? barKey(bars[at + 1].id) : undefined);
                    break;
                case 'ArrowLeft':
                    focusItem(at > 0 ? barKey(bars[at - 1].id) : rowKey(entry.id));
                    break;
                case 'Home':
                    focusItem(barKey(bars[0].id));
                    break;
                case 'End':
                    focusItem(barKey(bars[bars.length - 1].id));
                    break;
                case 'ArrowDown':
                case 'ArrowUp': {
                    const next = visible[place + (event.key === 'ArrowDown' ? 1 : -1)];

                    if (next !== undefined) {
                        const nextBars = drawn.get(next)!.bars;

                        focusItem(nextBars.length > 0 ? barKey(nearest(nextBars, current).id) : rowKey(next));
                    }
                    break;
                }
                case 'Enter':
                case ' ':
                    if (!onSelect) {
                        return;
                    }
                    select(current.source, entry.row);
                    break;
                default:
                    return;
            }
        }

        event.preventDefault();
    };

    const nowLeft = growing ? x(now) : 0;

    return (
        <TooltipProvider delayDuration={300}>
            <div data-slot="timeline" className={cn('flex min-h-0 min-w-0 flex-col gap-2', className)}>
                <div data-slot="timeline-toolbar" className="flex items-center justify-end gap-1">
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-8"
                        aria-label="Zoom out"
                        title="Zoom out"
                        disabled={zoomFactor <= 1}
                        onClick={() => zoomTo(zoomFactor / 2)}
                    >
                        <ZoomOutIcon aria-hidden="true" />
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-8"
                        aria-label="Zoom in"
                        title="Zoom in"
                        disabled={!canZoomIn}
                        onClick={() => zoomTo(zoomFactor * 2)}
                    >
                        <ZoomInIcon aria-hidden="true" />
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label="Fit the whole run"
                        title="Fit the whole run"
                        disabled={zoomFactor <= 1}
                        onClick={() => zoomTo(1)}
                    >
                        Fit
                    </Button>
                </div>
                <div
                    ref={scroller}
                    data-slot="timeline-scroller"
                    onScroll={onScroll}
                    className="relative min-h-0 flex-1 overflow-auto rounded-md border"
                    /* What focus scrolls into view lands clear of the sticky header and row panel. */
                    style={{ scrollPaddingTop: HEADER_PX, scrollPaddingLeft: panelWidth }}
                >
                    <div data-slot="timeline-content" className="relative" style={{ width: panelWidth + contentWidth }}>
                        <div data-slot="timeline-header" aria-hidden="true" className="sticky top-0 z-20 flex border-b bg-background">
                            <div className="sticky left-0 z-30 shrink-0 border-r bg-background" style={{ width: panelWidth }} />
                            <div className="relative shrink-0" style={{ width: contentWidth, height: 2 * HEADER_ROW_PX }}>
                                {cells.map((cell) => (
                                    <div
                                        key={cell.key}
                                        data-part="major"
                                        className="absolute top-0 flex overflow-clip border-l text-xs leading-6 font-medium first:border-l-0"
                                        style={{ left: x(cell.start), width: x(cell.end) - x(cell.start), height: HEADER_ROW_PX }}
                                    >
                                        <span
                                            data-part="label"
                                            className="sticky truncate px-1.5"
                                            style={{ left: panelWidth + STICKY_LABEL_GAP_PX }}
                                        >
                                            {cell.label}
                                        </span>
                                    </div>
                                ))}
                                {ticks.map((tick) => (
                                    <div
                                        key={tick.ms}
                                        data-part="tick"
                                        className="absolute border-l pl-1 text-[11px] leading-6 whitespace-nowrap text-muted-foreground tabular-nums"
                                        style={{ left: x(tick.ms), top: HEADER_ROW_PX, height: HEADER_ROW_PX }}
                                    >
                                        {tick.label}
                                    </div>
                                ))}
                                {growing ? (
                                    <div
                                        data-part="now-marker"
                                        className="absolute -translate-x-1/2 rounded-sm bg-destructive text-center text-[10px] leading-4 font-medium text-white"
                                        style={{
                                            left: Math.min(Math.max(nowLeft, NOW_MARKER_PX / 2), contentWidth - NOW_MARKER_PX / 2),
                                            top: 4,
                                            width: NOW_MARKER_PX,
                                        }}
                                    >
                                        Now
                                    </div>
                                ) : null}
                            </div>
                        </div>
                        <div className="relative">
                            {ticks.map((tick) => (
                                <div
                                    key={tick.ms}
                                    aria-hidden="true"
                                    data-part="gridline"
                                    className="pointer-events-none absolute inset-y-0 w-px bg-border/60"
                                    style={{ left: panelWidth + x(tick.ms) }}
                                />
                            ))}
                            {growing ? (
                                <div
                                    aria-hidden="true"
                                    data-part="now-line"
                                    className="pointer-events-none absolute inset-y-0 z-[5] w-px bg-destructive-foreground"
                                    style={{ left: panelWidth + nowLeft }}
                                />
                            ) : null}
                            <div role="treegrid" aria-label={label} onKeyDown={onKeyDown} onFocus={onFocus}>
                                {visible.map((id) => {
                                    const entry = index.rows.get(id)!;

                                    return (
                                        <RowView
                                            key={id}
                                            entry={entry}
                                            rowBars={drawn.get(id)!}
                                            open={entry.children.length > 0 && !collapsed.has(id)}
                                            tabKey={tabRow === id ? tabKey : null}
                                            selectedId={selectedRow === id ? currentSelectedId : null}
                                            selectable={selectable}
                                            start={range.start}
                                            pxPerMs={pxPerMs}
                                            contentWidth={contentWidth}
                                            panelWidth={panelWidth}
                                            moment={moment}
                                            hasNow={hasNow}
                                            idBase={idBase}
                                            select={onSelect ? select : undefined}
                                            register={register}
                                            focusItem={focusItem}
                                            toggle={toggle}
                                            tappedId={tappedRow === id ? tappedId : null}
                                            onTap={onTap}
                                            closeTap={closeTap}
                                        />
                                    );
                                })}
                            </div>
                        </div>
                        {hiddenRows > 0 ? (
                            /* Kept in view as the axis scrolls sideways. A Tab stop of its own, after the grid. */
                            <div
                                data-part="more-rows"
                                className="sticky left-0 flex items-center gap-3 border-t border-solid px-2 py-1.5"
                                style={{ width: panelWidth + trackWidth }}
                            >
                                <Button type="button" variant="outline" size="sm" onClick={showMore}>
                                    Show {countText(Math.min(ROW_BUDGET, hiddenRows))} more {Math.min(ROW_BUDGET, hiddenRows) === 1 ? 'row' : 'rows'}
                                </Button>
                                <span className="text-xs text-muted-foreground">
                                    {countText(visible.length)} of {countText(shown.length)} rows drawn
                                </span>
                            </div>
                        ) : null}
                    </div>
                </div>
                <p data-part="rows-announcer" role="status" aria-live="polite" className="sr-only">
                    {announcement}
                </p>
            </div>
        </TooltipProvider>
    );
}
