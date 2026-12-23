import { CircleAlertIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
    describeChanges,
    opensByDefault,
    orderSteps,
    passedSteps,
    stepSpan,
    stepStates,
} from '../../lib/runs/run-timeline';
import type { StepState } from '../../lib/runs/run-timeline';
import { isEnded, RunStatusBadge, statusLabel } from '../../lib/runs/status';
import { toMs } from '../../lib/runs/time';
import { countStatuses, flattenRun, runsLive } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunSteer, RunTimelineStep } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { Alert, AlertTitle } from '../alert';
import { Button } from '../button';
import { Skeleton } from '../skeleton';
import { Dot, Duration, Marker, Moment, Started, StepItem, TimelineContext } from './run-timeline-step';
import type { TimelineClock, TimelineContextValue } from './run-timeline-step';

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
    /** Answers a gate that waits. Approve and Reject show on it only when this is given. */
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

const NOTHING: ReadonlySet<string> = new Set();

/**
 * The timeline's clock: `now` (from `useNow`, ticking each second while the
 * run is live, or the app's) and, while `idle`, the viewer's clock each half
 * minute. A time subscribes to it alone, so a tick draws no step again.
 */
function useTimelineClock(now: number, idle: boolean): TimelineClock & { set: (now: number) => void } {
    const [clock] = useState(() => {
        let current = now;
        const listeners = new Set<() => void>();

        return {
            get: () => current,
            set: (next: number) => {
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

/** Every id in a step's branch: its own, its sub-steps' and its earlier attempts', at any depth. */
function branchIds(step: RunTimelineStep): string[] {
    return [
        step.id,
        ...(step.children ?? []).flatMap(branchIds),
        ...(step.earlierAttempts ?? []).flatMap(branchIds),
    ];
}

/** Every step of a run, its earlier attempts' included, by id, for the names of the steps that gave handoffs. */
function stepNames(run: RunTimelineStep | null): Map<string, string> {
    const names = new Map<string, string>();
    const visit = (step: RunTimelineStep) => {
        names.set(step.id, step.name);
        step.children?.forEach(visit);
        step.earlierAttempts?.forEach(visit);
    };

    if (run) {
        visit(run);
    }

    return names;
}

/** The ids of the steps under the run whose sub-steps show at first. */
function opening(run: RunTimelineStep | null): string[] {
    return run === null
        ? []
        : flattenRun(run)
              .slice(1)
              .filter((step: RunTimelineStep) => opensByDefault(step))
              .map((step) => step.id);
}

/** The bar over the steps: the run's status, how many steps it has, when it started and how long it has taken. */
function Summary({ run }: { run: RunTimelineStep }) {
    const steps = countStatuses(run).total;
    const start = stepSpan(run, 0)?.start ?? null;

    return (
        <div data-slot="run-timeline-summary" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
            <RunStatusBadge status={run.status} className="mr-1" />
            <span className="font-medium text-foreground">
                {steps} {steps === 1 ? 'step' : 'steps'}
            </span>
            {start !== null ? (
                <>
                    <Dot />
                    <Started at={start} visible />
                    <Dot />
                    <Duration step={run} />
                </>
            ) : null}
        </div>
    );
}

/** The run's end, after its last step: its status, and when it ended. */
function End({ run }: { run: RunTimelineStep }) {
    const end = toMs(run.end) ?? stepSpan(run, 0)?.end ?? null;

    return (
        <div data-part="end" className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-3">
            <Marker status={run.status} />
            <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{statusLabel(run.status)}</span>
                {end !== null ? (
                    <>
                        <Dot />
                        <span>ended </span>
                        <Moment at={end} />
                    </>
                ) : null}
            </p>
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

/**
 * A run told in order, step by step: an ordered list of its steps in the
 * order they started, each with a status marker on a rail whose connector
 * is solid where the run has gone on and dashed where it has yet to. A step
 * shows its name, its status in words, who ran it, when it started (how
 * long ago, and the time of day in the zone), how long it took, ticking
 * while live, and what it came to or why it failed. A gate shows its
 * question and how it was answered, and is marked while it waits; earlier
 * attempts fold under their step, and sub-steps under theirs, opening at
 * first where something runs, waits or failed. New steps append in place,
 * keeping what the reader opened, and a screen reader hears each change of
 * status, never a clock's tick.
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
    const live = useMemo(() => run !== null && runsLive(run), [run]);
    const now = useNow(live, appClock);
    const clock = useTimelineClock(now, !live && toMs(appClock) === null);

    /* What shows: the reader's own choices, and once each the branches that start to run, wait or fail. */
    const autoOpen = useMemo(() => opening(run), [run]);
    const [open, setOpen] = useState(() => ({
        expanded: new Set([...(defaultExpanded ?? []), ...autoOpen]) as ReadonlySet<string>,
        opened: new Set(autoOpen) as ReadonlySet<string>,
    }));
    const newlyOpening = autoOpen.filter((id) => !open.opened.has(id));

    if (newlyOpening.length > 0) {
        setOpen({
            expanded: new Set([...open.expanded, ...newlyOpening]),
            opened: new Set([...open.opened, ...newlyOpening]),
        });
    }

    /* What a screen reader hears: what changed since the run before, never on a first load. */
    const states = useMemo(() => (run === null ? null : stepStates(run)), [run]);
    const [heard, setHeard] = useState<{ states: Map<string, StepState> | null; text: string }>({ states, text: '' });

    if (heard.states !== states) {
        setHeard({ states, text: heard.states !== null && states !== null ? describeChanges(heard.states, states) : '' });
    }

    const [ownSelectedId, setOwnSelectedId] = useState<string | null>(null);
    const [settled, setSettled] = useState(false);
    const latest = useRef({ onSelect, onAnswer, onSteer, names: new Map<string, string>() });
    const names = useMemo(() => stepNames(run), [run]);

    latest.current = { onSelect, onAnswer, onSteer, names };

    useEffect(() => setSettled(true), []);

    const select = useCallback((step: RunTimelineStep) => {
        setOwnSelectedId(step.id);
        latest.current.onSelect?.(step);
    }, []);
    const answer = useCallback((step: RunTimelineStep, given: RunAnswer) => latest.current.onAnswer?.(step, given), []);
    const steer = useCallback((step: RunTimelineStep, given: RunSteer) => latest.current.onSteer?.(step, given), []);
    const nameOf = useCallback((id: string) => latest.current.names.get(id) ?? null, []);
    const toggle = useCallback(
        (key: string) =>
            setOpen((current) => {
                const expanded = new Set(current.expanded);

                if (!expanded.delete(key)) {
                    expanded.add(key);
                }

                return { ...current, expanded };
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
            select: selectable ? select : undefined,
            toggle,
            answer: answers ? answer : undefined,
            steer: steers ? steer : undefined,
            nameOf,
            settled,
        }),
        [clock, timeZone, selectable, select, toggle, answers, answer, steers, steer, nameOf, settled],
    );

    const steps = run?.children;
    const ordered = useMemo(() => orderSteps(steps ?? []), [steps]);
    const ended = run !== null && isEnded(run.status);
    const passed = useMemo(() => passedSteps(ordered, ended), [ordered, ended]);
    /** Each id in the run, its branch's own included, by the id of the step at the top of the branch. */
    const tops = useMemo(
        () => new Map(ordered.flatMap((top) => branchIds(top).map((id) => [id, top.id] as const))),
        [ordered],
    );
    const openTops = useMemo(
        () => new Set([...open.expanded].map((key) => tops.get(key.replace(/^attempts:/, '')))),
        [open.expanded, tops],
    );
    const currentSelectedId = selectedId !== undefined ? selectedId : ownSelectedId;
    const selectedTop = currentSelectedId !== null ? tops.get(currentSelectedId) : undefined;

    /** The arrow keys move between the steps' names, in reading order; Home and End go to the first and last. */
    const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
        const target = event.target as HTMLElement;

        if (!target.hasAttribute('data-timeline-focus')) {
            return;
        }

        const names = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-timeline-focus]')];
        const index = names.indexOf(target);
        const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: names.length - 1 }[event.key];

        if (next === undefined) {
            return;
        }

        event.preventDefault();
        names[Math.min(Math.max(next, 0), names.length - 1)].focus();
    };

    const showsLoading = loading && run === null;
    const hasSteps = ordered.length > 0;

    return (
        <TimelineContext.Provider value={context}>
            <div
                data-slot="run-timeline"
                aria-busy={showsLoading || undefined}
                className={cn('flex min-h-0 min-w-0 flex-col gap-3 text-sm', className)}
            >
                {run !== null && hasSteps ? <Summary run={run} /> : null}
                {error ? (
                    <Alert variant="destructive">
                        <CircleAlertIcon aria-hidden="true" />
                        <AlertTitle>The run could not be loaded</AlertTitle>
                        <div className="col-start-2 flex flex-col items-start gap-2 text-foreground [overflow-wrap:anywhere]">
                            <p>{error}</p>
                            {onReload ? (
                                <Button variant="outline" size="sm" onClick={onReload}>
                                    Try again
                                </Button>
                            ) : null}
                        </div>
                    </Alert>
                ) : null}
                {showsLoading ? <Loading /> : null}
                {run !== null && hasSteps ? (
                    <div data-slot="run-timeline-scroller" className="min-h-0 flex-1 overflow-y-auto p-1">
                        <ol role="list" aria-label={label ?? run.name} onKeyDown={onKeyDown} className="flex flex-col">
                            {ordered.map((step, index) => (
                                <StepItem
                                    key={step.id}
                                    step={step}
                                    depth={1}
                                    passed={index < ordered.length - 1 || ended ? passed[index] : null}
                                    expanded={openTops.has(step.id) ? open.expanded : NOTHING}
                                    selectedId={selectedTop === step.id ? currentSelectedId : null}
                                />
                            ))}
                        </ol>
                        {ended ? <End run={run} /> : null}
                    </div>
                ) : null}
                {!showsLoading && !(error && run === null) && !hasSteps ? (
                    <p className="text-sm text-muted-foreground">No steps yet.</p>
                ) : null}
                <p data-slot="run-timeline-announcer" aria-live="polite" className="sr-only">
                    {heard.text}
                </p>
            </div>
        </TimelineContext.Provider>
    );
}
