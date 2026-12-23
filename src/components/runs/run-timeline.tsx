import { CircleAlertIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import { Isolated } from '../../lib/runs/isolated';
import { describeChanges, indexTimeline, passedSteps } from '../../lib/runs/run-timeline';
import type { TimelineIndex } from '../../lib/runs/run-timeline';
import { isEnded, RunStatusBadge, statusLabel } from '../../lib/runs/status';
import { plainText } from '../../lib/runs/text';
import { toMs } from '../../lib/runs/time';
import { FOLD_DEPTH, spanAt } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunStatus, RunSteer, RunTimelineStep } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { Alert, AlertTitle } from '../alert';
import { Button } from '../button';
import { Skeleton } from '../skeleton';
import { Duration, Facts, Marker, Moment, NOTHING_OPEN, Started, StepItem, TimelineContext } from './run-timeline-step';
import type { OpenKind, OpenSets, TimelineClock, TimelineContextValue } from './run-timeline-step';

export type RunTimelineProps = {
    /**
     * The run: its steps are its children, and theirs are its sub-steps (a
     * group's stages, a parallel stage's branches, a child run's steps).
     * A run tree's `RunNode` serves as it is. Null while it loads.
     */
    run?: RunTimelineStep | null;
    /**
     * Called with a step when the person selects it (to open its details or
     * logs), by a click on it or on its name, or with Enter or Space on its
     * name. Sub-steps and earlier attempts are steps too. Without it, steps
     * are not selectable and their names are plain text.
     */
    onSelect?: (step: RunTimelineStep) => void;
    /**
     * The selected step's id, for an app that holds the selection (null for
     * none), marked with or without `onSelect`. Without it, the timeline
     * remembers the last step selected.
     */
    selectedId?: string | null;
    /** The list's accessible name; the run's name by default. */
    label?: string;
    /**
     * Now, for live times: the app's clock (its server's time, or a fixed
     * moment). Without one the timeline ticks on the viewer's clock, each
     * second while anything in the run is live, and each half minute
     * otherwise, to move on how long ago each step started.
     */
    now?: RunMoment | null;
    /**
     * Answers a gate that waits. Approve and Reject show on it only when this
     * is given. A gate takes one answer: after a press its buttons say what is
     * being sent, and take another only once the app passes the gate still
     * waiting after an `error` or a reload.
     */
    onAnswer?: (step: RunTimelineStep, answer: RunAnswer) => void;
    /**
     * Steers a step: Stop on a live step, Retry on a failed or stopped one.
     * The buttons show only when this is given.
     */
    onSteer?: (step: RunTimelineStep, steer: RunSteer) => void;
    /**
     * The ids of the steps whose sub-steps show at first, as well as those
     * of any step with something running, waiting or failed under it.
     */
    defaultExpanded?: readonly string[];
    /**
     * The IANA zone the times of day are shown in: pass the adapter's
     * `timezone`. The viewer's own zone without one, and UTC for an empty
     * zone or one the browser does not know. It changes only how moments
     * are written: a moment with no offset is read as UTC whatever it is.
     */
    timeZone?: string;
    /** True while the run loads: with no run yet, the steps' place holds a skeleton. */
    loading?: boolean;
    /**
     * Why the run could not be loaded. It shows in an alert, in place of the
     * steps when there is no run, and over them when there is one.
     */
    error?: string | null;
    /** Loads the run again: a Try again button shows in the alert when this is given. */
    onReload?: () => void;
    className?: string;
};

/** How often a run that is not live moves on how long ago its steps started. */
export const IDLE_TICK_MS = 30_000;

/**
 * The timeline's clock: `now` (from `useNow`, ticking each second while the
 * run is live, or the app's) and, while `idle`, the viewer's clock each half
 * minute. A time subscribes to it alone, so a tick draws no step again. It
 * is null while `useNow` is: on a server, and while a page drawn there
 * hydrates, unless the app passes its clock.
 */
function useTimelineClock(now: number | null, idle: boolean): TimelineClock & { set: (now: number | null) => void } {
    const [clock] = useState(() => {
        let current = now;
        const listeners = new Set<() => void>();

        return {
            get: () => current,
            set: (next: number | null) => {
                if (next !== current) {
                    current = next;
                    listeners.forEach((listener) => listener());
                }
            },
            subscribe: (listener: () => void) => {
                listeners.add(listener);

                return () => {
                    listeners.delete(listener);
                };
            },
        };
    });

    useLayoutEffect(() => clock.set(now), [clock, now]);

    useEffect(() => {
        if (!idle) {
            return;
        }

        const timer = setInterval(() => clock.set(Date.now()), IDLE_TICK_MS);

        return () => clearInterval(timer);
    }, [clock, idle]);

    return clock;
}

