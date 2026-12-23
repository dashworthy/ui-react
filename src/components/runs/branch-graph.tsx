import { ChevronLeftIcon, SplitIcon } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent } from 'react';
import { GROUP_ROWS, joinedForks, layoutBranches } from '../../lib/runs/branch-graph';
import type { BranchItem, BranchLayout, BranchTrack } from '../../lib/runs/branch-graph';
import { formatClockRange, formatClockTime, formatDuration, resolveTimeZone } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { axisTicks, formatAxisTime, nearestBlock, placeSpan, tickCount, windowOf } from '../../lib/runs/lanes';
import type { LanesWindow, SpanPlace } from '../../lib/runs/lanes';
import { isEnded, isKnownStatus, RUN_STATUSES, statusAccentClass, statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { cutText, isolate, nodeName, plainText } from '../../lib/runs/text';
import { spanMs } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import { spanAt } from '../../lib/runs/tree';
import type { RunMoment, RunNode, RunStatus } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { isDevelopment, nameIds } from '../../lib/runs/warnings';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { BUTTON_FOCUS } from './run-tree-reason';
import { useTreeItems } from './use-tree-items';

export type BranchGraphProps = {
    /**
     * The run: a tree of `RunNode`s. A parallel stage (`parallel: true`)
     * forks a lane for each of its children, which joins back when that
     * child ends; children that run one after another stay on their
     * parent's lane, under its bracket. Ids are meant to be unique: the
     * first node of an id, depth first, is drawn, and a later one is left
     * out with what is under it. A run with another root id is another run:
     * nothing stays selected, and its forks joined are history, not news.
     */
    run: RunNode;
    /**
     * Now, for live times: the app's clock (its server's time, or a fixed
     * moment). Without one the graph ticks on the viewer's clock, each
     * second while the run is live, and on a server or until the page has
     * hydrated a live step is a mark at its start, with no now line.
     */
    now?: RunMoment | null;
    /**
     * Called with a node when the person selects it, by a click or with
     * Enter or Space. Without it, nodes are not selectable.
     */
    onSelect?: (node: RunNode) => void;
    /**
     * The selected node's id, for an app that holds the selection (null for
     * none), marked with or without `onSelect`. Without it, the graph
     * remembers the last node selected.
     */
    selectedId?: string | null;
    /** The graph's accessible name; `Branches` by default. */
    label?: string;
    /**
     * The IANA zone the axis and each node's start and end are shown in; the
     * viewer's own by default, which is UTC on a server and until the page
     * has hydrated. It changes only how they are written: a moment with no
     * offset is read as UTC whatever this is.
     */
    timeZone?: string;
    className?: string;
};

/** The most items drawn at once, the latest first, as the run tree draws at most 2,000 cards (#26's `CARD_BUDGET`). */
const ITEM_BUDGET = 2_000;

/** How long the graph gathers news before a screen reader is told of it, as the other run views do. */
const TELL_MS = 1_000;

/** The most news a screen reader hears at once, each cut to `ANNOUNCED_LENGTH` characters; the rest are counted. */
const ANNOUNCED = 3;
const ANNOUNCED_LENGTH = 200;

/** A lane's height under its brackets, in pixels, and how far a block sits inside it. */
const TRACK_PX = 44;
const BLOCK_INSET = 6;

/** A row of group brackets over a lane's steps, in pixels. */
const BRACKET_PX = 20;

/** A live view leaves out an axis tick this near its right edge, where the Now label sits. */
const NOW_LABEL_ROOM = 6;

/** Half an axis label's width, in pixels: a label nearer an edge than this would be cut, and is left out (6% before the axis is measured). */
const TICK_HALF = 34;

/** The graph's grid and axis lines: 3:1 or more against the page in both themes, with a style of their own, so they draw in a shadow root. */
const LINE = 'border-solid border-muted-foreground/80';

/*
 | A block's shadow and the selection, written out, so they draw in a
 | shadow root too, where Tailwind's shadow and ring utilities read
 | variables no one registers.
 */
const BLOCK_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';
const SELECTED = 'outline-solid [outline-width:2px] outline-primary';

/*
 | An item's or a line's place by time: its start and end are CSS variables
 | in seconds from the graph's origin, and the window's start and length
 | are the body's. A tick changes only the body's, so what is not live is
 | not drawn again.
 */
const LEFT = 'calc((min(max(var(--at-start), var(--graph-from)), var(--graph-from) + var(--graph-span)) - var(--graph-from)) / var(--graph-span) * 100%)';
const PLACE_STYLE: CSSProperties = {
    left: LEFT,
    width: 'calc((min(var(--at-end), var(--graph-from) + var(--graph-span)) - max(var(--at-start), var(--graph-from))) / var(--graph-span) * 100%)',
};

/*
 | Whole class names, so Tailwind finds them in this file. Maps, not
 | objects: a status comes from a host's data, and one the library does not
 | know (a newer server's, or `__proto__`) finds none and is drawn plainly.
 | A step's tint is laid on a fill inside it, over the page's colour, so the
 | lines under the step do not show through a tint that lets light through.
 */
const TINTS: ReadonlyMap<string, string> = new Map([
    ['not-started', 'bg-muted/40'],
    ['running', 'bg-info/10'],
    ['needs-person', 'bg-warning/20'],
    ['waiting', 'bg-muted'],
    ['done', 'bg-card'],
    ['failed', 'bg-destructive/10'],
    ['stopped', 'bg-muted/40'],
]);

/* A step not started or stopped has a dashed edge. */
const DASHED: ReadonlySet<string> = new Set(['not-started', 'stopped']);

/* A live step's growing edge: 3:1 or more against its tint in both themes. Only live statuses grow. */
const GROWING_EDGES: ReadonlyMap<string, string> = new Map([
    ['running', 'bg-info-line'],
    ['needs-person', 'bg-warning-foreground dark:bg-warning'],
    ['waiting', 'bg-muted-foreground'],
]);

const tintOf = (status: RunStatus) => TINTS.get(status) ?? 'bg-card';
const growingEdgeOf = (status: RunStatus) => GROWING_EDGES.get(status) ?? 'bg-muted-foreground';

const COUNTED: { status: RunStatus; text: (count: number) => string }[] = [
    { status: 'running', text: (count) => `${count} running` },
    { status: 'needs-person', text: (count) => `${count} ${count === 1 ? 'needs' : 'need'} you` },
    { status: 'failed', text: (count) => `${count} failed` },
];

/** Nothing to subscribe to: a value that changes only from server to browser. */
const subscribeToNothing = () => () => undefined;

/** How the host's text is set in a sentence: as it is for a screen reader, or isolated for a title (see `isolate`). */
type Wrap = (text: string) => string;

const asIs: Wrap = (text) => text;

/**
 * A sentence of the graph's own `lead` words and the host's `data`, without
 * bidirectional controls, set by `wrap`, and a full stop unless the data
 * already ends a sentence.
 */
function said(lead: string, data: string, wrap: Wrap): string {
    const text = plainText(data).trim();

    return `${lead}${wrap(text)}${/[.?!]$/.test(text) ? '' : '.'}`;
}

/** A plural: `1 branch`, `3 branches`. */
const count = (amount: number, one: string, many = `${one}s`) => `${amount.toLocaleString('en-US')} ${amount === 1 ? one : many}`;

/**
 * An item's time, as a person reads it: its start and end, dated when they
 * fall on different days in `timeZone`, the end of a live item being now,
 * and a live item's length only once there is a now.
 */
function timeText(span: RunSpan, timeZone: string | undefined, hasNow: boolean): string {
    if (span.end === null) {
        return `From ${formatClockTime(span.start, timeZone)}, end not known.`;
    }

    const [start, end] = formatClockRange(span.start, span.end, timeZone);

    if (span.live) {
        return hasNow ? `From ${start}, still going, ${formatDuration(spanMs(span)!)}.` : `From ${start}, still going.`;
    }

    return `From ${start} to ${end}, ${formatDuration(span.end - span.start)}.`;
}

/** Where an item falls against the window: cut at an edge, before or after it, or inside it (null). */
type Clip = 'start' | 'end' | 'both' | 'before' | 'after' | null;

function clipOf(span: RunSpan | null, place: SpanPlace | null, timeWindow: LanesWindow | null): Clip {
    if (span === null || timeWindow === null) {
        return null;
    }

    if (place === null) {
        return (span.end ?? span.start) < timeWindow.start ? 'before' : 'after';
    }

    return place.clippedStart && place.clippedEnd ? 'both' : place.clippedStart ? 'start' : place.clippedEnd ? 'end' : null;
}

const WINDOW_TEXT: Record<Exclude<Clip, null>, string> = {
    before: 'Before the time shown.',
    after: 'After the time shown.',
    start: 'Began before the time shown.',
    end: 'Runs past the time shown.',
    both: 'Began before the time shown. Runs past the time shown.',
};

/** A visit or attempt from the second, when the data holds a number. */
const ordinal = (value: unknown): number | null => (typeof value === 'number' && value > 1 ? value : null);

/** What the reason of a node in each status says it is. */
const REASON_LEAD: ReadonlyMap<string, string> = new Map([
    ['needs-person', 'Asks: '],
    ['failed', 'Why: '],
    ['stopped', 'Why: '],
    ['waiting', 'Waits on: '],
]);

/**
 * What a branch is, in the words of its item: its place among its fork's
 * branches, and when it joined back. Null for an item that holds no branch.
 */
type BranchWords = { place: string; fork: string; joined: number | null; live: boolean } | null;

/**
 * What an item says beyond its name, in sentences: what it is (a fork, a
 * group), its status, its time, how it falls against the window, its visit
 * and attempt, its activity, which branch it is, and what it asks or why
 * it failed. Without bidirectional controls, as a screen reader hears it
 * (`spoken`), and with the host's text isolated, as its title shows it
 * (`title`).
 */
function describeItem(
    item: BranchItem,
    span: RunSpan | null,
    clip: Clip,
    branch: BranchWords,
    timeZone: string | undefined,
    hasNow: boolean,
): { spoken: string; title: string } {
    const { node } = item;
    const [visitNumber, attemptNumber] = [ordinal(node.visit), ordinal(node.attempt)];
    const visit = [visitNumber !== null ? `visit ${visitNumber}` : null, attemptNumber !== null ? `attempt ${attemptNumber}` : null].filter(
        (part): part is string => part !== null,
    );
    const time = span ? timeText(span, timeZone, hasNow) : null;
    const [activity, reason] = [plainText(node.activity), plainText(node.reason)];
    const lead = REASON_LEAD.get(node.status);
    const kind =
        item.kind === 'fork' ? `Parallel, ${count(item.size, 'branch', 'branches')}.` : item.kind === 'group' ? `Group of ${count(item.size, 'step')}.` : null;
    const say = (wrap: Wrap) => {
        const status = isKnownStatus(node.status) ? statusLabel(node.status) : wrap(statusLabel(node.status));
        const joined =
            branch === null
                ? null
                : branch.joined !== null
                  ? `, joined back at ${formatClockTime(branch.joined, timeZone)}`
                  : branch.live
                    ? ', not back yet'
                    : '';
        const sentences = [
            kind,
            `${status}.`,
            time,
            clip === null ? null : WINDOW_TEXT[clip],
            visit.length > 0 ? `${visit.join(', ').replace(/^./, (first) => first.toUpperCase())}.` : null,
            activity ? said('', activity, wrap) : null,
            branch === null ? null : `${branch.place} of ${wrap(branch.fork)}${joined}.`,
            reason && lead ? said(lead, reason, wrap) : null,
        ];

        return sentences.filter((part): part is string => part !== null).join(' ');
    };

    return { spoken: say(asIs), title: say(isolate) };
}

/** The axis's ticks, as `axisTicks` gives them, worked out once per draw for the labels and the grid. */
type Axis = { step: number; ticks: number[] };

/** The time axis over the lanes, for sighted people: each item says its own times in words. */
function AxisRow({ timeWindow, axis, timeZone, width }: { timeWindow: LanesWindow; axis: Axis; timeZone?: string; width: number }) {
    const length = timeWindow.end - timeWindow.start;
    const room = width > 0 ? Math.min(50, (TICK_HALF / width) * 100) : NOW_LABEL_ROOM;
    const shown = axis.ticks
        .map((tick) => ({ tick, left: ((tick - timeWindow.start) / length) * 100 }))
        .filter(({ left }) => left >= room && left <= 100 - (timeWindow.live ? Math.max(room, NOW_LABEL_ROOM) : room));

    return (
        <div data-slot="branch-graph-axis" aria-hidden="true" className={cn('relative h-6 border-b border-solid', LINE)}>
            {shown.map(({ tick, left }) => (
                <span
                    key={tick}
                    data-part="tick"
                    className="absolute bottom-1 [translate:-50%_0] text-[11px] whitespace-nowrap tabular-nums text-muted-foreground"
                    style={{ left: `${left}%` }}
                >
                    {formatAxisTime(tick, axis.step, timeZone)}
                </span>
            ))}
            {timeWindow.live ? (
                <span
                    data-part="now-label"
                    className="absolute right-0 bottom-1 [translate:50%_0] rounded-sm bg-info px-1 text-[11px] font-medium text-info-foreground"
                >
                    Now
                </span>
            ) : null}
        </div>
    );
}

/**
 * The bar over the graph: how many forks and branches the run has, and how
 * many of its nodes are running, need a person and have failed, as the run
 * model counts them. A polite live region, so a change in a count is
 * announced, and nothing else is. Drawn again only when the run changes,
 * not on a tick.
 */
const Summary = memo(function BranchGraphSummary({ layout }: { layout: BranchLayout }) {
    const forks = layout.items.filter((item) => item.kind === 'fork').length;
    const branches = layout.tracks.length === 0 ? 0 : layout.tracks.length - 1;

    return (
        <div data-slot="branch-graph-summary" className="flex flex-wrap items-center gap-2 text-sm">
            <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2">
                <span data-count="branches" className="mr-1 font-medium">
                    {count(forks, 'fork')}, {count(branches, 'branch', 'branches')}
                </span>
                {COUNTED.map(({ status, text }) => {
                    const amount = layout.counts[status];
                    const Icon = statusIcon(status);

                    return (
                        <Badge
                            key={status}
                            data-count={status}
                            variant={amount > 0 ? statusBadgeVariant(status) : 'outline'}
                            className={cn('border-solid', amount === 0 && 'text-muted-foreground')}
                        >
                            <Icon aria-hidden="true" />
                            {text(amount)}
                        </Badge>
                    );
                })}
            </div>
        </div>
    );
});

type ItemProps = {
    item: BranchItem;
    /** Its span as of now: a new one only while it is live. */
    span: RunSpan | null;
    /** Its start and end in seconds from the graph's origin, for its place (see `PLACE_STYLE`); null when not drawn. */
    from: number | null;
    to: number | null;
    clip: Clip;
    /** Its lane, and where it sits from the top of the graph's body, in pixels. */
    lane: number | null;
    top: number;
    branch: BranchWords;
    tabStop: boolean;
    selected: boolean;
    selectable: boolean;
    timeZone: string | undefined;
    hasNow: boolean;
    register: (id: string, element: HTMLElement | null) => (() => void) | undefined;
    onFocus: (id: string) => void;
    onSelect?: (id: string) => void;
};

/**
 * A node on its lane, by its time: a step as a block with its status's icon
 * and colour and its name, isolated; a fork as a dashed block its branches
 * leave from; a group as a bracket over its steps. A live step's right edge
 * grows into now, a step each second: items do not slide, as a tick would
 * set every item moving. One that began before the window is drawn from
 * its edge with a mark. One not drawn (not started, outside the window, or
 * a group nested past the bracket rows) is in its track's list for screen
 * readers alone. Memoised: a tick draws again only the live items, as only
 * their span changes.
 */
const Item = memo(function BranchGraphItem({
    item,
    span,
    from,
    to,
    clip,
    lane,
    top,
    branch,
    tabStop,
    selected,
    selectable,
    timeZone,
    hasNow,
    register,
    onFocus,
    onSelect,
}: ItemProps) {
    const { node, key, kind } = item;
    const ref = useCallback((element: HTMLElement | null) => register(key, element), [register, key]);
    const description = describeItem(item, span, clip, branch, timeZone, hasNow);
    const name = nodeName(node);
    const Icon = statusIcon(node.status);
    const live = span?.live === true;

    if (from === null || to === null || lane === null || clip === 'before' || clip === 'after' || (kind === 'group' && item.row === null)) {
        return (
            <li data-item-id={key} data-kind={kind} data-status={node.status} data-drawn="false" className="sr-only">
                {plainText(name)}. {description.spoken}
            </li>
        );
    }

    const clippedStart = clip === 'start' || clip === 'both';
    const clippedEnd = clip === 'end' || clip === 'both';
    const group = kind === 'group';
    const style = {
        ...PLACE_STYLE,
        '--at-start': from,
        '--at-end': to,
        top,
        height: group ? BRACKET_PX - 4 : TRACK_PX - 2 * BLOCK_INSET,
    } as CSSProperties;

    return (
        <li
            ref={ref}
            tabIndex={tabStop ? 0 : -1}
            data-item-id={key}
            data-kind={kind}
            data-status={node.status}
            data-lane={lane}
            data-drawn="true"
            data-live={live || undefined}
            data-clipped={clip ?? undefined}
            aria-current={selectable && selected ? 'true' : undefined}
            onFocus={() => onFocus(key)}
            onClick={onSelect ? () => onSelect(key) : undefined}
            style={style}
            className={cn(
                'absolute z-[1] min-w-1.5 overflow-hidden',
                'hover:z-[2] focus-visible:z-[2]',
                BUTTON_FOCUS,
                group
                    ? 'rounded-t-sm border-x-2 border-t-2 border-b-0 border-solid border-muted-foreground bg-background text-foreground'
                    : kind === 'fork'
                      ? cn('rounded-md border border-l-4 border-dashed border-muted-foreground bg-background text-foreground [border-left-style:solid]', statusAccentClass(node.status))
                      : cn(
                            'rounded-md border border-l-4 border-solid border-r-muted-foreground bg-background text-card-foreground',
                            statusAccentClass(node.status),
                            DASHED.has(node.status) && 'border-dashed',
                            BLOCK_SHADOW,
                        ),
                clippedStart && (group ? 'rounded-tl-none border-l-0' : 'rounded-l-none border-l-0'),
                clippedEnd && (group ? 'rounded-tr-none border-r-0' : 'rounded-r-none'),
                onSelect && 'cursor-pointer',
                selectable && selected && SELECTED,
            )}
        >
            <div
                title={`${isolate(plainText(name))}. ${description.title}`}
                data-part={kind === 'step' ? 'fill' : undefined}
                className={cn('flex h-full min-w-0 items-center', group ? 'gap-0.5 px-1' : 'gap-1 px-1.5', kind === 'step' && tintOf(node.status))}
            >
                {clippedStart ? <ChevronLeftIcon aria-hidden="true" data-part="started-earlier" className="-ml-1 size-3.5 shrink-0" /> : null}
                {kind === 'fork' ? <SplitIcon aria-hidden="true" data-part="fork-mark" className="size-3.5 shrink-0 rotate-90" /> : null}
                <Icon
                    aria-hidden="true"
                    className={cn(group ? 'size-3 shrink-0' : 'size-3.5 shrink-0', node.status === 'running' && 'motion-safe:animate-spin')}
                />
                <span data-part="name" className={cn('truncate font-medium', group ? 'text-[11px] leading-none' : 'text-xs')}>
                    <Isolated>{name}</Isolated>
                </span>
                <span className="sr-only">. {description.spoken}</span>
            </div>
            {live && !group ? <span aria-hidden="true" data-part="growing" className={cn('absolute inset-y-0 right-0 w-1', growingEdgeOf(node.status))} /> : null}
        </li>
    );
});

/** A line of a track: along its lane (`track`), or across lanes where it forks or joins (`fork`, `join`). */
type LineSpec = {
    key: string;
    part: 'track-line' | 'fork-line' | 'join-line';
    /** The key of the node whose track it is. */
    track: string;
    /** Its start and end in seconds from the graph's origin; a line across lanes has one moment. */
    from: number;
    to: number;
    /** Its top, and for a line across lanes its height, in pixels. */
    top: number;
    height: number;
    strong: boolean;
};

/**
 * A line of the graph: a track along its lane, or the fork and join lines
 * that leave a lane where a branch starts and come back to it where it
 * ends. Placed by time as items are, and memoised on
 * its own values, so a tick draws again only the lines that grow into now.
 */
const Line = memo(function BranchGraphLine({ part, track, from, to, top, height, strong }: Omit<LineSpec, 'key'>) {
    const across = part === 'fork-line' || part === 'join-line';
    const style = (
        across ? { left: LEFT, top, height, '--at-start': from, '--at-end': to } : { ...PLACE_STYLE, top, '--at-start': from, '--at-end': to }
    ) as CSSProperties;

    return (
        <span
            aria-hidden="true"
            data-part={part}
            data-track={track}
            data-strong={strong || undefined}
            style={style}
            className={cn(
                'absolute',
                across ? 'w-0 border-l-2 [translate:-1px_0]' : 'h-0 border-t-2 [translate:0_-1px]',
                'border-solid',
                strong ? 'z-[1] border-foreground' : 'border-muted-foreground',
            )}
        />
    );
});

/** What the graph keeps of the person's own doing, for one run: reset when another run comes. */
type View = {
    runId: string | null;
    ownSelectedId: string | null;
    activeId: string | null;
    /** How many items are drawn, the latest first: `ITEM_BUDGET`, and as many more each time more are asked for. */
    shown: number;
};

const freshView = (runId: string | null): View => ({ runId, ownSelectedId: null, activeId: null, shown: ITEM_BUDGET });

/** The news gathered for a screen reader: the first three, each cut to 200 characters, and how many more. */
function tell(news: readonly string[]): string {
    const more = news.length - ANNOUNCED;

    return [...news.slice(0, ANNOUNCED), ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');
}

/**
 * A fork's branches by status, as a screen reader hears them: `2 done and 1
 * failed`, the least urgent first, as `RUN_STATUSES` ranks them, and a
 * status the library does not know by its own name, last.
 */
function branchStatuses(layout: BranchLayout, fork: string): { total: number; text: string } {
    const counts = new Map<RunStatus, number>();
    let total = 0;

    for (const item of layout.items) {
        if (item.parent === fork) {
            counts.set(item.node.status, (counts.get(item.node.status) ?? 0) + 1);
            total += 1;
        }
    }

    const parts = [...counts]
        .sort(([a], [b]) => rankOf(b) - rankOf(a))
        .map(([status, amount]) => `${amount} ${isKnownStatus(status) ? statusLabel(status).toLowerCase() : statusLabel(status)}`);
    const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? '');

    return { total, text };
}

/** A status's urgency, most urgent 0; one the library does not know after the least urgent, so it is said last. */
const rankOf = (status: RunStatus) => (isKnownStatus(status) ? RUN_STATUSES.indexOf(status) : -1);

/** What changed that a screen reader is told: a fork whose branches are all back, and the run's end. */
type Seen = { runId: string | null; seeded: boolean; forks: ReadonlyMap<string, boolean>; ended: boolean };

/**
 * A run drawn as lanes over time, forking and joining back: the run on the
 * top lane, each branch of a parallel stage on a lane of its own, which
 * leaves its parent's lane when the fork begins and joins it again when the
 * branch ends. A lane is taken again once its branch has joined, so the
 * graph is as tall as the most branches at once. The whole run shows, from
 * its first start to its end, or to now while it is live, and a narrow
 * graph scrolls sideways in its own box, opening at its latest time. With
 * no now (see `useNow`), a live step is drawn as a mark at its start, with
 * no running length and no now line, until the viewer's clock comes. At
 * most 2,000 items are drawn, the latest first, and more on request.
 */
export function BranchGraph({ run, now: clock, onSelect, selectedId, label = 'Branches', timeZone, className }: BranchGraphProps) {
    const layout = useMemo(() => layoutBranches(run), [run]);
    const { items, tracks, extent } = layout;
    const now = useNow(extent.hasLive, clock);
    const hasNow = now !== null;
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolved = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /** The zone times are written in: the one given, else UTC until the page has hydrated, then the viewer's. */
    const zone = resolved ?? (hydrated ? undefined : 'UTC');
    const timeWindow = windowOf(extent, now);
    const root = items[0];
    const runId = root?.key ?? null;
    const [stored, setView] = useState(() => freshView(runId));
    let view = stored;

    if (view.runId !== runId) {
        view = freshView(runId);
        setView(view);
    }

    /* Each item once per change of the run: its span without now, its branch's words, and its rank for the budget. */
    const model = useMemo(() => {
        const base = new Map(items.map((item) => [item.key, spanAt(item.parts, Number.NEGATIVE_INFINITY)] as const));
        const branches = new Map<string, BranchWords>();

        for (const track of tracks) {
            if (track.fork !== null) {
                const fork = layout.byKey.get(track.fork)!;
                const span = base.get(track.owner) ?? null;

                branches.set(track.owner, {
                    place: `Branch ${track.position + 1} of ${track.siblings}`,
                    fork: plainText(nodeName(fork.node)),
                    joined: track.parts.live || span === null ? null : span.end,
                    live: track.parts.live,
                });
            }
        }

        /* Each track's items, in the run's order. */
        const byTrack: BranchItem[][] = tracks.map(() => []);

        for (const item of items) {
            byTrack[item.track].push(item);
        }

        /* The latest first, by start; an item not started yet, which is listed and not drawn, after them all. */
        const ranked = [...items].sort(
            (a, b) => (base.get(b.key)?.start ?? Number.NEGATIVE_INFINITY) - (base.get(a.key)?.start ?? Number.NEGATIVE_INFINITY) || 0,
        );

        return { base, branches, byTrack, ranked };
    }, [items, tracks, layout]);
    const { base, branches, byTrack, ranked } = model;
    const drawnKeys = useMemo(() => new Set(ranked.slice(0, view.shown).map((item) => item.key)), [ranked, view.shown]);
    const hidden = ranked.length - drawnKeys.size;

    /*
     | Each lane drawn, and where it sits: a lane holding an item in the
     | budget with a time, its brackets' rows over its steps. Worked out once
     | per change of the run or the budget, not on a tick, so a tick moves
     | nothing up or down.
     */
    const lanes = useMemo(() => {
        const shown = new Set<number>();

        for (const item of items) {
            const lane = tracks[item.track].lane;

            if (lane !== null && drawnKeys.has(item.key) && base.get(item.key) !== null) {
                shown.add(lane);
            }
        }

        const tops = new Map<number, { top: number; line: number; rows: number }>();
        let top = 0;

        for (let lane = 0; lane < layout.laneCount; lane += 1) {
            if (shown.has(lane)) {
                const rows = layout.bracketRows[lane];

                tops.set(lane, { top, line: top + rows * BRACKET_PX + TRACK_PX / 2, rows });
                top += rows * BRACKET_PX + TRACK_PX;
            }
        }

        return { tops, height: top };
    }, [items, tracks, drawnKeys, base, layout]);

    /*
     | A development warning, once for each set of ids given twice: it names
     | the first 20, its controls written as escapes, and counts the rest, as
     | the other run views do. A production build does none of this work.
     */
    const warned = useRef('');

    useEffect(() => {
        if (layout.duplicates.length === 0 || !isDevelopment()) {
            return;
        }

        const ids = [...new Set(layout.duplicates)];
        const key = JSON.stringify(ids);

        if (key === warned.current) {
            return;
        }

        warned.current = key;
        console.warn(
            `BranchGraph: ${nameIds(ids)} ${ids.length === 1 ? 'is the id' : 'are ids'} of more than one node. Each id keeps its first node, depth first; the later ones are left out, with what is under them.`,
        );
    }, [layout.duplicates]);

    /*
     | What a screen reader is told: a fork whose branches are all back, and
     | the run's end, gathered for a second and told together, or what "Show
     | more" added. The first data of a run is history, not news, and so is
     | the first data after a run drawn with nothing started, as while it
     | loads, and another run's.
     */
    const [told, setToldNow] = useState('');
    const setTold = useCallback((text: string) => setToldNow((was) => (was === text ? `${text}\u00a0` : text)), []);
    const seen = useRef<Seen>({ runId: null, seeded: false, forks: new Map(), ended: false });
    const gathered = useRef<{ runId: string | null; news: string[]; timer?: ReturnType<typeof setTimeout> }>({ runId, news: [] });

    useEffect(() => {
        const forks = joinedForks(layout);
        const ended = root !== undefined && isEnded(root.node.status);
        const was = seen.current;
        const started = extent.first !== Number.POSITIVE_INFINITY;
        const same = was.runId === runId;

        /* A reload of the same run that holds less (no children, nothing started) forgets nothing: a fork not in it keeps what was known. */
        seen.current = {
            runId,
            seeded: started || (same && was.seeded),
            forks: same ? new Map([...was.forks, ...forks]) : forks,
            ended: ended || (same && !started && was.ended),
        };

        if (gathered.current.runId !== runId) {
            clearTimeout(gathered.current.timer);
            gathered.current = { runId, news: [] };
        }

        if (was.runId !== runId || !was.seeded) {
            return;
        }

        const news: string[] = [];

        for (const [key, joined] of forks) {
            if (joined && was.forks.get(key) !== true) {
                const fork = layout.byKey.get(key)!;
                const { total, text } = branchStatuses(layout, key);

                news.push(cutText(plainText(`${nodeName(fork.node)}: ${count(total, 'branch', 'branches')} back, ${text}.`), ANNOUNCED_LENGTH));
            }
        }

        if (ended && !was.ended) {
            news.push(cutText(plainText(`${nodeName(root.node)} ended: ${statusLabel(root.node.status)}.`), ANNOUNCED_LENGTH));
        }

        if (news.length === 0) {
            return;
        }

        const gathering = gathered.current;

        gathering.news.push(...news);

        if (gathering.timer === undefined) {
            gathering.timer = setTimeout(() => {
                const all = gathering.news;

                gathering.news = [];
                gathering.timer = undefined;
                setTold(tell(all));
            }, TELL_MS);
        }
    }, [layout, runId, root, extent]);

    useEffect(() => () => clearTimeout(gathered.current.timer), []);

    const { register, focus } = useTreeItems();
    const latest = useRef({ layout, onSelect });

    latest.current = { layout, onSelect };

    const select = useCallback((key: string) => {
        const item = latest.current.layout.byKey.get(key);

        if (item && latest.current.onSelect) {
            setView((current) => ({ ...current, ownSelectedId: key }));
            latest.current.onSelect(item.node);
        }
    }, []);
    const setActiveId = useCallback((key: string) => setView((current) => ({ ...current, activeId: key })), []);
    const selectable = onSelect !== undefined || selectedId !== undefined;
    const selected = selectedId !== undefined ? selectedId : view.ownSelectedId;

    /* Where items sit, in seconds from an origin kept while the run does not change, so a tick moves only the window. */
    const origin = useMemo(() => timeWindow?.start ?? 0, [layout]); // eslint-disable-line react-hooks/exhaustive-deps
    const seconds = (ms: number) => (ms - origin) / 1_000;

    /* Each item in the budget as of now: a live one's span grows, the rest keep theirs. */
    const placed = items
        .filter((item) => drawnKeys.has(item.key))
        .map((item) => {
            const span = item.parts.live && now !== null ? spanAt(item.parts, now) : (base.get(item.key) ?? null);
            const place = span && timeWindow ? placeSpan(span, timeWindow) : null;
            const lane = tracks[item.track].lane;
            const drawn = place !== null && lane !== null && lanes.tops.has(lane) && (item.kind !== 'group' || item.row !== null);

            return { item, span, place, lane: drawn ? lane : null, clip: clipOf(span, place, timeWindow) };
        });

    /*
     | The rows the keyboard moves along, top to bottom: each lane's bracket
     | rows, then its steps' row, each in time order.
     */
    const keyRows: (typeof placed)[] = [];
    const rowOf = new Map<string, number>();

    {
        const byRow = new Map<string, typeof placed>();

        for (const one of placed) {
            if (one.lane !== null) {
                const row = `${one.lane}:${one.item.kind === 'group' ? one.item.row! : GROUP_ROWS}`;

                const list = byRow.get(row);

                if (list === undefined) {
                    byRow.set(row, [one]);
                } else {
                    list.push(one);
                }
            }
        }

        const order = [...byRow.keys()].sort((a, b) => {
            const [laneA, rowA] = a.split(':').map(Number);
            const [laneB, rowB] = b.split(':').map(Number);

            return laneA - laneB || rowA - rowB;
        });

        for (const row of order) {
            const list = byRow.get(row)!.sort((a, b) => a.span!.start - b.span!.start || a.item.depth - b.item.depth);

            list.forEach((one) => rowOf.set(one.item.key, keyRows.length));
            keyRows.push(list);
        }
    }

    const firstDrawn = keyRows.find((row) => row.some((one) => one.item.kind !== 'group'))?.find((one) => one.item.kind !== 'group')?.item.key ?? keyRows[0]?.[0]?.item.key ?? null;
    const tabStop =
        view.activeId !== null && rowOf.has(view.activeId) ? view.activeId : selected !== null && rowOf.has(selected) ? selected : firstDrawn;
    const moveTo = (key: string | undefined) => {
        if (key !== undefined) {
            setActiveId(key);
            focus(key);
        }
    };

    /* "Show more": draw the next items back in time, say so, and take focus to the first of them drawn. */
    const focusAfterMore = useRef<string[] | null>(null);
    const showMore = () => {
        const more = ranked.slice(view.shown, view.shown + ITEM_BUDGET).map((item) => item.key);

        focusAfterMore.current = more;
        setView((current) => ({ ...current, shown: current.shown + ITEM_BUDGET }));
        const queued = more.filter((key) => base.get(key) === null).length;

        setTold(queued === 0 ? `${count(more.length, 'earlier item')} shown.` : `${count(more.length, 'more item')} shown, ${queued.toLocaleString('en-US')} of them not started yet.`);
    };

    useLayoutEffect(() => {
        const more = focusAfterMore.current;

        if (more === null) {
            return;
        }

        focusAfterMore.current = null;

        const added = new Set(more);
        const first = keyRows.flat().find((one) => added.has(one.item.key));

        /* None of them drawn (an item not started yet is listed, not drawn): keep focus in the graph, on its tab stop. */
        moveTo(first?.item.key ?? tabStop ?? undefined);
    });

    /* The track of the item focused, while focus is in the graph, and of the item selected, drawn strong. */
    const [focusIn, setFocusIn] = useState(false);
    const strong = new Set<number>();

    for (const key of [selectable ? selected : null, focusIn ? view.activeId : null]) {
        const item = key === null ? undefined : layout.byKey.get(key);

        if (item !== undefined) {
            strong.add(item.track);
        }
    }

    /* The lines of each track with an item drawn: along its lane, and where it forks and joins. */
    const lines: LineSpec[] = [];

    if (timeWindow !== null) {
        const drawnTracks = new Set(placed.filter((one) => one.lane !== null).map((one) => one.item.track));

        for (const track of tracks) {
            const at = track.lane === null ? undefined : lanes.tops.get(track.lane);
            const span = track.parts.live && now !== null ? spanAt(track.parts, now) : (base.get(track.owner) ?? null);

            if (!drawnTracks.has(track.index) || at === undefined || span === null) {
                continue;
            }

            const end = span.end ?? span.start;
            const owner = track.owner;
            const isStrong = strong.has(track.index);
            const add = (part: LineSpec['part'], from: number, to: number, top: number, height = 0) =>
                lines.push({ key: JSON.stringify([owner, part]), part, track: owner, from: seconds(from), to: seconds(to), top, height, strong: isStrong });

            add('track-line', span.start, end, at.line);

            const parent = track.parent === null ? undefined : lanes.tops.get(tracks[track.parent].lane ?? -1);

            if (parent !== undefined) {
                add('fork-line', span.start, span.start, parent.line, at.line - parent.line);

                if (!span.live && span.end !== null) {
                    add('join-line', span.end, span.end, parent.line, at.line - parent.line);
                }
            }
        }
    }

    /* Each track's words for its branch, the run's track named by the run alone. */
    const trackLabel = (track: BranchTrack) => {
        const owner = layout.byKey.get(track.owner)!;
        const name = plainText(nodeName(owner.node));

        return track.fork === null ? name : `${name}, ${branches.get(track.owner)!.place.toLowerCase()} of ${branches.get(track.owner)!.fork}`;
    };

    /** The keys of the graph, on an item only. */
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        const key = target.dataset.itemId;
        const rowIndex = key === undefined ? undefined : rowOf.get(key);

        if (key === undefined || rowIndex === undefined) {
            return;
        }

        const row = keyRows[rowIndex];
        const index = row.findIndex((one) => one.item.key === key);
        const current = row[index];
        const across = (direction: 1 | -1) => {
            for (let next = rowIndex + direction; next >= 0 && next < keyRows.length; next += direction) {
                const candidates = keyRows[next].map((one) => ({ id: one.item.key, start: one.span!.start, end: one.span!.end ?? one.span!.start }));

                if (candidates.length > 0) {
                    return nearestBlock(candidates, { start: current.span!.start, end: current.span!.end ?? current.span!.start });
                }
            }

            return undefined;
        };

        switch (event.key) {
            case 'ArrowRight':
                moveTo(row[index + 1]?.item.key);
                break;
            case 'ArrowLeft':
                moveTo(row[index - 1]?.item.key);
                break;
            case 'Home':
                moveTo(row[0].item.key);
                break;
            case 'End':
                moveTo(row[row.length - 1].item.key);
                break;
            case 'ArrowDown':
                moveTo(across(1));
                break;
            case 'ArrowUp':
                moveTo(across(-1));
                break;
            case 'Enter':
                if (!onSelect) {
                    return;
                }
                select(key);
                break;
            case ' ':
                // Space on a focused item never scrolls the page, whether or not it selects.
                if (onSelect) {
                    select(key);
                }
                break;
            default:
                return;
        }

        event.preventDefault();
    };

    /* The body's width, measured, so the axis takes a tick for each 64 px of it. */
    const body = useRef<HTMLDivElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);

    useLayoutEffect(() => {
        const element = body.current;

        if (!element) {
            return;
        }

        const measure = () => setWidth(element.clientWidth);

        measure();

        const observer = new ResizeObserver(measure);

        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    /* A graph opens at its latest time: on a phone, where now is, rather than its first minutes. */
    const scrolledFor = useRef<string | null | undefined>(undefined);
    const hasDrawn = lanes.tops.size > 0;

    useLayoutEffect(() => {
        const box = scroller.current;

        if (!hasDrawn || box === null || scrolledFor.current === runId) {
            return;
        }

        scrolledFor.current = runId;
        box.scrollLeft = box.scrollWidth - box.clientWidth;
    }, [hasDrawn, runId]);

    const axis = timeWindow ? axisTicks(timeWindow, zone, tickCount(width)) : null;
    const windowLength = timeWindow ? timeWindow.end - timeWindow.start : 1;
    const bodyStyle = {
        height: lanes.height,
        ...(timeWindow ? { '--graph-from': seconds(timeWindow.start), '--graph-span': windowLength / 1_000 } : {}),
    } as CSSProperties;
    const placedByKey = new Map(placed.map((one) => [one.item.key, one] as const));
    const onBlur = (event: FocusEvent<HTMLDivElement>) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
            setFocusIn(false);
        }
    };

    return (
        <div data-slot="branch-graph" className={cn('flex min-w-0 flex-col gap-3', className)}>
            <Summary layout={layout} />
            {items.length === 0 ? <p className="text-sm text-muted-foreground">Nothing to draw yet.</p> : null}
            {items.length > 0 && !hasDrawn ? <p className="text-sm text-muted-foreground">Nothing has started yet.</p> : null}
            <div ref={scroller} data-slot="branch-graph-scroller" className="overflow-x-auto pb-2">
                <div className={cn('pr-6', hasDrawn && 'min-w-[36rem]')}>
                    {timeWindow && axis && hasDrawn ? <AxisRow timeWindow={timeWindow} axis={axis} timeZone={zone} width={width} /> : null}
                    <div
                        ref={body}
                        role="group"
                        aria-label={label}
                        data-slot="branch-graph-body"
                        onKeyDown={onKeyDown}
                        onFocus={() => setFocusIn(true)}
                        onBlur={onBlur}
                        style={bodyStyle}
                        className="relative isolate"
                    >
                        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
                            {[...lanes.tops].map(([lane, at]) => (
                                <span
                                    key={lane}
                                    data-part="lane"
                                    className={cn('absolute inset-x-0 border-b border-solid', LINE)}
                                    style={{ top: at.top, height: at.rows * BRACKET_PX + TRACK_PX }}
                                />
                            ))}
                            {timeWindow && axis && hasDrawn
                                ? axis.ticks.map((tick) => (
                                      <span
                                          key={tick}
                                          data-part="grid-line"
                                          className={cn('absolute inset-y-0 border-l border-dashed', LINE)}
                                          style={{ left: `${((tick - timeWindow.start) / windowLength) * 100}%` }}
                                      />
                                  ))
                                : null}
                        </div>
                        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                            {lines.map(({ key, ...spec }) => (
                                <Line key={key} {...spec} />
                            ))}
                            {timeWindow?.live && hasDrawn ? (
                                <span data-part="now" className="absolute inset-y-0 right-0 border-r-2 border-solid border-info-line" />
                            ) : null}
                        </div>
                        {tracks.map((track) => {
                            const shown = byTrack[track.index].filter((item) => placedByKey.has(item.key));

                            if (shown.length === 0) {
                                return null;
                            }

                            return (
                                <ul key={track.owner} role="list" aria-label={trackLabel(track)} data-track={track.owner}>
                                    {shown.map((item) => {
                                        const one = placedByKey.get(item.key)!;
                                        const at = one.lane === null ? undefined : lanes.tops.get(one.lane);
                                        const top =
                                            at === undefined
                                                ? 0
                                                : item.kind === 'group'
                                                  ? at.top + item.row! * BRACKET_PX + 2
                                                  : at.top + at.rows * BRACKET_PX + BLOCK_INSET;

                                        return (
                                            <Item
                                                key={item.key}
                                                item={item}
                                                span={one.span}
                                                from={one.span && one.place ? seconds(one.span.start) : null}
                                                to={one.span && one.place ? seconds(one.span.end ?? one.span.start) : null}
                                                clip={one.clip}
                                                lane={one.lane}
                                                top={top}
                                                branch={branches.get(item.key) ?? null}
                                                tabStop={item.key === tabStop}
                                                selected={item.key === selected}
                                                selectable={selectable}
                                                timeZone={zone}
                                                hasNow={hasNow}
                                                register={register}
                                                onFocus={setActiveId}
                                                onSelect={onSelect ? select : undefined}
                                            />
                                        );
                                    })}
                                </ul>
                            );
                        })}
                    </div>
                </div>
            </div>
            {hidden > 0 ? (
                <div data-part="more" className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Button size="sm" variant="outline" className={cn('border-solid', BUTTON_FOCUS)} onClick={showMore}>
                        Show {Math.min(hidden, ITEM_BUDGET).toLocaleString('en-US')} more {Math.min(hidden, ITEM_BUDGET) === 1 ? 'item' : 'items'}
                    </Button>
                    <span>
                        {count(hidden, 'item')} {hidden === 1 ? 'is' : 'are'} not drawn.
                    </span>
                </div>
            ) : null}
            <p data-slot="branch-graph-announcer" aria-live="polite" className="sr-only">
                {told}
            </p>
        </div>
    );
}
