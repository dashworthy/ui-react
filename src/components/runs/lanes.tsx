import { ChevronLeftIcon } from 'lucide-react';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent } from 'react';
import { useActionLatch } from '../../lib/runs/action-latch';
import type { ActionLatch } from '../../lib/runs/action-latch';
import { formatClockRange, formatClockTime, formatDuration, resolveTimeZone } from '../../lib/runs/format';
import { HANDOFF_LIGHT_MS, useHandoffArrivals } from '../../lib/runs/handoffs';
import { Isolated } from '../../lib/runs/isolated';
import {
    axisTicks,
    cleanLanes,
    formatAxisTime,
    handoffPath,
    handoffStart,
    lanesExtent,
    nearestBlock,
    placeSpan,
    tickCount,
    windowOf,
} from '../../lib/runs/lanes';
import type { LanesWindow, SpanPlace } from '../../lib/runs/lanes';
import { isKnownStatus, statusAccentClass, statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { cutText, dataText, isolate, nodeName, plainText } from '../../lib/runs/text';
import { spanMs, spanOf, toMs } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import type { RunAnswer, RunLane, RunMoment, RunNode, RunPart, RunStatus } from '../../lib/runs/types';
import { SettleLayoutContext, useSettleLayout, useSettledClick } from '../../lib/runs/settled-click';
import { useNow } from '../../lib/runs/use-now';
import { isDevelopment, nameIds } from '../../lib/runs/warnings';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { AnswerButtons, BUTTON_FOCUS, NotTaken } from './run-tree-reason';
import { useTreeItems } from './use-tree-items';

export type RunLanesProps = {
    /**
     * The lanes, top to bottom: a worker or a run each, with its blocks over
     * time. Ids are meant to be unique: the first lane of an id, and the
     * first block of an id across every lane, are drawn, and a later one is
     * left out, as is an entry that is not a lane or a block.
     */
    lanes: readonly RunLane[];
    /**
     * What run, or set of runs, the lanes show. Lanes with another id are
     * drawn afresh: their handoffs are history, not news, and nothing stays
     * selected. Without it the lanes are one run however they change.
     */
    id?: string;
    /**
     * How much time shows, in milliseconds, ending at now while anything is
     * live and at the last end otherwise (a host may show the last half hour),
     * held to a second at least and 366 days at most. Without it, all of the
     * lanes' time shows, 366 days of it at most. A block that ran past the
     * window's start is cut at it, and marked; one wholly outside is not
     * drawn, but its lane still lists it for a screen reader.
     */
    windowMs?: number;
    /**
     * Now, for live times: the app's clock (its server's time, or a fixed
     * moment). Without one the lanes tick on the viewer's clock, each second
     * while a block is live, and on a server or until the page has hydrated
     * a live block is a mark at its start, with no now line.
     */
    now?: RunMoment | null;
    /**
     * Called with a block and its lane when the person selects it, by a
     * click or with Enter or Space. Without it, blocks are not selectable.
     */
    onSelect?: (block: RunPart, lane: RunLane) => void;
    /**
     * The selected block's id, for an app that holds the selection (null for
     * none), marked with or without `onSelect`. Without it, the lanes
     * remember the last block selected.
     */
    selectedId?: string | null;
    /**
     * Answers a block that needs a person. Approve and Reject show in its
     * decision only when this is given. A gate takes one answer: a
     * pointer's click counts once the buttons have stood half a second
     * where they are, and after a press they say what is being sent and
     * take no other until the app passes a new `answerError`, the gate moves
     * on (its status changes, or it comes to another visit or attempt), or
     * another run comes.
     */
    onAnswer?: (block: RunPart, answer: RunAnswer, lane: RunLane) => void;
    /**
     * Why the last answer sent was not taken: the host's message. It shows
     * in an alert under the decision it was for, or over the lanes when
     * nothing was sent in this run, and a value set or changed after a press
     * lets that gate take an answer again.
     */
    answerError?: string | null;
    /** The lanes' accessible name; `Lanes` by default. */
    label?: string;
    /**
     * The IANA zone the axis and a block's start and end are shown in; the
     * viewer's own by default, which is UTC on a server and until the page
     * has hydrated. It changes only how they are written: a moment with no
     * offset is read as UTC whatever this is.
     */
    timeZone?: string;
    className?: string;
};

/** A block as the lanes hold it, whatever the time: where it is, who handed it work, and its time without now. */
type Entry = {
    /** Its id, as text. */
    key: string;
    block: RunPart;
    lane: RunLane;
    laneIndex: number;
    /** Its span with no now: a live block's is an instant at its start. Null when it has no start or has not started. */
    span: RunSpan | null;
    /** The block that handed it work, when the lanes hold it. */
    giver: Entry | null;
};

/** A block as of now: its span, and its place in the window, or null when not drawn. */
type Placed = {
    entry: Entry;
    span: RunSpan | null;
    place: SpanPlace | null;
};

/**
 * The id of the tree the lanes are read as for their handoffs' light: one
 * no block's id is, as the tree keeps only the first node of each id.
 */
const LANES_ROOT_ID = '\u0000lanes';

/**
 * The most lanes and blocks drawn at once, together, the latest blocks
 * first, as the run tree draws at most 2,000 cards (#26's `CARD_BUDGET`).
 */
const BLOCK_BUDGET = 2_000;

/** How long the lanes gather arrivals before a screen reader is told of them, as ./run-timeline does. */
const TELL_MS = 1_000;

/** The width of the lanes' name column, narrower in a narrow box; the tracks start after it. */
const NAME_COLUMN = 'grid grid-cols-[7.5rem_minmax(0,1fr)] @lg:grid-cols-[11rem_minmax(0,1fr)]';

/** Where the tracks start, as the name column is wide. */
const TRACKS_LEFT = 'left-30 @lg:left-44';

/** A live view leaves out an axis tick this near its right edge, where the Now label sits. */
const NOW_LABEL_ROOM = 6;

/** The lanes' lines and edges: 3:1 or more against the page in both themes, with a style of their own, so they draw in a shadow root. */
const LINE = 'border-solid border-muted-foreground/80';

/*
 | A block's shadow, its lit ring and the selection, written out, so they
 | draw in a shadow root too, where Tailwind's shadow, ring and inset-ring
 | utilities read variables no one registers, as #26's card has them.
 */
const BLOCK_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';
const LIT_RING = '[box-shadow:inset_0_0_0_2px_var(--color-info-line)]';
const SELECTED = 'outline-solid [outline-width:2px] outline-primary';

/*
 | A block's place by time: its start and end are CSS variables in seconds
 | from the lanes' origin, and the window's start and length are the body's.
 | A tick changes only the body's, so a block not live is not drawn again.
 */
const PLACE_STYLE: CSSProperties = {
    left: 'calc((max(var(--block-start), var(--lanes-from)) - var(--lanes-from)) / var(--lanes-span) * 100%)',
    width:
        'calc((min(var(--block-end), var(--lanes-from) + var(--lanes-span)) - max(var(--block-start), var(--lanes-from))) / var(--lanes-span) * 100%)',
};

/*
 | Whole class names, so Tailwind finds them in this file. Maps, not
 | objects: a status comes from a host's data, and one the library does not
 | know (a newer server's, or `__proto__`) finds none and is drawn plainly.
 */
const TINTS: ReadonlyMap<string, string> = new Map([
    ['not-started', 'border-dashed bg-muted/40'],
    ['running', 'bg-info/10'],
    ['needs-person', 'bg-warning/20'],
    ['waiting', 'bg-muted'],
    ['done', 'bg-card'],
    ['failed', 'bg-destructive/10'],
    ['stopped', 'border-dashed bg-muted/40'],
]);

/* A live block's growing edge: 3:1 or more against its tint in both themes. Only live statuses grow. */
const GROWING_EDGES: ReadonlyMap<string, string> = new Map([
    ['running', 'bg-info-line'],
    ['needs-person', 'bg-warning-foreground dark:bg-warning'],
    ['waiting', 'bg-muted-foreground'],
]);

/** A block's tint: plain card for a status the library does not know, as its badge is plain. */
const tintOf = (status: RunStatus) => TINTS.get(status) ?? 'bg-card';
const growingEdgeOf = (status: RunStatus) => GROWING_EDGES.get(status) ?? 'bg-muted-foreground';

/** The most arrivals a screen reader hears at once, each cut to `ANNOUNCED_LENGTH` characters; the rest are counted. */
const ANNOUNCED = 3;
const ANNOUNCED_LENGTH = 200;

/** Nothing to subscribe to: a value that changes only from server to browser. */
const subscribeToNothing = () => () => undefined;

const COUNTED: { status: RunStatus; text: (count: number) => string }[] = [
    { status: 'running', text: (count) => `${count} running` },
    { status: 'needs-person', text: (count) => `${count} ${count === 1 ? 'needs' : 'need'} you` },
    { status: 'failed', text: (count) => `${count} failed` },
];

/** The text with a full stop, unless it already ends a sentence. */
function sentence(text: string): string {
    return /[.?!]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;
}

/** How the host's text is set in a sentence: as it is for a screen reader, or isolated for a title (see `isolate`). */
type Wrap = (text: string) => string;

const asIs: Wrap = (text) => text;

/**
 * A sentence of the lanes' own `lead` words and the host's `data`, without
 * bidirectional controls, set by `wrap`, and a full stop unless the data
 * already ends a sentence.
 */
function said(lead: string, data: string, wrap: Wrap, after = ''): string {
    const text = plainText(data).trim();

    return `${lead}${wrap(text)}${after}${after === '' && /[.?!]$/.test(text) ? '' : '.'}`;
}

/**
 * A block's time, as a person reads it: its start and end, dated when they
 * fall on different days in `timeZone`, the end of a live block being now,
 * and a live block's length only once there is a now.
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

/** Where a block falls against the window: cut at an edge, before or after it, or inside it (null). */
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

/**
 * What a block says beyond its name, in sentences: its status, its time, how
 * it falls against the window, its visit and attempt, its activity, who
 * handed it work and from which lane, and what it asks or why it failed.
 * Without bidirectional controls, as a screen reader hears it (`spoken`),
 * and with the host's text isolated, as its title shows it (`title`).
 */
function describeBlock(
    entry: Entry,
    span: RunSpan | null,
    clip: Clip,
    timeZone: string | undefined,
    hasNow: boolean,
): { spoken: string; title: string } {
    const { block, lane, giver } = entry;
    const [visitNumber, attemptNumber] = [ordinal(block.visit), ordinal(block.attempt)];
    const visit = [
        visitNumber !== null ? `visit ${visitNumber}` : null,
        attemptNumber !== null ? `attempt ${attemptNumber}` : null,
    ].filter((part): part is string => part !== null);
    const time = span ? timeText(span, timeZone, hasNow) : null;
    const handoffText = plainText(block.handoff?.text);
    const [activity, reason] = [plainText(block.activity), plainText(block.reason)];
    const say = (wrap: Wrap) => {
        const status = isKnownStatus(block.status) ? statusLabel(block.status) : wrap(statusLabel(block.status));
        const handoff = block.handoff
            ? giver
                ? `Handed work by ${wrap(plainText(nodeName(giver.block)))}${giver.lane.id === lane.id ? '' : `, in ${wrap(plainText(nodeName(giver.lane)))}`}`
                : handoffText
                  ? 'Handed work'
                  : null
            : null;
        const sentences = [
            `${status}.`,
            time,
            clip === null ? null : WINDOW_TEXT[clip],
            visit.length > 0 ? sentence(visit.join(', ').replace(/^./, (first) => first.toUpperCase())) : null,
            activity ? said('', activity, wrap) : null,
            handoff === null ? null : handoffText ? said(`${handoff}: `, handoffText, wrap) : `${handoff}.`,
            reason && block.status === 'needs-person' ? said('Asks: ', reason, wrap) : null,
            reason && block.status === 'failed' ? said('Why: ', reason, wrap) : null,
        ];

        return sentences.filter((part): part is string => part !== null).join(' ');
    };

    return { spoken: say(asIs), title: say(isolate) };
}

/** Each lane's track, by lane id: its top and height inside the lanes' body, for drawing handoffs. */
type Geometry = { width: number; tracks: ReadonlyMap<string, { top: number; height: number }> };

function sameGeometry(a: Geometry, b: Geometry): boolean {
    return (
        a.width === b.width &&
        a.tracks.size === b.tracks.size &&
        [...a.tracks].every(([id, track]) => {
            const other = b.tracks.get(id);

            return other !== undefined && other.top === track.top && other.height === track.height;
        })
    );
}

/**
 * The bar over the lanes: how many lanes there are, and how many blocks are
 * running, need a person and have failed. A polite live region, so a
 * change in a count is announced, and nothing else is. Drawn again only
 * when the lanes change, not on a tick.
 */
const Summary = memo(function RunLanesSummary({ lanes }: { lanes: readonly RunLane[] }) {
    const counts = new Map<RunStatus, number>();

    lanes.forEach((lane) => lane.blocks.forEach((block) => counts.set(block.status, (counts.get(block.status) ?? 0) + 1)));

    return (
        <div data-slot="run-lanes-summary" className="flex flex-wrap items-center gap-2 text-sm">
            <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2">
                <span data-count="lanes" className="mr-1 font-medium">
                    {lanes.length} {lanes.length === 1 ? 'lane' : 'lanes'}
                </span>
                {COUNTED.map(({ status, text }) => {
                    const count = counts.get(status) ?? 0;
                    const Icon = statusIcon(status);

                    return (
                        <Badge
                            key={status}
                            data-count={status}
                            variant={count > 0 ? statusBadgeVariant(status) : 'outline'}
                            className={cn(count === 0 && 'text-muted-foreground')}
                        >
                            <Icon aria-hidden="true" />
                            {text(count)}
                        </Badge>
                    );
                })}
            </div>
        </div>
    );
});

/** The axis's ticks, as `axisTicks` gives them, worked out once per draw for the labels and the grid. */
type Axis = { step: number; ticks: number[] };

/** The time axis over the tracks, for sighted people: each block says its own times in words. */
function AxisRow({ timeWindow, axis, timeZone }: { timeWindow: LanesWindow; axis: Axis; timeZone?: string }) {
    const length = timeWindow.end - timeWindow.start;
    const shown = axis.ticks
        .map((tick) => ({ tick, left: ((tick - timeWindow.start) / length) * 100 }))
        .filter(({ left }) => !timeWindow.live || left <= 100 - NOW_LABEL_ROOM);

    return (
        <div data-slot="run-lanes-axis" aria-hidden="true" className={NAME_COLUMN}>
            <div className="sticky left-0 z-[3] bg-background" />
            <div data-part="baseline" className={cn('relative h-6 border-b', LINE)}>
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
        </div>
    );
}

type BlockProps = {
    entry: Entry;
    /** Its span as of now: a new one only while it is live. */
    span: RunSpan | null;
    /** Its start and end in seconds from the lanes' origin, for its place (see `PLACE_STYLE`); null when not drawn. */
    from: number | null;
    to: number | null;
    clip: Clip;
    tabStop: boolean;
    selected: boolean;
    selectable: boolean;
    lit: boolean;
    timeZone: string | undefined;
    hasNow: boolean;
    register: (id: string, element: HTMLElement | null) => (() => void) | undefined;
    onFocus: (id: string) => void;
    onSelect?: (id: string) => void;
};

/**
 * A block on its lane's track, from its start to its end, or to now while
 * live, with its status's icon and colour and its name, isolated. A live
 * block's right edge grows into now, a step each second: blocks do not
 * slide, as a tick would set every block moving. A block that began before
 * the window is drawn from its edge with a mark. A block just handed work
 * shows an inset ring, so a selected one keeps its ring outside it. A block
 * not drawn (outside the window, or with no start) is in its lane's list
 * for screen readers alone. Memoised: a tick draws again only the live
 * blocks, as only their span changes.
 */
const Block = memo(function RunLanesBlock({
    entry,
    span,
    from,
    to,
    clip,
    tabStop,
    selected,
    selectable,
    lit,
    timeZone,
    hasNow,
    register,
    onFocus,
    onSelect,
}: BlockProps) {
    const { block, key } = entry;
    const ref = useCallback((element: HTMLElement | null) => register(key, element), [register, key]);
    const description = describeBlock(entry, span, clip, timeZone, hasNow);
    const name = nodeName(block);
    const Icon = statusIcon(block.status);
    const live = span?.live === true;

    if (from === null || to === null || clip === 'before' || clip === 'after') {
        return (
            <li data-block-id={key} data-status={block.status} data-outside="true" className="sr-only">
                {plainText(name)}. {description.spoken}
            </li>
        );
    }

    const clippedStart = clip === 'start' || clip === 'both';
    const clippedEnd = clip === 'end' || clip === 'both';

    return (
        <li
            ref={ref}
            tabIndex={tabStop ? 0 : -1}
            data-block-id={key}
            data-status={block.status}
            data-live={live || undefined}
            data-clipped={clip ?? undefined}
            data-lit={lit || undefined}
            aria-current={selectable && selected ? 'true' : undefined}
            onFocus={() => onFocus(key)}
            onClick={onSelect ? () => onSelect(key) : undefined}
            style={{ ...PLACE_STYLE, '--block-start': from, '--block-end': to } as CSSProperties}
            className={cn(
                'absolute top-1.5 bottom-1.5 z-[1] min-w-1.5 overflow-hidden rounded-md border border-l-4 border-solid border-r-muted-foreground text-card-foreground',
                'hover:z-[2] focus-visible:z-[2]',
                BUTTON_FOCUS,
                statusAccentClass(block.status),
                tintOf(block.status),
                clippedStart && 'rounded-l-none border-l-0',
                clippedEnd && 'rounded-r-none',
                onSelect && 'cursor-pointer',
                selectable && selected && SELECTED,
                lit ? LIT_RING : BLOCK_SHADOW,
            )}
        >
            <div title={`${isolate(plainText(name))}. ${description.title}`} className="flex h-full min-w-0 items-center gap-1 px-1.5">
                {clippedStart ? (
                    <ChevronLeftIcon aria-hidden="true" data-part="started-earlier" className="-ml-1 size-3.5 shrink-0" />
                ) : null}
                <Icon
                    aria-hidden="true"
                    className={cn('size-3.5 shrink-0', block.status === 'running' && 'motion-safe:animate-spin')}
                />
                <span data-part="name" className="truncate text-xs font-medium">
                    <Isolated>{name}</Isolated>
                </span>
                <span className="sr-only">. {description.spoken}</span>
            </div>
            {live ? (
                <span aria-hidden="true" data-part="growing" className={cn('absolute inset-y-0 right-0 w-1', growingEdgeOf(block.status))} />
            ) : null}
        </li>
    );
});

/** A decision to draw under a waiting block: where its block starts, in seconds from the lanes' origin, and what its buttons read of the latch. */
type DecisionItem = {
    entry: Entry;
    /** Its block's start, for its place (see `DECISION_PLACE`). */
    from: number;
    /** Where its guard stands: the run, the lane and its place among the lane's decisions. */
    place: string;
    sending: RunAnswer | null;
    error: string | null;
};

/*
 | A decision starts where its block starts in the window, as far as fits:
 | read from the block's start and the body's window, as a block is placed,
 | so a tick does not draw it again.
 */
const DECISION_PLACE =
    'max(0px, min(calc((max(var(--block-start), var(--lanes-from)) - var(--lanes-from)) / var(--lanes-span) * 100%), calc(100% - 22rem)))';

/**
 * Under a block waiting on a person, what it asks, from where the block
 * starts as far as fits: with #26's Approve and Reject (`AnswerButtons`)
 * when the app passes `onAnswer`. Its text is for sighted people, its name
 * and question each isolated; the block says it in words. A pointer's
 * click on its buttons counts only once they have stood half a second
 * where they are (see `useSettledClick`): after it appeared, after it
 * moved in its lane's list (`place`), or after it moved under the pointer.
 * A key press counts at once, but not a repeated one. While an answer sent
 * waits (`sending`), both buttons say so and take no press. The host's
 * message on it shows under it.
 */
function Decision({ item, onAnswer }: { item: DecisionItem; onAnswer?: (entry: Entry, answer: RunAnswer) => void }) {
    const { entry, from, place, sending, error } = item;
    const name = nodeName(entry.block);
    const reason = dataText(entry.block.reason);
    const box = useRef<HTMLDivElement>(null);
    const settled = useSettledClick(place, box);

    return (
        <div>
            <div
                ref={box}
                data-part="decision"
                data-decision-for={entry.key}
                className="flex w-fit max-w-[22rem] flex-wrap items-center gap-2 rounded-md border border-solid border-warning-foreground/70 bg-warning/10 px-2 py-1.5 text-xs dark:border-warning"
                style={{ '--block-start': from, marginLeft: DECISION_PLACE } as CSSProperties}
            >
                <p aria-hidden="true" className="min-w-0 flex-1">
                    <span className="font-medium">
                        <Isolated>{name}</Isolated>
                    </span>{' '}
                    asks: {plainText(reason) ? <Isolated>{reason}</Isolated> : 'It does not say what it asks.'}
                </p>
                {onAnswer ? (
                    <span className="flex gap-1">
                        <AnswerButtons sending={sending} settled={settled} onAnswer={(given) => onAnswer(entry, given)} name={name} size="sm" />
                    </span>
                ) : null}
            </div>
            {error !== null ? <NotTaken title="The answer was not taken" text={error} /> : null}
        </div>
    );
}

/** A block as its lane's row draws it: its span, its place in seconds from the lanes' origin, and how it falls against the window. */
type BlockItem = { entry: Entry; span: RunSpan | null; from: number | null; to: number | null; clip: Clip };

type LaneRowProps = {
    lane: RunLane;
    laneIndex: number;
    nameId: string;
    /** Its blocks in the budget, in the lane's order: a new array only when one of them moves or changes. */
    items: readonly BlockItem[];
    decisions: readonly DecisionItem[];
    /** The lane's block that holds the Tab stop, is selected, and is lit, by key; null or empty for none. */
    tabStop: string | null;
    selected: string | null;
    lit: string;
    selectable: boolean;
    timeZone: string | undefined;
    hasNow: boolean;
    trackRef: (element: HTMLElement | null) => void;
    register: (id: string, element: HTMLElement | null) => (() => void) | undefined;
    onFocus: (id: string) => void;
    onSelect?: (id: string) => void;
    onAnswer?: (entry: Entry, answer: RunAnswer) => void;
};

/**
 * A lane: its name and caption, kept in view on the left as the lanes
 * scroll, its blocks on its track, and the decisions of its waiting
 * blocks. Memoised: a tick draws again only a lane whose blocks moved, as
 * a live block's does, not every lane.
 */
const LaneRow = memo(function RunLanesRow({
    lane,
    laneIndex,
    nameId,
    items,
    decisions,
    tabStop,
    selected,
    lit,
    selectable,
    timeZone,
    hasNow,
    trackRef,
    register,
    onFocus,
    onSelect,
    onAnswer,
}: LaneRowProps) {
    const name = nodeName(lane);
    const caption = plainText(lane.caption) ? dataText(lane.caption) : '';
    const litKeys = new Set(lit === '' ? [] : (JSON.parse(lit) as string[]));

    return (
        <div
            role="group"
            aria-label={plainText(name)}
            aria-describedby={caption ? `${nameId}-caption` : undefined}
            data-lane-id={lane.id}
            data-lane-index={laneIndex}
            className={cn(NAME_COLUMN, 'border-b', LINE)}
        >
            <div className="sticky left-0 z-[3] flex min-w-0 flex-col justify-center bg-background py-1.5 pr-3">
                <span data-part="lane-name" title={plainText(name)} className="truncate text-sm font-medium">
                    <Isolated>{name}</Isolated>
                </span>
                {caption ? (
                    <>
                        <span data-part="lane-caption" title={plainText(caption)} className="truncate text-xs text-muted-foreground">
                            <Isolated>{caption}</Isolated>
                        </span>
                        {/* The lane's description, without bidirectional controls. */}
                        <span id={`${nameId}-caption`} hidden>
                            {plainText(caption)}
                        </span>
                    </>
                ) : null}
            </div>
            <div className="min-w-0">
                <ol ref={trackRef} role="list" className="relative h-11">
                    {lane.blocks.length === 0 ? <li className="flex h-full items-center text-xs text-muted-foreground">Nothing yet.</li> : null}
                    {items.map(({ entry, span, from, to, clip }) => (
                        <Block
                            key={entry.key}
                            entry={entry}
                            span={span}
                            from={from}
                            to={to}
                            clip={clip}
                            tabStop={entry.key === tabStop}
                            selected={entry.key === selected}
                            selectable={selectable}
                            lit={litKeys.has(entry.key)}
                            timeZone={timeZone}
                            hasNow={hasNow}
                            register={register}
                            onFocus={onFocus}
                            onSelect={onSelect}
                        />
                    ))}
                </ol>
                {decisions.length > 0 ? (
                    <div className="flex flex-col gap-1 pb-2">
                        {decisions.map((item) => (
                            <Decision key={item.entry.key} item={item} onAnswer={onAnswer} />
                        ))}
                    </div>
                ) : null}
            </div>
        </div>
    );
});

/** The lanes and blocks a budget of `rows` draws: the latest blocks first, each with its lane, then lanes with none drawn, in order. */
function budgetOf(ranked: readonly Entry[], laneCount: number, rows: number): { blocks: Set<string>; lanes: Set<number> } {
    const blocks = new Set<string>();
    const lanes = new Set<number>();
    let used = 0;

    for (const entry of ranked) {
        const cost = lanes.has(entry.laneIndex) ? 1 : 2;

        if (used + cost > rows) {
            break;
        }

        used += cost;
        blocks.add(entry.key);
        lanes.add(entry.laneIndex);
    }

    for (let laneIndex = 0; laneIndex < laneCount && used < rows; laneIndex += 1) {
        if (!lanes.has(laneIndex)) {
            lanes.add(laneIndex);
            used += 1;
        }
    }

    return { blocks, lanes };
}

/** What "Show more" says it draws: the next 2,000, or as many as are left, of the blocks, the lanes, or both. */
function showMoreText(blocks: number, lanes: number): string {
    const next = Math.min(blocks + lanes, BLOCK_BUDGET);
    const what = blocks > 0 && lanes > 0 ? 'lanes and blocks' : lanes > 0 ? (next === 1 ? 'lane' : 'lanes') : next === 1 ? 'block' : 'blocks';

    return `Show ${next.toLocaleString('en-US')} more ${what}`;
}

/** How many blocks and lanes, in words: `3,000 blocks`, `8,000 lanes`, or `5 blocks and 2 lanes`. */
function countText(blocks: number, lanes: number): string {
    const count = (amount: number, one: string) => `${amount.toLocaleString('en-US')} ${amount === 1 ? one : `${one}s`}`;

    return [blocks > 0 ? count(blocks, 'block') : null, lanes > 0 ? count(lanes, 'lane') : null].filter(Boolean).join(' and ');
}

/**
 * A latch's target for an answer to a gate: its id, its attempt and visit,
 * and its turn (see `useTurns`), so the same gate takes one, and one that
 * moves on is another. It is JSON of text and numbers only, never of the
 * host's objects, as #26's tree builds its own.
 */
function targetOf(entry: Entry, turn: number): string {
    const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 1);

    return JSON.stringify([entry.key, 'answer', count(entry.block.attempt), count(entry.block.visit), turn]);
}