/**
 * What the timeline remembers of the run it draws: what is open, what
 * opened by itself, what a screen reader was last told, and the step
 * selected. A run with another id is another run, and starts afresh.
 */
type TimelineView = {
    /** The id of the run it holds, null before the first. */
    runId: string | null;
    /** The index it last took in. */
    index: TimelineIndex | null;
    /** The keys of the steps whose sub-steps show. */
    steps: ReadonlySet<string>;
    /** The keys of the steps whose earlier attempts show: apart from the sub-steps, so no id can open both. */
    attempts: ReadonlySet<string>;
    /** The steps that opened by themselves already, which a reader may since have closed. */
    opened: ReadonlySet<string>;
    /** What a screen reader was told of the last change. */
    heard: string;
    /** The step last selected, when the app does not hold the selection. */
    ownSelectedId: string | null;
};

/** The view of a run as it first comes: the app's `defaultExpanded` (above `FOLD_DEPTH`) and what opens by itself. */
function freshView(index: TimelineIndex | null, defaultExpanded: readonly string[] | undefined): TimelineView {
    const steps = new Set<string>();

    for (const id of defaultExpanded ?? []) {
        const entry = index?.entries.get(id);

        if (entry === undefined ? index === null : !entry.history && entry.depth < FOLD_DEPTH) {
            steps.add(id);
        }
    }

    index?.autoOpen.forEach((key) => steps.add(key));

    return {
        runId: index?.root.step.id ?? null,
        index,
        steps,
        attempts: new Set(),
        opened: new Set(index?.autoOpen),
        heard: '',
        ownSelectedId: null,
    };
}

/**
 * The view as the same run moves on: a branch that starts to run, wait or
 * fail opens once, and one with a step under it that newly needs a person
 * or fails opens once more, each down to `AUTO_OPEN_DEPTH`; a screen
 * reader is told what changed.
 */
function nextView(view: TimelineView, index: TimelineIndex): TimelineView {
    const before = view.index!;
    const newlyOpening = index.autoOpen.filter((key) => !view.opened.has(key));
    const reopening: string[] = [];

    index.alerts.forEach((status: RunStatus, key) => {
        if (before.alerts.get(key) !== status) {
            reopening.push(...index.entries.get(key)!.openers);
        }
    });

    const changed = newlyOpening.length > 0 || reopening.length > 0;

    return {
        ...view,
        index,
        steps: changed ? new Set([...view.steps, ...newlyOpening, ...reopening]) : view.steps,
        opened: newlyOpening.length > 0 ? new Set([...view.opened, ...newlyOpening]) : view.opened,
        heard: describeChanges(before.states, index.states),
    };
}

/** The bar over the steps: the run's status, how many steps it has, when it started and how long it has taken. */
function Summary({ index }: { index: TimelineIndex }) {
    const steps = index.run.counts.total;
    const { root } = index;
    const start = root.span.start;

    return (
        <Facts data-slot="run-timeline-summary" className="[&>p]:gap-y-1">
            <span className="inline-flex items-center gap-2.5">
                <RunStatusBadge status={root.step.status} />
                <span className="font-medium text-foreground">
                    {steps} {steps === 1 ? 'step' : 'steps'}
                </span>
            </span>
            {start !== null ? <Started at={start} visible /> : null}
            {start !== null ? <Duration entry={root} /> : null}
        </Facts>
    );
}

/** The run's end, after its last step: its status, when it ended, and why, when it says. */
function End({ index }: { index: TimelineIndex }) {
    const run = index.root.step;
    const end = toMs(run.end) ?? spanAt(index.root.span, 0)?.end ?? null;

    return (
        <div data-part="end" className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-3">
            <Marker status={run.status} />
            <Facts>
                <span className="font-medium text-foreground">
                    <Isolated>{statusLabel(run.status)}</Isolated>
                </span>
                {end !== null ? (
                    <span>
                        ended <Moment at={end} />
                    </span>
                ) : null}
            </Facts>
            {run.reason ? (
                <p data-part="end-reason" className="col-start-2 mt-1 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                    <Isolated>{run.reason}</Isolated>
                </p>
            ) : null}
        </div>
    );
}

