import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { formatClockRange, formatClockTime, formatDuration, resolveTimeZone } from '../../lib/runs/format';
import { HANDOFF_LIGHT_MS, useHandoffArrivals } from '../../lib/runs/handoffs';
import { Isolated } from '../../lib/runs/isolated';
import { axisTicks, formatAxisTime, handoffPath, lanesLive, lanesWindow, nearestBlock, placeSpan } from '../../lib/runs/lanes';
import type { LanesWindow, SpanPlace } from '../../lib/runs/lanes';
import { statusAccentClass, statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { cutText, plainText } from '../../lib/runs/text';
import { spanMs, spanOf } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import type { RunAnswer, RunLane, RunMoment, RunNode, RunPart, RunStatus } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { useTreeItems } from './use-tree-items';

export type RunLanesProps = {
    /** The lanes, top to bottom: a worker or a run each, with its blocks over time. */
    lanes: readonly RunLane[];
    /**
     * How much time shows, in milliseconds, ending at now while anything is
     * live and at the last end otherwise (a host may show the last half hour).
     * Without it, all of the lanes' time shows. A block that ran past the
     * window's start is cut at it; one wholly outside is not drawn, but its
     * lane still lists it for a screen reader.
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
     * decision only when this is given.
     */
    onAnswer?: (block: RunPart, answer: RunAnswer, lane: RunLane) => void;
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

/** A block with where it falls: its span as of now, and its place in the window, or null when not drawn. */
type Placed = {
    block: RunPart;
    lane: RunLane;
    laneIndex: number;
    span: RunSpan | null;
    place: SpanPlace | null;
};

/**
 * The id of the tree the lanes are read as for their handoffs' light: one
 * no block's id is, as the tree keeps only the first node of each id.
 */
const LANES_ROOT_ID = '\u0000lanes';

/** The width of the lanes' name column; the tracks start after it. */
const NAME_COLUMN = 'grid grid-cols-[11rem_minmax(0,1fr)]';

/** A live view leaves out an axis tick this near its right edge, where the Now label sits. */
const NOW_LABEL_ROOM = 6;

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

const GROWING_EDGES: ReadonlyMap<string, string> = new Map([
    ['not-started', 'bg-border'],
    ['running', 'bg-info'],
    ['needs-person', 'bg-warning'],
    ['waiting', 'bg-muted-foreground'],
    ['done', 'bg-success'],
    ['failed', 'bg-destructive'],
    ['stopped', 'bg-muted-foreground'],
]);

/** A block's tint: plain card for a status the library does not know, as its badge is plain. */
const tintOf = (status: RunStatus) => TINTS.get(status) ?? 'bg-card';
const growingEdgeOf = (status: RunStatus) => GROWING_EDGES.get(status) ?? 'bg-border';

/**
 * A focused block's outline: the foreground's colour, 3:1 or more in both
 * themes, as the run tree draws its own, and an outline, not a ring, so it
 * stands apart from a selected block's ring. Tailwind's `outline-none`
 * sets no style, so the focused one sets its own.
 */
const FOCUS_OUTLINE =
    'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground';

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

/** Where a block falls against the window, when it is cut or not drawn. */
function windowText(placed: Placed, timeWindow: LanesWindow | null): string | null {
    const { span, place } = placed;

    if (span === null || timeWindow === null) {
        return null;
    }

    if (place === null) {
        return (span.end ?? span.start) < timeWindow.start ? 'Before the time shown.' : 'After the time shown.';
    }

    return (
        [place.clippedStart ? 'Began before the time shown.' : null, place.clippedEnd ? 'Runs past the time shown.' : null]
            .filter(Boolean)
            .join(' ') || null
    );
}

/**
 * What a block says beyond its name, in sentences: its status, its time, how
 * it falls against the window, its visit and attempt, its activity, who
 * handed it work and from which lane, and what it asks or why it failed.
 * Without bidirectional controls, as it is a title and what a screen
 * reader hears.
 */
function describeBlock(
    placed: Placed,
    timeWindow: LanesWindow | null,
    givers: ReadonlyMap<string, Placed>,
    timeZone: string | undefined,
    hasNow: boolean,
): string {
    const { block, lane, span } = placed;
    const visit = [
        (block.visit ?? 1) > 1 ? `visit ${block.visit}` : null,
        (block.attempt ?? 1) > 1 ? `attempt ${block.attempt}` : null,
    ].filter((part): part is string => part !== null);
    const giver = block.handoff?.from ? givers.get(block.handoff.from) : undefined;
    const handoffText = block.handoff?.text ? `: ${block.handoff.text}` : '';
    const handoff = block.handoff
        ? giver
            ? `Handed work by ${giver.block.name}${giver.lane.id === lane.id ? '' : `, in ${giver.lane.name}`}${handoffText}`
            : block.handoff.text
              ? `Handed work${handoffText}`
              : null
        : null;

    const sentences = [
        `${statusLabel(block.status)}.`,
        span ? timeText(span, timeZone, hasNow) : null,
        windowText(placed, timeWindow),
        visit.length > 0 ? sentence(visit.join(', ').replace(/^./, (first) => first.toUpperCase())) : null,
        block.activity ? sentence(block.activity) : null,
        handoff ? sentence(handoff) : null,
        block.reason && block.status === 'needs-person' ? sentence(`Asks: ${block.reason}`) : null,
        block.reason && block.status === 'failed' ? sentence(`Why: ${block.reason}`) : null,
    ];

    return plainText(sentences.filter((part): part is string => part !== null).join(' '));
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
 * change in a count is announced, and nothing else is.
 */
function Summary({ lanes }: { lanes: readonly RunLane[] }) {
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
}

/** The time axis over the tracks, for sighted people: each block says its own times in words. */
function Axis({ timeWindow, timeZone }: { timeWindow: LanesWindow; timeZone?: string }) {
    const { step, ticks } = axisTicks(timeWindow);
    const length = timeWindow.end - timeWindow.start;
    const shown = ticks
        .map((tick) => ({ tick, left: ((tick - timeWindow.start) / length) * 100 }))
        .filter(({ left }) => !timeWindow.live || left <= 100 - NOW_LABEL_ROOM);

    return (
        <div data-slot="run-lanes-axis" aria-hidden="true" className={NAME_COLUMN}>
            <div />
            <div className="relative h-6 border-b">
                {shown.map(({ tick, left }) => (
                    <span
                        key={tick}
                        data-part="tick"
                        className="absolute bottom-1 -translate-x-1/2 text-[11px] whitespace-nowrap tabular-nums text-muted-foreground"
                        style={{ left: `${left}%` }}
                    >
                        {formatAxisTime(tick, step, timeZone)}
                    </span>
                ))}
                {timeWindow.live ? (
                    <span
                        data-part="now-label"
                        className="absolute right-0 bottom-1 translate-x-1/2 rounded-sm bg-info px-1 text-[11px] font-medium text-info-foreground"
                    >
                        Now
                    </span>
                ) : null}
            </div>
        </div>
    );
}

type BlockProps = {
    placed: Placed;
    description: string;
    tabStop: boolean;
    selected: boolean;
    selectable: boolean;
    lit: boolean;
    register: (id: string, element: HTMLElement | null) => (() => void) | undefined;
    onFocus: (id: string) => void;
    onClick?: (event: MouseEvent<HTMLLIElement>) => void;
};

/**
 * A block on its lane's track, from its start to its end, or to now while
 * live, with its status's icon and colour and its name, isolated. A live
 * block's right edge pulses where motion is welcome. A block just handed
 * work shows an inset ring, so a selected one keeps its ring outside it. A
 * block not drawn (outside the window, or with no start) is in its lane's
 * list for screen readers alone.
 */
function Block({ placed, description, tabStop, selected, selectable, lit, register, onFocus, onClick }: BlockProps) {
    const { block, place, span } = placed;
    const ref = useCallback((element: HTMLElement | null) => register(block.id, element), [register, block.id]);
    const Icon = statusIcon(block.status);
    const live = span?.live === true;
    const clipped = place
        ? place.clippedStart && place.clippedEnd
            ? 'both'
            : place.clippedStart
              ? 'start'
              : place.clippedEnd
                ? 'end'
                : undefined
        : undefined;

    if (place === null) {
        return (
            <li data-block-id={block.id} data-status={block.status} data-outside="true" className="sr-only">
                {plainText(block.name)}. {description}
            </li>
        );
    }

    return (
        <li
            ref={ref}
            tabIndex={tabStop ? 0 : -1}
            data-block-id={block.id}
            data-status={block.status}
            data-live={live || undefined}
            data-clipped={clipped}
            data-lit={lit || undefined}
            aria-current={selectable && selected ? 'true' : undefined}
            onFocus={() => onFocus(block.id)}
            onClick={onClick}
            style={{ left: `${place.left}%`, width: `${place.width}%` }}
            className={cn(
                'absolute top-1.5 bottom-1.5 z-[1] min-w-1.5 overflow-hidden rounded-md border border-l-4 text-card-foreground shadow-xs',
                'motion-safe:transition-[left,width] motion-safe:duration-1000 motion-safe:ease-linear',
                'hover:z-[2] focus-visible:z-[2]',
                FOCUS_OUTLINE,
                statusAccentClass(block.status),
                tintOf(block.status),
                place.clippedStart && 'rounded-l-none border-l-0',
                place.clippedEnd && 'rounded-r-none',
                onClick && 'cursor-pointer',
                selectable && selected && 'ring-2 ring-primary',
                lit && 'inset-ring-2 inset-ring-info-line',
            )}
        >
            <div title={`${plainText(block.name)}. ${description}`} className="flex h-full min-w-0 items-center gap-1 px-1.5">
                <Icon
                    aria-hidden="true"
                    className={cn('size-3.5 shrink-0', block.status === 'running' && 'motion-safe:animate-spin')}
                />
                <span data-part="name" className="truncate text-xs font-medium">
                    <Isolated>{block.name}</Isolated>
                </span>
                <span className="sr-only">. {description}</span>
            </div>
            {live ? (
                <span
                    aria-hidden="true"
                    data-part="growing"
                    className={cn('absolute inset-y-0 right-0 w-1 motion-safe:animate-pulse', growingEdgeOf(block.status))}
                />
            ) : null}
        </li>
    );
}

/**
 * Under a block waiting on a person, what it asks, from where the block
 * starts as far as fits: with Approve and Reject when the app passes
 * `onAnswer`. Its text is for sighted people, its name and question each
 * isolated; the block says it in words.
 */
function Decision({
    placed,
    onAnswer,
    onAnswered,
}: {
    placed: Placed;
    onAnswer?: RunLanesProps['onAnswer'];
    onAnswered: (id: string) => void;
}) {
    const { block, lane, place } = placed;
    const answer = (choice: RunAnswer) => {
        onAnswer!(block, choice, lane);
        onAnswered(block.id);
    };

    return (
        <div
            data-part="decision"
            data-decision-for={block.id}
            className="flex w-fit max-w-[22rem] flex-wrap items-center gap-2 rounded-md border border-warning bg-warning/10 px-2 py-1.5 text-xs"
            style={{ marginLeft: `max(0px, min(${place!.left}%, calc(100% - 22rem)))` }}
        >
            <p aria-hidden="true" className="min-w-0 flex-1">
                <span className="font-medium">
                    <Isolated>{block.name}</Isolated>
                </span>{' '}
                asks: {block.reason ? <Isolated>{block.reason}</Isolated> : 'It does not say what it asks.'}
            </p>
            {onAnswer ? (
                <span className="flex gap-1">
                    <Button size="sm" className="h-7 px-2 text-xs" aria-label={`Approve ${plainText(block.name)}`} onClick={() => answer('approve')}>
                        Approve
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        aria-label={`Reject ${plainText(block.name)}`}
                        onClick={() => answer('reject')}
                    >
                        Reject
                    </Button>
                </span>
            ) : null}
        </div>
    );
}

/**
 * A live timeline of work, one lane per worker or run: each lane's blocks
 * sit by their time, blocks still live grow into now, and a handoff is
 * drawn from the block that gave it to the block given it, between lanes
 * or along one. A block waiting on a person carries its decision. The view
 * shows the time the app asks for, or all of it, and a wide view scrolls
 * sideways in its own box. With no now (see `useNow`), a live block is
 * drawn as a mark at its start, with no running length and no now line,
 * until the viewer's clock comes.
 */
export function RunLanes({
    lanes,
    windowMs,
    now: clock,
    onSelect,
    selectedId,
    onAnswer,
    label = 'Lanes',
    timeZone,
    className,
}: RunLanesProps) {
    const idBase = useId();
    const now = useNow(lanesLive(lanes), clock);
    const hasNow = now !== null;
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolved = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /** The zone times are written in: the one given, else UTC until the page has hydrated, then the viewer's. */
    const zone = resolved ?? (hydrated ? undefined : 'UTC');
    const timeWindow = lanesWindow(lanes, now, windowMs);
    const placedLanes: Placed[][] = lanes.map((lane, laneIndex) =>
        lane.blocks.map((block) => {
            const span = spanOf(block, now ?? Number.NEGATIVE_INFINITY);

            return { block, lane, laneIndex, span, place: span && timeWindow ? placeSpan(span, timeWindow) : null };
        }),
    );
    /** Each block by id: the first of any blocks that share one, as the run model keeps it. */
    const byId = new Map<string, Placed>();

    placedLanes.flat().forEach((placed) => {
        if (!byId.has(placed.block.id)) {
            byId.set(placed.block.id, placed);
        }
    });
    /** The blocks drawn in each lane, in time order. */
    const drawn = placedLanes.map((placedBlocks) =>
        placedBlocks.filter((placed) => placed.place !== null).sort((a, b) => a.span!.start - b.span!.start),
    );
    const drawnIds = drawn.flat().map((placed) => placed.block.id);

    /*
     | The lanes' blocks as one tree, so the handoff light of ./run-tree
     | serves them as well. The tree keeps the first node of each id, so it
     | holds the blocks alone, under a root whose id no block has.
     */
    const root = useMemo<RunNode>(
        () => ({
            id: LANES_ROOT_ID,
            name: label,
            status: 'done',
            children: lanes.flatMap((lane) => lane.blocks.map((block) => ({ ...block }))),
        }),
        [lanes, label],
    );
    const arrivals = useHandoffArrivals(root, HANDOFF_LIGHT_MS);
    /*
     | Who handed what to whom, for a screen reader: the first three that
     | arrived, each cut to 200 characters and without bidirectional
     | controls, and how many more.
     */
    const arrived = arrivals
        .map((id) => byId.get(id))
        .filter((placed): placed is Placed => placed !== undefined)
        .map(({ block }) => {
            const giver = block.handoff?.from ? byId.get(block.handoff.from)?.block.name : undefined;
            const text = block.handoff?.text ? `: ${block.handoff.text}` : '';

            return cutText(plainText(`Handoff ${giver ? `from ${giver} ` : ''}to ${block.name}${text}.`), ANNOUNCED_LENGTH);
        });
    const more = arrived.length - ANNOUNCED;
    const announcement = [...arrived.slice(0, ANNOUNCED), ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');

    const [ownSelectedId, setOwnSelectedId] = useState<string | null>(null);
    const [activeId, setActiveId] = useState<string | null>(null);
    const { register, focus } = useTreeItems();
    const select = onSelect
        ? (placed: Placed) => {
              setOwnSelectedId(placed.block.id);
              onSelect(placed.block, placed.lane);
          }
        : undefined;
    const selectable = select !== undefined || selectedId !== undefined;
    const selected = selectedId !== undefined ? selectedId : ownSelectedId;
    const tabStop =
        activeId !== null && drawnIds.includes(activeId)
            ? activeId
            : selected !== null && drawnIds.includes(selected)
              ? selected
              : (drawnIds[0] ?? null);
    const moveTo = (id: string | undefined) => {
        if (id !== undefined) {
            setActiveId(id);
            focus(id);
        }
    };

    /* Each lane's track, measured, so a handoff's line meets its blocks. */
    const body = useRef<HTMLDivElement>(null);
    const overlay = useRef<HTMLDivElement>(null);
    const tracks = useRef(new Map<string, HTMLElement>());
    const [geometry, setGeometry] = useState<Geometry>({ width: 0, tracks: new Map() });
    /* One ref per lane, kept across renders, so a live view's tick does not let go of and take back every track. */
    const trackRefs = useRef(new Map<string, (element: HTMLElement | null) => void>());
    const trackRef = (id: string) => {
        let ref = trackRefs.current.get(id);

        if (!ref) {
            ref = (element: HTMLElement | null) => {
                if (element) {
                    tracks.current.set(id, element);
                } else {
                    tracks.current.delete(id);
                }
            };
            trackRefs.current.set(id, ref);
        }

        return ref;
    };

    useLayoutEffect(() => {
        const measure = () => {
            const next: Geometry = {
                width: overlay.current?.clientWidth ?? 0,
                tracks: new Map(
                    [...tracks.current].map(([id, element]) => [id, { top: element.offsetTop, height: element.offsetHeight }]),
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

    const handoffs = placedLanes.flat().flatMap((receiver) => {
        const giver = receiver.block.handoff?.from ? byId.get(receiver.block.handoff.from) : undefined;

        if (!giver || !receiver.place || !giver.span) {
            return [];
        }

        const giverEnd = giver.place
            ? giver.place.left + giver.place.width
            : (giver.span.end ?? giver.span.start) < timeWindow!.start
              ? 0
              : null;

        if (giverEnd === null) {
            return [];
        }

        const from = geometry.tracks.get(giver.lane.id) ?? { top: 0, height: 0 };
        const to = geometry.tracks.get(receiver.lane.id) ?? { top: 0, height: 0 };
        const x = (percent: number) => (percent / 100) * geometry.width;

        return [
            {
                from: giver.block.id,
                to: receiver.block.id,
                lit: arrivals.includes(receiver.block.id),
                d: handoffPath(
                    { x: x(giverEnd), ...from },
                    { x: x(receiver.place.left), ...to },
                    giver.lane.id === receiver.lane.id,
                ),
            },
        ];
    });

    /** The keys of the lanes, on a block only: a key pressed on a decision's button is the button's. */
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        const current = target.dataset.blockId ? byId.get(target.dataset.blockId) : undefined;

        if (!current || current.place === null) {
            return;
        }

        const row = drawn[current.laneIndex];
        const index = row.findIndex((placed) => placed.block.id === current.block.id);
        const across = (direction: 1 | -1) => {
            for (let laneIndex = current.laneIndex + direction; laneIndex >= 0 && laneIndex < drawn.length; laneIndex += direction) {
                const candidates = drawn[laneIndex].map((placed) => ({
                    id: placed.block.id,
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
                moveTo(row[index + 1]?.block.id);
                break;
            case 'ArrowLeft':
                moveTo(row[index - 1]?.block.id);
                break;
            case 'Home':
                moveTo(row[0].block.id);
                break;
            case 'End':
                moveTo(row[row.length - 1].block.id);
                break;
            case 'ArrowDown':
                moveTo(across(1));
                break;
            case 'ArrowUp':
                moveTo(across(-1));
                break;
            case 'Enter':
            case ' ':
                if (!select) {
                    return;
                }
                select(current);
                break;
            default:
                return;
        }

        event.preventDefault();
    };

    const markerId = `${idBase}-arrow`;

    return (
        <div data-slot="run-lanes" className={cn('flex min-w-0 flex-col gap-3', className)}>
            <Summary lanes={lanes} />
            <div data-slot="run-lanes-scroller" className="overflow-x-auto pb-2">
                <div className="min-w-[40rem] pr-6">
                    {timeWindow ? <Axis timeWindow={timeWindow} timeZone={zone} /> : null}
                    <div ref={body} role="group" aria-label={label} onKeyDown={onKeyDown} className="relative">
                        {lanes.length === 0 ? <p className="py-3 text-sm text-muted-foreground">No lanes yet.</p> : null}
                        {lanes.map((lane, laneIndex) => {
                            const nameId = `${idBase}-lane-${laneIndex}`;
                            const decisions = placedLanes[laneIndex].filter(
                                (placed) =>
                                    placed.block.status === 'needs-person' &&
                                    placed.place !== null &&
                                    (Boolean(placed.block.reason) || onAnswer !== undefined),
                            );

                            return (
                                <div
                                    key={lane.id}
                                    role="group"
                                    aria-label={plainText(lane.name)}
                                    aria-describedby={lane.caption ? `${nameId}-caption` : undefined}
                                    data-lane-id={lane.id}
                                    className={cn(NAME_COLUMN, 'border-b border-border/60')}
                                >
                                    <div className="flex min-w-0 flex-col justify-center py-1.5 pr-3">
                                        <span
                                            data-part="lane-name"
                                            title={plainText(lane.name)}
                                            className="truncate text-sm font-medium"
                                        >
                                            <Isolated>{lane.name}</Isolated>
                                        </span>
                                        {lane.caption ? (
                                            <>
                                                <span
                                                    data-part="lane-caption"
                                                    title={plainText(lane.caption)}
                                                    className="truncate text-xs text-muted-foreground"
                                                >
                                                    <Isolated>{lane.caption}</Isolated>
                                                </span>
                                                {/* The lane's description, without bidirectional controls. */}
                                                <span id={`${nameId}-caption`} hidden>
                                                    {plainText(lane.caption)}
                                                </span>
                                            </>
                                        ) : null}
                                    </div>
                                    <div className="min-w-0">
                                        <ol ref={trackRef(lane.id)} role="list" className="relative h-11">
                                            {lane.blocks.length === 0 ? (
                                                <li className="flex h-full items-center text-xs text-muted-foreground">
                                                    Nothing yet.
                                                </li>
                                            ) : null}
                                            {placedLanes[laneIndex].map((placed) => (
                                                <Block
                                                    key={placed.block.id}
                                                    placed={placed}
                                                    description={describeBlock(placed, timeWindow, byId, zone, hasNow)}
                                                    tabStop={placed.block.id === tabStop}
                                                    selected={placed.block.id === selected}
                                                    selectable={selectable}
                                                    lit={arrivals.includes(placed.block.id)}
                                                    register={register}
                                                    onFocus={setActiveId}
                                                    onClick={select ? () => select(placed) : undefined}
                                                />
                                            ))}
                                        </ol>
                                        {decisions.length > 0 ? (
                                            <div className="flex flex-col gap-1 pb-2">
                                                {decisions.map((placed) => (
                                                    <Decision
                                                        key={placed.block.id}
                                                        placed={placed}
                                                        onAnswer={onAnswer}
                                                        onAnswered={moveTo}
                                                    />
                                                ))}
                                            </div>
                                        ) : null}
                                    </div>
                                </div>
                            );
                        })}
                        {timeWindow ? (
                            <div ref={overlay} aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 left-44">
                                {axisTicks(timeWindow).ticks.map((tick) => (
                                    <span
                                        key={tick}
                                        className="absolute inset-y-0 border-l border-border/50"
                                        style={{ left: `${((tick - timeWindow.start) / (timeWindow.end - timeWindow.start)) * 100}%` }}
                                    />
                                ))}
                                {timeWindow.live ? (
                                    <span data-part="now" className="absolute inset-y-0 right-0 border-r-2 border-info-line" />
                                ) : null}
                                <svg
                                    data-slot="run-lanes-handoffs"
                                    aria-hidden="true"
                                    className="absolute inset-0 h-full w-full overflow-visible"
                                >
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
                                            key={`${handoff.from}>${handoff.to}`}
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
                                                    : 'stroke-muted-foreground/60',
                                            )}
                                        />
                                    ))}
                                </svg>
                            </div>
                        ) : null}
                    </div>
                </div>
            </div>
            <p data-slot="run-lanes-announcer" aria-live="polite" className="sr-only">
                {announcement}
            </p>
        </div>
    );
}