/** The id of the block a target is for (see `targetOf`). */
const targetKey = (target: string) => (JSON.parse(target) as [string])[0];

type Turns = { runId: string | null; of: ReadonlyMap<string, { status: unknown; turn: number }> };

/**
 * How many times each block an answer was sent to has moved on (its status
 * changed) since, by id, for the latch's targets, as #26's tree counts its
 * nodes': a gate that comes back to waiting with no new attempt or visit
 * takes an answer again. Only blocks answered are followed, and another
 * run starts with none.
 */
function useTurns(byId: ReadonlyMap<string, Entry>, runId: string | null): { turnOf: (key: string) => number; note: (entry: Entry) => number } {
    const [stored, setTurns] = useState<Turns>(() => ({ runId, of: new Map() }));
    let turns = stored;

    if (turns.runId !== runId) {
        turns = { runId, of: new Map() };
        setTurns(turns);
    } else {
        let of: Map<string, { status: unknown; turn: number }> | null = null;

        for (const [key, was] of turns.of) {
            const status = byId.get(key)?.block.status;

            if (status !== was.status) {
                of ??= new Map(turns.of);
                of.set(key, { status, turn: was.turn + 1 });
            }
        }

        if (of !== null) {
            turns = { runId, of };
            setTurns(turns);
        }
    }

    /* What a press reads: the latest turns, as a second press may come before the next draw. */
    const latest = useRef(turns);

    useLayoutEffect(() => {
        latest.current = turns;
    });

    const note = useCallback((entry: Entry) => {
        const was = latest.current.of.get(entry.key);

        if (was !== undefined) {
            return was.turn;
        }

        const next = { ...latest.current, of: new Map(latest.current.of).set(entry.key, { status: entry.block.status, turn: 0 }) };

        latest.current = next;
        setTurns(next);

        return 0;
    }, []);
    const of = turns.of;
    const turnOf = useCallback((key: string) => of.get(key)?.turn ?? 0, [of]);

    return { turnOf, note };
}

