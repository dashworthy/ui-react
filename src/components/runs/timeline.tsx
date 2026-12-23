import { ChevronDownIcon, ChevronRightIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import { formatClockTime, formatDuration } from '../../lib/runs/format';
import { mostUrgent, statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { runsToNow, spanOf } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import {
    chooseTickStep,
    DAY,
    formatWallDate,
    majorCells,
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../tooltip';

export type TimelineProps = {
    /**
     * The rows, in order: a stage of the run each, its bars its visits (and
     * a gate's wait or a command's run on it), with the rows nested under it
     * after it.
     */
    rows: readonly TimelineRow[];
    /** The grid's accessible name; `Timeline` by default. */
    label?: string;
    /**
     * Called with a bar and its row when the person selects the bar, by a
     * click or with Enter or Space. Without it, bars are not selectable.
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
     * second while a bar is live.
     */
    now?: RunMoment | null;
    /** The ids of the rows that start collapsed. */
    defaultCollapsed?: readonly string[];
    /**
     * The IANA zone the axis and a bar's times are shown in: pass the
     * adapter's `timezone`. The viewer's own zone without one, and UTC for an
     * empty zone or one the browser does not know.
     */
    timeZone?: string;
    className?: string;
};

/** The row panel's width, beside the time axis. */
export const ROW_PANEL_PX = 224;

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
/** How far each level of rows is indented. */
const INDENT_PX = 16;
/**
 * Where a label sticks when its bar or header cell starts under the row
 * panel: just right of the panel, so it stays in view while the bar does.
 */
const STICKY_LABEL_PX = ROW_PANEL_PX + 6;

/** Whole class names, so Tailwind finds them in this file. */
const BAR_COLOURS: Record<RunStatus, string> = {
    'not-started': 'border border-dashed border-border bg-background text-muted-foreground',
    running: 'bg-info text-info-foreground',
    'needs-person': 'bg-warning text-warning-foreground',
    waiting: 'border border-muted-foreground/40 bg-secondary text-secondary-foreground',
    done: 'bg-success text-success-foreground',
    failed: 'bg-destructive text-white',
    stopped: 'border border-dashed border-muted-foreground/60 bg-secondary text-muted-foreground',
};

/** A bar drawn on the axis: its part, when it ran as of now, and its lane on its row. */
type DrawnBar = {
    bar: RunPart;
    span: RunSpan;
    lane: number;
};

/** A row's bars that can be drawn, in order of start, and how many lanes they take. */
type RowBars = {
    bars: DrawnBar[];
    lanes: number;
};

/** A row shown, with where it sits in the tree. */
type ShownRow = {
    row: TimelineRow;
    level: number;
    position: number;
    siblings: number;
};

/** Every row, depth first, each before the rows under it. */
function everyRow(rows: readonly TimelineRow[]): TimelineRow[] {
    return rows.flatMap((row) => [row, ...everyRow(row.children ?? [])]);
}

/** The rows shown, in reading order: a collapsed row's rows left out. */
function shownRows(rows: readonly TimelineRow[], collapsed: ReadonlySet<string>, level = 1): ShownRow[] {
    return rows.flatMap((row, index) => [
        { row, level, position: index + 1, siblings: rows.length },
        ...(collapsed.has(row.id) ? [] : shownRows(row.children ?? [], collapsed, level + 1)),
    ]);
}

/**
 * A row's bars that started, as of `now`, in order of start, each in the
 * lane it is drawn in. With no now (see `useNow`), a live bar is drawn as a
 * mark at its start, with no running length, until the viewer's clock comes.
 */
function barsOf(row: TimelineRow, now: number | null): RowBars {
    const started = row.bars
        .map((bar) => ({ bar, span: spanOf(bar, now ?? Number.NEGATIVE_INFINITY) }))
        .filter((drawn): drawn is { bar: RunPart; span: RunSpan } => drawn.span !== null)
        .sort((a, b) => a.span.start - b.span.start);
    const { lanes, count } = packLanes(
        started.map(({ span }) => ({ start: span.start, end: span.end ?? span.start })),
    );

    return { bars: started.map((drawn, index) => ({ ...drawn, lane: lanes[index] })), lanes: count };
}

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

/** How a moment is written: its time of day, and its date too on an axis that spans days. */
type MomentWriter = (ms: number) => string;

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

/** The tooltip's lines on a bar: its name, its status, when it ran and how long, and why it failed or what it asks. */
function BarTooltip({ drawn, moment, hasNow }: { drawn: DrawnBar; moment: MomentWriter; hasNow: boolean }) {
    const { bar, span } = drawn;
    const from = `From ${moment(span.start)}`;
    const when = span.live ? `${from}, still going` : span.end === null ? `${from}, end not known` : `${from} to ${moment(span.end)}`;

    return (
        <div className="flex flex-col gap-0.5">
            <p className="font-medium">{barTitle(bar)}</p>
            <p>{statusLabel(bar.status)}</p>
            <p>{when}</p>
            {span.end !== null && (hasNow || !span.live) ? (
                <p className="tabular-nums">{formatDuration(span.end - span.start)}</p>
            ) : null}
            {bar.reason ? <p className="max-w-xs whitespace-normal opacity-80">{bar.reason}</p> : null}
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

/**
 * A run over time, as a Gantt: a panel of rows beside a time axis with a
 * header of two rows, a row per stage (a group's stages and a parallel
 * stage's branches nested under it, collapsible), and on each row its bars,
 * a stage's visits, a gate's wait and a command's run, from start to end.
 * Bars that overlap on a row stack into lanes. The axis fits the run, from
 * seconds to days, and zooms; live bars grow into now, where a line is
 * drawn. A bar's tooltip, and its accessible name, give its times.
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
    const allRows = useMemo(() => everyRow(rows), [rows]);
    const now = useNow(
        allRows.some((row) => row.bars.some(runsToNow)),
        clock,
    );
    const drawn = useMemo(() => new Map(allRows.map((row) => [row.id, barsOf(row, now)])), [allRows, now]);
    const parents = useMemo(() => {
        const map = new Map<string, string | null>();
        const visit = (row: TimelineRow, parent: string | null) => {
            map.set(row.id, parent);
            row.children?.forEach((child) => visit(child, row.id));
        };

        rows.forEach((row) => visit(row, null));

        return map;
    }, [rows]);
    const barRows = useMemo(
        () => new Map(allRows.flatMap((row) => row.bars.map((bar) => [bar.id, row.id] as const))),
        [allRows],
    );
    const spans = [...drawn.values()].flatMap((row) => row.bars.map((bar) => bar.span));
    const range = timelineWindow(spans);
    /** The now line is drawn while a bar is live, once there is a now. */
    const live = now !== null && spans.some((span) => span.live);

    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set(defaultCollapsed));
    const [ownSelectedId, setOwnSelectedId] = useState<string | null>(null);
    const [activeKey, setActiveKey] = useState<string | null>(null);
    const [zoom, setZoom] = useState(1);
    const [trackWidth, setTrackWidth] = useState(TRACK_FALLBACK_PX);
    /** Which view's width of the axis is scrolled to: ticks are drawn only for it and its neighbours. */
    const [scrolledTo, setScrolledTo] = useState(0);
    const scroller = useRef<HTMLDivElement>(null);
    /** Where the view's middle was, as a share of the axis, before a zoom: kept in the middle after it. */
    const pendingCentre = useRef<number | null>(null);
    const items = useRef(new Map<string, HTMLElement>());

    const hasRange = range !== null;

    useLayoutEffect(() => {
        const element = scroller.current;

        if (!element) {
            return;
        }

        const measure = () => {
            const measured = element.clientWidth - ROW_PANEL_PX;
            const width = measured > 0 ? measured : TRACK_FALLBACK_PX;

            setTrackWidth(width);
            setScrolledTo(Math.floor(element.scrollLeft / width));
        };

        measure();

        const observer = new ResizeObserver(measure);

        observer.observe(element);

        return () => observer.disconnect();
    }, [hasRange]);

    const contentWidth = zoom * trackWidth;

    useLayoutEffect(() => {
        const element = scroller.current;
        const centre = pendingCentre.current;

        if (element && centre !== null) {
            element.scrollLeft = scrollFor(centre, contentWidth, trackWidth);
            pendingCentre.current = null;
        }
    }, [zoom, contentWidth, trackWidth]);

    if (range === null) {
        return (
            <div data-slot="timeline" className={cn('flex min-w-0 flex-col gap-2', className)}>
                <p className="text-sm text-muted-foreground">Nothing to show yet.</p>
            </div>
        );
    }

    const length = range.end - range.start;
    const pxPerMs = contentWidth / length;
    const x = (ms: number) => (ms - range.start) * pxPerMs;
    const step = chooseTickStep(pxPerMs);
    /*
     | The ticks and header cells near the view: from a view's width before
     | it to two after, so a scroll of up to a view's width needs no redraw
     | before the next scroll event.
     */
    const near = {
        start: Math.max(range.start, range.start + ((scrolledTo - 1) * trackWidth) / pxPerMs),
        end: Math.min(range.end, range.start + ((scrolledTo + 2) * trackWidth) / pxPerMs),
    };
    const ticks = minorTicks(near.start, near.end, step, timeZone);
    const cells = majorCells(near.start, near.end, step, timeZone);
    const wallDay = (ms: number) => Math.floor((ms + zoneOffset(ms, timeZone)) / DAY);
    const dated = wallDay(range.start) !== wallDay(range.end);
    const moment: MomentWriter = (ms) => {
        const time = formatClockTime(ms, timeZone);

        return dated ? `${formatWallDate(ms + zoneOffset(ms, timeZone))}, ${time}` : time;
    };
    const canZoomIn = pxPerMs * 2 <= MAX_PX_PER_MS && contentWidth * 2 <= MAX_CONTENT_PX;
    const onScroll = () => {
        const next = Math.floor(scroller.current!.scrollLeft / trackWidth);

        if (next !== scrolledTo) {
            setScrolledTo(next);
        }
    };

    const zoomTo = (next: number) => {
        const element = scroller.current!;
        const centre = next === 1 ? 0 : (element.scrollLeft + trackWidth / 2) / contentWidth;

        pendingCentre.current = centre;
        // Set with the zoom, so that the ticks of where the view lands come in the same render.
        setScrolledTo(Math.floor(scrollFor(centre, next * trackWidth, trackWidth) / trackWidth));
        setZoom(next);
    };

    const shown = shownRows(rows, collapsed);
    const shownIds = new Set(shown.map(({ row }) => row.id));
    const shownKeys = new Set(
        shown.flatMap(({ row }) => [rowKey(row.id), ...drawn.get(row.id)!.bars.map(({ bar }) => barKey(bar.id))]),
    );
    /** The row an item belongs to: a row itself, or a bar's row. */
    const rowOf = (key: string) => (key.startsWith('row:') ? key.slice(4) : barRows.get(key.slice(4)));
    /**
     * The one tab stop: the item last focused while it is shown, else the
     * nearest row shown above it (a collapsed row that hides it), else the
     * first row.
     */
    const tabKey = (() => {
        if (activeKey !== null) {
            if (shownKeys.has(activeKey)) {
                return activeKey;
            }

            for (let id: string | null | undefined = rowOf(activeKey); id !== undefined && id !== null; id = parents.get(id)) {
                if (shownIds.has(id)) {
                    return rowKey(id);
                }
            }
        }

        return rowKey(shown[0].row.id);
    })();

    const toggle = (id: string) =>
        setCollapsed((current) => {
            const next = new Set(current);

            if (!next.delete(id)) {
                next.add(id);
            }

            return next;
        });
    const select = onSelect
        ? (bar: RunPart, row: TimelineRow) => {
              setOwnSelectedId(bar.id);
              onSelect(bar, row);
          }
        : undefined;
    const selectable = select !== undefined || selectedId !== undefined;
    const currentSelectedId = selectedId !== undefined ? selectedId : ownSelectedId;
    const register = (key: string) => (element: HTMLElement | null) => {
        if (element) {
            items.current.set(key, element);
        } else {
            items.current.delete(key);
        }
    };
    const focus = (key: string | undefined) => {
        if (key !== undefined) {
            items.current.get(key)?.focus();
        }
    };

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

        const index = shown.findIndex(({ row }) => row.id === rowOf(key));
        const { row } = shown[index];
        const { bars } = drawn.get(row.id)!;
        const hasChildren = (row.children?.length ?? 0) > 0;
        const open = hasChildren && !collapsed.has(row.id);

        if (key.startsWith('row:')) {
            switch (event.key) {
                case 'ArrowDown':
                case 'ArrowUp': {
                    const next = shown[index + (event.key === 'ArrowDown' ? 1 : -1)];

                    focus(next ? rowKey(next.row.id) : undefined);
                    break;
                }
                case 'Home':
                    focus(rowKey(shown[0].row.id));
                    break;
                case 'End':
                    focus(rowKey(shown[shown.length - 1].row.id));
                    break;
                case 'ArrowRight':
                    if (hasChildren && !open) {
                        toggle(row.id);
                    } else {
                        focus(bars[0] ? barKey(bars[0].bar.id) : undefined);
                    }
                    break;
                case 'ArrowLeft':
                    if (open) {
                        toggle(row.id);
                    } else {
                        const parent = parents.get(row.id);

                        focus(parent ? rowKey(parent) : undefined);
                    }
                    break;
                case 'Enter':
                case ' ':
                    if (!hasChildren) {
                        return;
                    }
                    toggle(row.id);
                    break;
                default:
                    return;
            }
        } else {
            const at = bars.findIndex(({ bar }) => barKey(bar.id) === key);
            const current = bars[at];

            switch (event.key) {
                case 'ArrowRight':
                    focus(bars[at + 1] ? barKey(bars[at + 1].bar.id) : undefined);
                    break;
                case 'ArrowLeft':
                    focus(at > 0 ? barKey(bars[at - 1].bar.id) : rowKey(row.id));
                    break;
                case 'Home':
                    focus(barKey(bars[0].bar.id));
                    break;
                case 'End':
                    focus(barKey(bars[bars.length - 1].bar.id));
                    break;
                case 'ArrowDown':
                case 'ArrowUp': {
                    const next = shown[index + (event.key === 'ArrowDown' ? 1 : -1)];

                    if (next) {
                        const nextBars = drawn.get(next.row.id)!.bars;

                        focus(nextBars.length > 0 ? barKey(nearest(nextBars, current).bar.id) : rowKey(next.row.id));
                    }
                    break;
                }
                case 'Enter':
                case ' ':
                    if (!select) {
                        return;
                    }
                    select(current.bar, row);
                    break;
                default:
                    return;
            }
        }

        event.preventDefault();
    };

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
                        disabled={zoom === 1}
                        onClick={() => zoomTo(zoom / 2)}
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
                        onClick={() => zoomTo(zoom * 2)}
                    >
                        <ZoomInIcon aria-hidden="true" />
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label="Fit the whole run"
                        title="Fit the whole run"
                        disabled={zoom === 1}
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
                >
                    <div
                        data-slot="timeline-content"
                        className="relative"
                        style={{ width: ROW_PANEL_PX + contentWidth }}
                    >
                        <div
                            data-slot="timeline-header"
                            aria-hidden="true"
                            className="sticky top-0 z-20 flex border-b bg-background"
                        >
                            <div
                                className="sticky left-0 z-30 shrink-0 border-r bg-background"
                                style={{ width: ROW_PANEL_PX }}
                            />
                            <div className="relative shrink-0" style={{ width: contentWidth, height: 2 * HEADER_ROW_PX }}>
                                {cells.map((cell) => (
                                    <div
                                        key={cell.start}
                                        data-part="major"
                                        className="absolute top-0 flex overflow-clip border-l text-xs leading-6 font-medium first:border-l-0"
                                        style={{ left: x(cell.start), width: x(cell.end) - x(cell.start), height: HEADER_ROW_PX }}
                                    >
                                        <span data-part="label" className="sticky truncate px-1.5" style={{ left: STICKY_LABEL_PX }}>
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
                                {live ? (
                                    <div
                                        data-part="now-marker"
                                        className="absolute -translate-x-1/2 rounded-sm bg-destructive px-1 text-[10px] leading-4 font-medium text-white"
                                        style={{ left: x(now!), top: 4 }}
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
                                    style={{ left: ROW_PANEL_PX + x(tick.ms) }}
                                />
                            ))}
                            {live ? (
                                <div
                                    aria-hidden="true"
                                    data-part="now-line"
                                    className="pointer-events-none absolute inset-y-0 z-[5] w-px bg-destructive"
                                    style={{ left: ROW_PANEL_PX + x(now!) }}
                                />
                            ) : null}
                            <div role="treegrid" aria-label={label} onKeyDown={onKeyDown} onFocus={onFocus}>
                                {shown.map(({ row, level, position, siblings }) => {
                                    const { bars, lanes } = drawn.get(row.id)!;
                                    const children = row.children ?? [];
                                    const hasChildren = children.length > 0;
                                    const open = hasChildren && !collapsed.has(row.id);
                                    const inside = everyRow(children);
                                    const urgent = mostUrgent(inside.flatMap((child) => child.bars.map((bar) => bar.status)));
                                    const warn = !open && urgent !== null && urgent !== 'done' ? urgent : null;
                                    const UrgentIcon = warn ? statusIcon(warn) : null;
                                    const toggleLabel = open
                                        ? `Collapse ${row.name}`
                                        : `Expand ${row.name}, ${inside.length} ${inside.length === 1 ? 'row' : 'rows'} inside${warn ? `, most urgent: ${statusLabel(warn)}` : ''}`;

                                    return (
                                        <div
                                            key={row.id}
                                            ref={register(rowKey(row.id))}
                                            role="row"
                                            data-key={rowKey(row.id)}
                                            data-row-id={row.id}
                                            tabIndex={tabKey === rowKey(row.id) ? 0 : -1}
                                            aria-label={row.name}
                                            aria-level={level}
                                            aria-posinset={position}
                                            aria-setsize={siblings}
                                            aria-expanded={hasChildren ? open : undefined}
                                            className="group/row flex border-b outline-none last:border-b-0 hover:bg-muted/40 focus-visible:bg-accent/60"
                                        >
                                            <div
                                                role="rowheader"
                                                className="sticky left-0 z-10 flex shrink-0 items-center gap-1 border-r bg-background pr-2 text-sm group-hover/row:bg-muted group-focus-visible/row:bg-accent"
                                                style={{ width: ROW_PANEL_PX, paddingLeft: 8 + (level - 1) * INDENT_PX }}
                                            >
                                                {hasChildren ? (
                                                    <button
                                                        type="button"
                                                        tabIndex={-1}
                                                        data-part="toggle"
                                                        data-status={warn ?? undefined}
                                                        aria-label={toggleLabel}
                                                        title={toggleLabel}
                                                        onClick={() => toggle(row.id)}
                                                        className="flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm text-muted-foreground hover:text-foreground"
                                                    >
                                                        {open ? (
                                                            <ChevronDownIcon aria-hidden="true" className="size-4" />
                                                        ) : (
                                                            <ChevronRightIcon aria-hidden="true" className="size-4" />
                                                        )}
                                                        {warn && UrgentIcon ? (
                                                            <span
                                                                className={cn(
                                                                    badgeVariants({ variant: statusBadgeVariant(warn) }),
                                                                    'px-1 py-0',
                                                                )}
                                                            >
                                                                <UrgentIcon aria-hidden="true" />
                                                            </span>
                                                        ) : null}
                                                    </button>
                                                ) : (
                                                    <span aria-hidden="true" className="size-4 shrink-0" />
                                                )}
                                                <span className="truncate" title={row.name}>
                                                    {row.name}
                                                </span>
                                            </div>
                                            <div
                                                role="none"
                                                data-part="track"
                                                className="relative shrink-0"
                                                style={{
                                                    width: contentWidth,
                                                    height: lanes * LANE_PX + 2 * TRACK_PAD_PX - (LANE_PX - BAR_PX),
                                                }}
                                            >
                                                {bars.map((drawnBar) => {
                                                    const { bar, span, lane } = drawnBar;
                                                    const Icon = statusIcon(bar.status);
                                                    const key = barKey(bar.id);
                                                    const selected = selectable && currentSelectedId === bar.id;
                                                    const reasonId = `${idBase}-${bar.id}-reason`;
                                                    const left = x(span.start);
                                                    const width =
                                                        span.end === null
                                                            ? MIN_BAR_PX
                                                            : Math.max(MIN_BAR_PX, x(span.end) - left);

                                                    return (
                                                        <Tooltip key={bar.id}>
                                                            <TooltipTrigger asChild>
                                                                <div
                                                                    ref={register(key)}
                                                                    role="gridcell"
                                                                    data-key={key}
                                                                    data-bar-id={bar.id}
                                                                    data-status={bar.status}
                                                                    data-live={span.live || undefined}
                                                                    data-lane={lane}
                                                                    tabIndex={tabKey === key ? 0 : -1}
                                                                    aria-label={`${barTitle(bar)}, ${statusLabel(bar.status)}, ${timesText(span, moment, now !== null)}`}
                                                                    aria-describedby={bar.reason ? reasonId : undefined}
                                                                    aria-selected={selectable ? selected : undefined}
                                                                    onClick={select ? () => select(bar, row) : undefined}
                                                                    className={cn(
                                                                        'absolute flex items-center overflow-clip rounded-sm text-xs font-medium whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                                                                        BAR_COLOURS[bar.status],
                                                                        select && 'cursor-pointer',
                                                                        selected && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
                                                                    )}
                                                                    style={{
                                                                        left,
                                                                        width,
                                                                        top: TRACK_PAD_PX + lane * LANE_PX,
                                                                        height: BAR_PX,
                                                                    }}
                                                                >
                                                                    <span
                                                                        aria-hidden="true"
                                                                        data-part="label"
                                                                        className="sticky flex min-w-0 items-center gap-1 px-1.5"
                                                                        style={{ left: STICKY_LABEL_PX }}
                                                                    >
                                                                        <Icon aria-hidden="true" className="size-3 shrink-0" />
                                                                        <span className="truncate">{bar.name}</span>
                                                                    </span>
                                                                    {bar.reason ? (
                                                                        <span id={reasonId} className="sr-only">
                                                                            {bar.reason}
                                                                        </span>
                                                                    ) : null}
                                                                    {span.live ? (
                                                                        <span
                                                                            aria-hidden="true"
                                                                            data-part="live-edge"
                                                                            className="absolute inset-y-0 right-0 w-1 bg-background/50 motion-safe:animate-pulse"
                                                                        />
                                                                    ) : null}
                                                                </div>
                                                            </TooltipTrigger>
                                                            <TooltipContent side="top">
                                                                <BarTooltip drawn={drawnBar} moment={moment} hasNow={now !== null} />
                                                            </TooltipContent>
                                                        </Tooltip>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </TooltipProvider>
    );
}