/** Where the steps will be, while the run loads. Its shapes pulse only where motion is welcome. */
function Loading() {
    return (
        <div role="status" className="flex flex-col gap-5">
            <span className="sr-only">Loading the run…</span>
            {[18, 26, 14, 22].map((width, index) => (
                <div key={index} aria-hidden="true" className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3">
                    <Skeleton className="size-6 rounded-full motion-reduce:animate-none" />
                    <div className="flex flex-col gap-1.5 pt-0.5">
                        <Skeleton className="h-4 motion-reduce:animate-none" style={{ width: `${width / 2}rem` }} />
                        <Skeleton className="h-3 motion-reduce:animate-none" style={{ width: `${width}rem`, maxWidth: '100%' }} />
                    </div>
                </div>
            ))}
        </div>
    );
}

const subscribeToNothing = () => () => undefined;

/** Errors and reloads so far, and the run the timeline held at the last of them. */
type Failures = { count: number; error: string | null; run: RunTimelineStep | null };

/**
 * A run told in order, step by step: an ordered list of its steps in the
 * order they started, each with a status marker on a rail whose connector
 * is solid where the run has gone on and dashed where it has yet to. A step
 * shows its name, its status in words, who ran it, when it started (how
 * long ago, and the time of day in the zone), how long it took, ticking
 * while live, and what it came to or why it failed. A gate shows its
 * question and how it was answered, and is marked while it waits; earlier
 * attempts fold under their step, as history with nothing to press, and
 * sub-steps under theirs, opening at first where something runs, waits or
 * failed, down to eight levels. A step that arrives goes where its start
 * puts it, keeping what the reader opened, and a screen reader hears each
 * change of status, three at a time, never a clock's tick.
 *
 * The run is indexed once each time it changes, with no recursion over it:
 * ids are meant to be unique, and each id keeps its first step, depth
 * first; a later step with the same id is left out, with what is under it.
 * A run with another id is another run, drawn afresh.
 */