/** The host's message on the last answer sent, by the key of the block it went to. */
function failureOf(latch: Pick<ActionLatch<unknown>, 'failure'>): { key: string; text: string } | null {
    return latch.failure === null ? null : { key: targetKey(latch.failure.target), text: latch.failure.text };
}

/** What the lanes keep of the person's own doing, for one run: reset when another run comes (see `id`). */
type View = {
    runId: string | null;
    ownSelectedId: string | null;
    activeId: string | null;
    /** How many blocks are drawn, the latest first: `BLOCK_BUDGET`, and as many more each time more are asked for. */
    shown: number;
};

const freshView = (runId: string | null): View => ({ runId, ownSelectedId: null, activeId: null, shown: BLOCK_BUDGET });

/** Who handed what to whom, for a screen reader: the first three, each cut to 200 characters, and how many more. */
function tell(said: readonly string[]): string {
    const more = said.length - ANNOUNCED;

    return [...said.slice(0, ANNOUNCED), ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');
}

/**
 * A live timeline of work, one lane per worker or run: each lane's blocks
 * sit by their time, blocks still live grow into now, and a handoff is
 * drawn from the block that gave it, at its moment, to the block given it,
 * between lanes or along one. A block waiting on a person carries its
 * decision. The view shows the time the app asks for, or all of it, 366
 * days at most, and a wide view scrolls sideways in its own box, opening at
 * its latest time, with the lane names kept in view. With no now (see
 * `useNow`), a live block is drawn as a mark at its start, with no running
 * length and no now line, until the viewer's clock comes. At most 2,000
 * blocks are drawn, the latest first, and more on request.
 */
export function RunLanes({
    lanes: given,
    id,
    windowMs,
    now: clock,
    onSelect,
    selectedId,
    onAnswer,
    answerError,
    label = 'Lanes',
    timeZone,
    className,
}: RunLanesProps) {
    const idBase = useId();
    const { lanes, duplicates } = useMemo(() => cleanLanes(given), [given]);
    const extent = useMemo(() => lanesExtent(lanes), [lanes]);
    const now = useNow(extent.hasLive, clock);
    const hasNow = now !== null;
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolved = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /** The zone times are written in: the one given, else UTC until the page has hydrated, then the viewer's. */
    const zone = resolved ?? (hydrated ? undefined : 'UTC');
    /*
     | While the pointer is over the lanes, or focus is in them, the live
     | window holds still at the moment the person came, so nothing the
     | person aims at slides under them, and a decision's guard is not made
     | to wait again at every tick. Live blocks still grow, cut at the
     | window's edge, and their times still tick. Once the pointer and focus
     | have gone, the window slides on to now.
     */
    const [aim, setAim] = useState<{ pointer: boolean; focus: boolean; at: number | null }>({ pointer: false, focus: false, at: null });
    const latestNow = useRef(now);

    latestNow.current = now;

    const aimAt = useCallback((part: 'pointer' | 'focus', on: boolean) => {
        setAim((current) => {
            if (current[part] === on) {
                return current;
            }

            const next = { ...current, [part]: on };

            return { ...next, at: next.pointer || next.focus ? (current.at ?? latestNow.current) : null };
        });
    }, []);
    const timeWindow = windowOf(extent, aim.at !== null && now !== null ? aim.at : now, windowMs);
    const runId = id ?? null;
    const [stored, setView] = useState(() => freshView(runId));
    let view = stored;

    if (view.runId !== runId) {
        view = freshView(runId);
        setView(view);
    }

    /* Each block once per change of the lanes: its lane, its giver, its span without now, and its rank for the budget. */
    const model = useMemo(() => {
        const entries: Entry[][] = lanes.map((lane, laneIndex) =>
            lane.blocks.map((block) => ({ key: String(block.id), block, lane, laneIndex, span: spanOf(block, Number.NEGATIVE_INFINITY), giver: null })),
        );
        const byId = new Map<string, Entry>();

        entries.flat().forEach((entry) => byId.set(entry.key, entry));
        entries.flat().forEach((entry) => {
            const from = entry.block.handoff?.from;

            entry.giver = typeof from === 'string' || typeof from === 'number' ? (byId.get(String(from)) ?? null) : null;
        });

        /* The latest first: a block not started yet, then by start, the latest first. */
        const ranked = entries
            .flat()
            .sort((a, b) => (b.span?.start ?? Number.POSITIVE_INFINITY) - (a.span?.start ?? Number.POSITIVE_INFINITY) || 0);

        return { entries, byId, ranked };
    }, [lanes]);
    const { entries, byId, ranked } = model;
    /* The lanes and blocks drawn: 2,000 of them together, and as many more each time more are asked for. */
    const budget = useMemo(() => budgetOf(ranked, lanes.length, view.shown), [ranked, lanes.length, view.shown]);
    const shownKeys = budget.blocks;
    const hiddenBlocks = ranked.length - budget.blocks.size;
    const hiddenLanes = lanes.length - budget.lanes.size;

    /* Where blocks sit, in seconds from an origin kept while the lanes do not change, so a tick moves only the window. */
    const origin = useMemo(() => timeWindow?.start ?? 0, [lanes]); // eslint-disable-line react-hooks/exhaustive-deps
    const seconds = (ms: number) => (ms - origin) / 1_000;

    const placedLanes: Placed[][] = entries.map((row) =>
        row
            .filter((entry) => shownKeys.has(entry.key))
            .map((entry) => {
                const span = entry.span?.live && now !== null ? spanOf(entry.block, now) : entry.span;

                return { entry, span, place: span && timeWindow ? placeSpan(span, timeWindow) : null };
            }),
    );
    /** The blocks drawn in each lane, in time order. */
    const drawn = placedLanes.map((row) => row.filter((placed) => placed.place !== null).sort((a, b) => a.span!.start - b.span!.start));
    const drawnKeys = new Set(drawn.flat().map((placed) => placed.entry.key));
    const placedByKey = new Map(placedLanes.flat().map((placed) => [placed.entry.key, placed] as const));

    /*
     | The lanes' blocks as one tree, so the handoff light of ./run-tree
     | serves them as well. The tree keeps the first node of each id, so it
     | holds the blocks alone, under a root whose id no block has, and the
     | run's own id, so another run is drawn afresh. #26's light tells a
     | handoff apart by its giver and moment, not its words, so one whose
     | text grows is the same handoff, and takes the first data after lanes
     | drawn empty for history, not news.
     */
    const hasBlocks = byId.size > 0;
    const root = useMemo<RunNode>(
        () => ({
            id: `${LANES_ROOT_ID}${runId ?? ''}`,
            name: label,
            status: 'done',
            children: lanes.flatMap((lane) => lane.blocks),
        }),
        [lanes, label, runId],
    );

    /*
     | A development warning, once for each set of ids given twice: it names
     | the first 20 of each, its controls written as escapes, and counts the
     | rest, as #26's tree does. A production build does none of this work.
     */
    const warned = useRef('');

    useEffect(() => {
        if ((duplicates.lanes.length === 0 && duplicates.blocks.length === 0) || !isDevelopment()) {
            return;
        }

        const [laneIds, blockIds] = [[...new Set(duplicates.lanes)], [...new Set(duplicates.blocks)]];
        const key = JSON.stringify([laneIds, blockIds]);

        if (key === warned.current) {
            return;
        }

        warned.current = key;
        console.warn(
            [
                'RunLanes:',
                laneIds.length > 0 ? `${nameIds(laneIds)} ${laneIds.length === 1 ? 'is the id' : 'are ids'} of more than one lane.` : null,
                blockIds.length > 0 ? `${nameIds(blockIds)} ${blockIds.length === 1 ? 'is the id' : 'are ids'} of more than one block.` : null,
                'Each id keeps its first lane or block, in order; the later ones are left out.',
            ]
                .filter(Boolean)
                .join(' '),
        );
    }, [duplicates]);
    const arrivals = useHandoffArrivals(root, HANDOFF_LIGHT_MS);
    const lit = useMemo(() => new Set(arrivals), [arrivals]);

    /*
     | What a screen reader is told: the arrivals gathered for a second and
     | told together, each as it then is, or what "Show more" added.
     */
    const [told, setTold] = useState('');
    const gathered = useRef<{ runId: string | null; keys: string[]; timer?: ReturnType<typeof setTimeout> }>({ runId, keys: [] });
    const latest = useRef({ byId, runId });

    latest.current = { byId, runId };

    useEffect(() => {
        const gathering = gathered.current;

        if (gathering.runId !== runId) {
            clearTimeout(gathering.timer);
            gathered.current = { runId, keys: [] };
        }
    }, [runId]);

    useEffect(() => {
        if (arrivals.length === 0) {
            return;
        }

        const gathering = gathered.current;

        gathering.keys = [...gathering.keys.filter((key) => !arrivals.includes(key)), ...arrivals];

        if (gathering.timer !== undefined) {
            return;
        }

        gathering.timer = setTimeout(() => {
            const { byId: current } = latest.current;
            const said = gathering.keys
                .map((key) => current.get(key))
                .filter((entry): entry is Entry => entry !== undefined)
                .map(({ block, giver }) => {
                    const text = plainText(block.handoff?.text);

                    return cutText(
                        plainText(`Handoff ${giver ? `from ${nodeName(giver.block)} ` : ''}to ${nodeName(block)}${text ? `: ${text}` : ''}.`),
                        ANNOUNCED_LENGTH,
                    );
                });

            gathering.keys = [];
            gathering.timer = undefined;

            if (said.length > 0) {
                setTold(tell(said));
            }
        }, TELL_MS);
    }, [arrivals]);

    useEffect(() => () => clearTimeout(gathered.current.timer), []);

    const { register, focus } = useTreeItems();
    const latestSelect = useRef(onSelect);

    latestSelect.current = onSelect;

    const select = useCallback((key: string) => {
        const entry = latest.current.byId.get(key);

        if (entry && latestSelect.current) {
            setView((current) => ({ ...current, ownSelectedId: key }));
            latestSelect.current(entry.block, entry.lane);
        }
    }, []);
    const setActiveId = useCallback((key: string) => setView((current) => ({ ...current, activeId: key })), []);

    /*
     | What was answered, held here by target (see `targetOf`), not in the
     | decisions, so a decision drawn again still waits on what it sent,
     | until the host passes a new error, the gate moves on, or another run
     | comes.
     */
    const answerSaid = dataText(answerError) || null;
    const answers = useActionLatch<RunAnswer>(answerSaid, runId);
    const { turnOf, note } = useTurns(byId, runId);
    const latestAnswer = useRef(onAnswer);

    latestAnswer.current = onAnswer;

    const sendAnswer = answers.send;
    const answer = useCallback(
        (entry: Entry, given: RunAnswer) => {
            if (sendAnswer(targetOf(entry, note(entry)), given, () => latestAnswer.current?.(entry.block, given, entry.lane))) {
                setView((current) => ({ ...current, activeId: entry.key }));
                focus(entry.key);
            }
        },
        [sendAnswer, note, focus],
    );
    const answerFailure = failureOf(answers);
    const selectable = onSelect !== undefined || selectedId !== undefined;
    const selected = selectedId !== undefined ? selectedId : view.ownSelectedId;
    const firstDrawn = drawn.flat()[0]?.entry.key ?? null;
    const tabStop =
        view.activeId !== null && drawnKeys.has(view.activeId)
            ? view.activeId
            : selected !== null && drawnKeys.has(selected)
              ? selected
              : firstDrawn;
    const moveTo = (key: string | undefined) => {
        if (key !== undefined) {
            setActiveId(key);
            focus(key);
        }
    };

    /* "Show more": draw the next blocks back in time and the lanes after, say so, and take focus to the first block of them drawn. */
    const focusAfterMore = useRef<string[] | null>(null);
    const showMore = () => {
        const next = budgetOf(ranked, lanes.length, view.shown + BLOCK_BUDGET);
        const more = [...next.blocks].filter((key) => !budget.blocks.has(key));
        const moreLanes = next.lanes.size - budget.lanes.size;

        focusAfterMore.current = more;
        setView((current) => ({ ...current, shown: current.shown + BLOCK_BUDGET }));
        setTold(
            moreLanes === 0
                ? `${more.length.toLocaleString('en-US')} earlier ${more.length === 1 ? 'block' : 'blocks'} shown.`
                : `${countText(more.length, moreLanes)} more shown.`,
        );
    };

    useLayoutEffect(() => {
        const more = focusAfterMore.current;

        if (more === null) {
            return;
        }

        focusAfterMore.current = null;

        const added = new Set(more);
        const first = drawn.flat().length > 0 ? entries.flat().find((entry) => added.has(entry.key) && drawnKeys.has(entry.key)) : undefined;

        if (first) {
            moveTo(first.key);
        }
    });

    /* Each lane's track, measured, so a handoff's line meets its blocks. */
    const frame = useRef<HTMLDivElement>(null);
    const scroller = useRef<HTMLDivElement>(null);

    /*
     | The decisions' guards measure from the viewport, after each commit
     | here while the pointer is over the lanes, and take each place afresh
     | on a scroll and as the pointer comes in (see #26's
     | `useSettleLayout`). So a decision that moves up into an answered
     | gate's place, or one drawn under a resting pointer, waits again, and
     | a scroll does not.
     */
    const settle = useSettleLayout(frame);
    const body = useRef<HTMLDivElement>(null);
    const overlay = useRef<HTMLDivElement>(null);
    const tracks = useRef(new Map<string, HTMLElement>());
    const [geometry, setGeometry] = useState<Geometry>({ width: 0, tracks: new Map() });
    /* One ref per lane, kept across renders, so a live view's tick does not let go of and take back every track. */
    const trackRefs = useRef(new Map<string, (element: HTMLElement | null) => void>());
    const trackRef = (laneId: string) => {
        let ref = trackRefs.current.get(laneId);

        if (!ref) {
            ref = (element: HTMLElement | null) => {
                if (element) {
                    tracks.current.set(laneId, element);
                } else {
                    tracks.current.delete(laneId);
                }
            };
            trackRefs.current.set(laneId, ref);
        }

        return ref;
    };

    useLayoutEffect(() => {
        const measure = () => {
            const next: Geometry = {
                width: overlay.current?.clientWidth ?? 0,
                tracks: new Map(
                    [...tracks.current].map(([laneId, element]) => [laneId, { top: element.offsetTop, height: element.offsetHeight }]),
                ),
            };

            setGeometry((current) => (sameGeometry(current, next) ? current : next));
        };

        measure();

        if (!body.current) {
            return;
        }

        const observer = new ResizeObserver(measure);

        observer.observe(body.current);

        return () => observer.disconnect();
    }, [lanes]);

    /* A view opens at its latest time: on a phone, where now is, rather than its first minutes. */
    const scrolledFor = useRef<string | null | undefined>(undefined);

    useLayoutEffect(() => {
        const box = scroller.current;

        if (!hasBlocks || box === null || scrolledFor.current === runId) {
            return;
        }

        scrolledFor.current = runId;
        box.scrollLeft = box.scrollWidth - box.clientWidth;
    }, [hasBlocks, runId]);

    const axis = timeWindow ? axisTicks(timeWindow, zone, tickCount(geometry.width)) : null;

    const handoffs = timeWindow
        ? placedLanes.flat().flatMap((receiver) => {
              const giver = receiver.entry.giver === null ? undefined : placedByKey.get(receiver.entry.giver.key);

              if (!giver || !receiver.place || !giver.span || !receiver.span) {
                  return [];
              }

              const startMs = handoffStart(giver.span, toMs(receiver.entry.block.handoff?.at), receiver.span.start);

              if (startMs > timeWindow.end) {
                  return [];
              }

              const from = geometry.tracks.get(giver.entry.lane.id) ?? { top: 0, height: 0 };
              const to = geometry.tracks.get(receiver.entry.lane.id) ?? { top: 0, height: 0 };
              const length = timeWindow.end - timeWindow.start;
              const x = (ms: number) => Math.min(Math.max((ms - timeWindow.start) / length, 0), 1) * geometry.width;

              return [
                  {
                      from: giver.entry.key,
                      to: receiver.entry.key,
                      lit: lit.has(receiver.entry.key),
                      d: handoffPath(
                          { x: x(startMs), ...from },
                          { x: x(Math.max(receiver.span.start, timeWindow.start)), ...to },
                          giver.entry.lane.id === receiver.entry.lane.id,
                      ),
                  },
              ];
          })
        : [];

    /** The keys of the lanes, on a block only: a key pressed on a decision's button is the button's. */
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        const current = target.dataset.blockId ? placedByKey.get(target.dataset.blockId) : undefined;

        if (!current || current.place === null) {
            return;
        }

        const row = drawn[current.entry.laneIndex];
        const index = row.findIndex((placed) => placed.entry.key === current.entry.key);
        const across = (direction: 1 | -1) => {
            for (let laneIndex = current.entry.laneIndex + direction; laneIndex >= 0 && laneIndex < drawn.length; laneIndex += direction) {
                const candidates = drawn[laneIndex].map((placed) => ({
                    id: placed.entry.key,
                    start: placed.span!.start,
                    end: placed.span!.end ?? placed.span!.start,
                }));

                if (candidates.length > 0) {
                    return nearestBlock(candidates, {
                        start: current.span!.start,
                        end: current.span!.end ?? current.span!.start,
                    });
                }
            }

            return undefined;
        };

        switch (event.key) {
            case 'ArrowRight':
                moveTo(row[index + 1]?.entry.key);
                break;
            case 'ArrowLeft':
                moveTo(row[index - 1]?.entry.key);
                break;
            case 'Home':
                moveTo(row[0].entry.key);
                break;
            case 'End':
                moveTo(row[row.length - 1].entry.key);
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
                select(current.entry.key);
                break;
            case ' ':
                // Space on a focused block never scrolls the page, whether or not it selects.
                if (onSelect) {
                    select(current.entry.key);
                }
                break;
            default:
                return;
        }

        event.preventDefault();
    };

    const markerId = `${idBase}-arrow`;

    /*
     | Each drawn lane's row, kept from the last draw while none of its
     | blocks moved or changed and none of its decisions' buttons did, so a
     | tick draws again only a lane with a live block (see `LaneRow`).
     */
    const rowCache = useRef(new Map<string, { model: unknown; sig: string; items: BlockItem[]; decisions: DecisionItem[] }>());
    const rows = lanes.flatMap((lane, laneIndex) => {
        if (!budget.lanes.has(laneIndex)) {
            return [];
        }

        const items: BlockItem[] = placedLanes[laneIndex].map(({ entry, span, place }) => ({
            entry,
            span,
            from: place && span ? seconds(span.start) : null,
            to: place && span ? seconds(span.end ?? span.start) : null,
            clip: clipOf(span, place, timeWindow),
        }));
        const decisions: DecisionItem[] = placedLanes[laneIndex]
            .filter(
                (placed) =>
                    placed.entry.block.status === 'needs-person' &&
                    placed.place !== null &&
                    (plainText(placed.entry.block.reason) !== '' || onAnswer !== undefined),
            )
            .map((placed, index) => ({
                entry: placed.entry,
                from: seconds(placed.span!.start),
                place: `${runId ?? ''}|${laneIndex}|${index}`,
                sending: answers.pending(targetOf(placed.entry, turnOf(placed.entry.key))),
                error: answerFailure?.key === placed.entry.key ? answerFailure.text : null,
            }));
        const sig = JSON.stringify([
            items.map((item) => [item.entry.key, item.from, item.to, item.clip, item.span?.end ?? null]),
            decisions.map((item) => [item.entry.key, item.from, item.place, item.sending, item.error]),
        ]);
        const kept = rowCache.current.get(lane.id);
        const row = kept !== undefined && kept.model === model && kept.sig === sig ? kept : { model, sig, items, decisions };

        rowCache.current.set(lane.id, row);

        const keys = new Set(items.map((item) => item.entry.key));
        const litHere = items.filter((item) => lit.has(item.entry.key)).map((item) => item.entry.key);

        return [
            {
                lane,
                laneIndex,
                items: row.items,
                decisions: row.decisions,
                tabStop: tabStop !== null && keys.has(tabStop) ? tabStop : null,
                selected: selected !== null && keys.has(selected) ? selected : null,
                lit: litHere.length > 0 ? JSON.stringify(litHere) : '',
            },
        ];
    });
    const shownLanes = new Set(rows.map((row) => row.lane.id));

    for (const laneId of rowCache.current.keys()) {
        if (!shownLanes.has(laneId)) {
            rowCache.current.delete(laneId);
        }
    }

    const onFocusIn = () => aimAt('focus', true);
    const onFocusOut = (event: FocusEvent<HTMLDivElement>) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
            aimAt('focus', false);
        }
    };
    const bodyStyle = timeWindow
        ? ({
              '--lanes-from': seconds(timeWindow.start),
              '--lanes-span': (timeWindow.end - timeWindow.start) / 1_000,
          } as CSSProperties)
        : undefined;
    const windowLength = timeWindow ? timeWindow.end - timeWindow.start : 1;

    /* A message on nothing sent in this run, or on a gate whose decision is not drawn, has no decision to stand under. */
    const decidedKeys = new Set(
        drawn
            .flat()
            .filter((placed) => placed.entry.block.status === 'needs-person' && (plainText(placed.entry.block.reason) !== '' || onAnswer !== undefined))
            .map((placed) => placed.entry.key),
    );
    const answerUnplaced = answerSaid && (answerFailure === null || !decidedKeys.has(answerFailure.key)) ? answerSaid : null;

    return (
        <SettleLayoutContext.Provider value={settle.layout}>
        <div
            ref={frame}
            data-slot="run-lanes"
            className={cn('@container flex min-w-0 flex-col gap-3', className)}
            onPointerEnter={(event) => {
                settle.onPointerEnter(event);
                aimAt('pointer', true);
            }}
            onPointerLeave={() => {
                settle.onPointerLeave();
                aimAt('pointer', false);
            }}
            onFocus={onFocusIn}
            onBlur={onFocusOut}
        >
            <Summary lanes={lanes} />
            {answerUnplaced ? <NotTaken title="The answer was not taken" text={answerUnplaced} /> : null}
            <div ref={scroller} data-slot="run-lanes-scroller" className="overflow-x-auto pb-2">
                <div className="min-w-[40rem] pr-6">
                    {timeWindow && axis ? <AxisRow timeWindow={timeWindow} axis={axis} timeZone={zone} /> : null}
                    <div
                        ref={body}
                        role="group"
                        aria-label={label}
                        data-slot="run-lanes-body"
                        onKeyDown={onKeyDown}
                        style={bodyStyle}
                        className="relative isolate"
                    >
                        {timeWindow && axis ? (
                            <div aria-hidden="true" data-part="grid" className={cn('pointer-events-none absolute inset-y-0 right-0 -z-10', TRACKS_LEFT)}>
                                {axis.ticks.map((tick) => (
                                    <span
                                        key={tick}
                                        data-part="grid-line"
                                        className={cn('absolute inset-y-0 border-l border-dashed', LINE)}
                                        style={{ left: `${((tick - timeWindow.start) / windowLength) * 100}%` }}
                                    />
                                ))}
                            </div>
                        ) : null}
                        {lanes.length === 0 ? <p className="py-3 text-sm text-muted-foreground">No lanes yet.</p> : null}
                        {rows.map((row) => (
                            <LaneRow
                                key={row.lane.id}
                                lane={row.lane}
                                laneIndex={row.laneIndex}
                                nameId={`${idBase}-lane-${row.laneIndex}`}
                                items={row.items}
                                decisions={row.decisions}
                                tabStop={row.tabStop}
                                selected={row.selected}
                                lit={row.lit}
                                selectable={selectable}
                                timeZone={zone}
                                hasNow={hasNow}
                                trackRef={trackRef(row.lane.id)}
                                register={register}
                                onFocus={setActiveId}
                                onSelect={onSelect ? select : undefined}
                                onAnswer={onAnswer ? answer : undefined}
                            />
                        ))}
                        {timeWindow ? (
                            <div ref={overlay} aria-hidden="true" className={cn('pointer-events-none absolute inset-y-0 right-0', TRACKS_LEFT)}>
                                {timeWindow.live ? (
                                    <span data-part="now" className="absolute inset-y-0 right-0 border-r-2 border-solid border-info-line" />
                                ) : null}
                                <svg data-slot="run-lanes-handoffs" aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
                                    <defs>
                                        <marker
                                            id={markerId}
                                            viewBox="0 0 6 6"
                                            refX="5"
                                            refY="3"
                                            markerWidth="6"
                                            markerHeight="6"
                                            orient="auto-start-reverse"
                                        >
                                            <path d="M0,0 L6,3 L0,6 z" className="fill-muted-foreground" />
                                        </marker>
                                        <marker
                                            id={`${markerId}-lit`}
                                            viewBox="0 0 6 6"
                                            refX="5"
                                            refY="3"
                                            markerWidth="6"
                                            markerHeight="6"
                                            orient="auto-start-reverse"
                                        >
                                            <path d="M0,0 L6,3 L0,6 z" className="fill-info-line" />
                                        </marker>
                                    </defs>
                                    {handoffs.map((handoff) => (
                                        <path
                                            key={JSON.stringify([handoff.from, handoff.to])}
                                            data-part="handoff"
                                            data-from={handoff.from}
                                            data-to={handoff.to}
                                            data-lit={handoff.lit || undefined}
                                            d={handoff.d}
                                            fill="none"
                                            markerEnd={`url(#${handoff.lit ? `${markerId}-lit` : markerId})`}
                                            className={cn(
                                                handoff.lit
                                                    ? 'stroke-info-line stroke-2 motion-safe:animate-lit-pulse'
                                                    : 'stroke-muted-foreground stroke-[1.5]',
                                            )}
                                        />
                                    ))}
                                </svg>
                            </div>
                        ) : null}
                    </div>
                </div>
            </div>
            {hiddenBlocks + hiddenLanes > 0 ? (
                <div data-part="more" className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Button size="sm" variant="outline" className={cn('border-solid', BUTTON_FOCUS)} onClick={showMore}>
                        {showMoreText(hiddenBlocks, hiddenLanes)}
                    </Button>
                    <span>
                        {countText(hiddenBlocks, hiddenLanes)} {hiddenBlocks + hiddenLanes === 1 ? 'is' : 'are'} not drawn.
                    </span>
                </div>
            ) : null}
            <p data-slot="run-lanes-announcer" aria-live="polite" className="sr-only">
                {told}
            </p>
        </div>
        </SettleLayoutContext.Provider>
    );
}