export function RunTimeline({
    run = null,
    onSelect,
    selectedId,
    label,
    now: appClock,
    onAnswer,
    onSteer,
    defaultExpanded,
    timeZone,
    loading = false,
    error = null,
    onReload,
    className,
}: RunTimelineProps) {
    const index = useMemo(() => (run === null ? null : indexTimeline(run)), [run]);
    const live = index !== null && index.live;
    const now = useNow(live, appClock);
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const clock = useTimelineClock(now, !live && toMs(appClock) === null);

    /* What shows: the reader's own choices, and once each the branches that start to run, wait or fail. */
    const [stored, setView] = useState(() => freshView(index, defaultExpanded));
    let view = stored;

    if (index !== null && view.index !== index) {
        view = view.runId !== index.root.step.id ? freshView(index, defaultExpanded) : nextView(view, index);
        setView(view);
    }

    /* An answer sent may be sent again once the app passes the run after an error or a reload. */
    const [failures, setFailures] = useState<Failures>({ count: 0, error: null, run: null });
    let failed = failures;

    if ((error || null) !== failures.error) {
        failed = error ? { count: failures.count + 1, error, run } : { ...failures, error: null };
        setFailures(failed);
    }

    const round = Math.max(0, failed.run === run ? failed.count - 1 : failed.count);
    const answerRound = `${view.runId ?? ''}|${round}`;

    const [settled, setSettled] = useState(false);
    const latest = useRef({ onSelect, onAnswer, onSteer, onReload, run });

    useLayoutEffect(() => {
        latest.current = { onSelect, onAnswer, onSteer, onReload, run };
    });

    useEffect(() => setSettled(true), []);

    const select = useCallback((step: RunTimelineStep) => {
        setView((current) => ({ ...current, ownSelectedId: step.id }));
        latest.current.onSelect?.(step);
    }, []);
    const answer = useCallback((step: RunTimelineStep, given: RunAnswer) => latest.current.onAnswer?.(step, given), []);
    const steer = useCallback((step: RunTimelineStep, given: RunSteer) => latest.current.onSteer?.(step, given), []);
    const nameOf = useCallback((id: string) => index?.names.get(id) ?? null, [index]);
    const reload = useCallback(() => {
        setFailures((current) => ({ ...current, count: current.count + 1, run: latest.current.run }));
        latest.current.onReload?.();
    }, []);
    const toggle = useCallback(
        (kind: OpenKind, key: string) =>
            setView((current) => {
                const keys = new Set(current[kind]);

                if (!keys.delete(key)) {
                    keys.add(key);
                }

                return kind === 'steps' ? { ...current, steps: keys } : { ...current, attempts: keys };
            }),
        [],
    );
    const selectable = onSelect !== undefined;
    const answers = onAnswer !== undefined;
    const steers = onSteer !== undefined;
    const context = useMemo<TimelineContextValue>(
        () => ({
            clock,
            timeZone,
            hydrated,
            select: selectable ? select : undefined,
            toggle,
            answer: answers ? answer : undefined,
            steer: steers ? steer : undefined,
            nameOf,
            settled,
            answerRound,
        }),
        [clock, timeZone, hydrated, selectable, select, toggle, answers, answer, steers, steer, nameOf, settled, answerRound],
    );

    const tops = index?.root.children ?? [];
    const ended = run !== null && isEnded(run.status);
    const passed = useMemo(() => passedSteps(tops.map((top) => top.step), ended), [tops, ended]);
    const open = useMemo<OpenSets>(() => ({ steps: view.steps, attempts: view.attempts }), [view.steps, view.attempts]);
    /** The run's own steps with something open in their branch, which alone take the open keys. */
    const openTops = useMemo(() => {
        const found = new Set<string | null>();

        if (index !== null) {
            for (const key of [...open.steps, ...open.attempts]) {
                found.add(index.entries.get(key)?.top ?? null);
            }
        }

        return found;
    }, [index, open]);
    const currentSelectedId = selectedId !== undefined ? selectedId : view.ownSelectedId;
    const selectedTop = currentSelectedId !== null ? index?.tops.get(currentSelectedId) : undefined;

    /** The arrow keys move between the steps' names, in reading order; Home and End go to the first and last. */
    const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
        const target = event.target as HTMLElement;

        if (!target.hasAttribute('data-timeline-focus')) {
            return;
        }

        const names = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-timeline-focus]')];
        const position = names.indexOf(target);
        const next = { ArrowDown: position + 1, ArrowUp: position - 1, Home: 0, End: names.length - 1 }[event.key];

        if (next === undefined) {
            return;
        }

        event.preventDefault();
        names[Math.min(Math.max(next, 0), names.length - 1)].focus();
    };

    const showsLoading = loading && run === null;
    const hasSteps = tops.length > 0;

    return (
        <TimelineContext.Provider value={context}>
            <div
                data-slot="run-timeline"
                aria-busy={showsLoading || undefined}
                className={cn('flex min-h-0 min-w-0 flex-col gap-3 text-sm', className)}
            >
                {index !== null ? <Summary index={index} /> : null}
                {error ? (
                    <Alert variant="destructive">
                        <CircleAlertIcon aria-hidden="true" />
                        <AlertTitle>The run could not be loaded</AlertTitle>
                        <div className="col-start-2 flex flex-col items-start gap-2 text-foreground [overflow-wrap:anywhere]">
                            <p>{error}</p>
                            {onReload ? (
                                <Button variant="outline" size="sm" onClick={reload}>
                                    Try again
                                </Button>
                            ) : null}
                        </div>
                    </Alert>
                ) : null}
                {showsLoading ? <Loading /> : null}
                {run !== null && hasSteps ? (
                    <div data-slot="run-timeline-scroller" className="min-h-0 flex-1 overflow-y-auto p-2">
                        <ol role="list" aria-label={plainText(label ?? run.name)} onKeyDown={onKeyDown} className="flex flex-col">
                            {tops.map((top, position) => (
                                <StepItem
                                    key={top.key}
                                    entry={top}
                                    passed={position < tops.length - 1 || ended ? passed[position] : null}
                                    open={openTops.has(top.key) ? open : NOTHING_OPEN}
                                    selectedId={selectedTop === top.key ? currentSelectedId : null}
                                    place={String(position)}
                                />
                            ))}
                        </ol>
                        {ended ? <End index={index!} /> : null}
                    </div>
                ) : null}
                {index !== null && !hasSteps && ended ? <End index={index} /> : null}
                {!showsLoading && !(error && run === null) && !hasSteps && !ended ? (
                    <p className="text-sm text-muted-foreground">No steps yet.</p>
                ) : null}
                <p data-slot="run-timeline-announcer" aria-live="polite" className="sr-only">
                    {view.runId === index?.root.step.id ? view.heard : ''}
                </p>
            </div>
        </TimelineContext.Provider>
    );
}
