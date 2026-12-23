import { ChevronRightIcon, CircleAlertIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import { Isolated } from '../../lib/runs/isolated';
import { changedSteps, describeChanges, drawnCounts, indexTimeline, listKey, passedSteps, STEP_BUDGET } from '../../lib/runs/run-timeline';
import type { StepState, TimelineEntry, TimelineIndex } from '../../lib/runs/run-timeline';
import { useActionLatch } from '../../lib/runs/action-latch';
import { SettleLayoutContext, useSettleLayout } from '../../lib/runs/settled-click';
import { isEnded, isLive, RunStatusBadge, statusLabel } from '../../lib/runs/status';
import { dataText, plainText } from '../../lib/runs/text';
import { toMs } from '../../lib/runs/time';
import { FOLD_DEPTH, spanAt } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunStatus, RunSteer, RunTimelineStep } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { Alert, AlertTitle } from '../alert';
import { Button } from '../button';
import { Skeleton } from '../skeleton';
import {
    Duration,
    Facts,
    HistoryContext,
    Marker,
    Moment,
    MoreSteps,
    NOTHING_OPEN,
    sentTarget,
    Started,
    StepItem,
    TimelineContext,
} from './run-timeline-step';
import type { OpenKind, OpenSets, TimelineClock, TimelineContextValue } from './run-timeline-step';
import { BUTTON_FOCUS, NotTaken } from './run-tree-reason';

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
     * none), marked with or without `onSelect`. It marks one step: the one
     * the person selected when it has this id, else the run's own step with
     * it, else the first earlier attempt's. Without it, the timeline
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
     * being sent, and take no other until the host says it was not taken
     * (`answerError`), or the gate moves on to another visit or attempt, or
     * another run comes. A new run object for the same gate does not count,
     * nor does its step going on and coming back to wait, a change to
     * `error`, to the step's reason or to the question.
     */
    onAnswer?: (step: RunTimelineStep, answer: RunAnswer) => void;
    /**
     * Why the last answer sent was not taken: the host's message. Pass null as
     * you send, and the message when the send fails, so the same message
     * again counts. It is for the gate answered last: it shows in an alert of
     * its own beside that gate's step (over the timeline when the step is not
     * drawn), and lets that gate take an answer again. A value that is not
     * text, such as an `Error`, is no message.
     */
    answerError?: string | null;
    /**
     * Steers a step: Stop on a live step, Retry on a failed or stopped one.
     * The buttons show only when this is given. After a press, Retry says
     * "Retrying…" and takes no other until the host says it was not taken, or
     * the step moves on (from failed or stopped to live and back, or another
     * attempt or visit); Stop says "Stopping…" for 3 s.
     */
    onSteer?: (step: RunTimelineStep, steer: RunSteer) => void;
    /**
     * Why the last Stop or Retry was not taken: the host's message, null as
     * you send and the message when the send fails, as `answerError`. It is
     * for the step steered last: it shows beside that step, and lets its
     * Retry take a press again.
     */
    steerError?: string | null;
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
     * steps when there is no run, and over them when there is one. A value
     * that is not text, such as an `Error`, still shows the alert, with no
     * message of its own.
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
    /**
     * The keys of the steps whose sub-steps the reader opened, by hand or
     * by opening the timeline from them: past `FOLD_DEPTH`, only these stay
     * open as the run moves on.
     */
    ownSteps: ReadonlySet<string>;
    /** The keys of the steps whose earlier attempts show: apart from the sub-steps, so no id can open both. */
    attempts: ReadonlySet<string>;
    /** The steps that opened by themselves already, which a reader may since have closed. */
    opened: ReadonlySet<string>;
    /** The key of the step the timeline is drawn from, once the reader opens a deep step from there; null for the run. */
    drawnFrom: string | null;
    /** How many more of a list the reader asked to draw, past the budget, by `listKey`. */
    more: ReadonlyMap<string, number>;
    /**
     * How many times each step a retry was sent to has moved on since, by
     * key, with the steering button it last showed (see `steerGroup`), as
     * the run tree's turns: a step that goes from Retry to Stop and back
     * (failed, retried, failed again) with no new attempt or visit takes a
     * Retry again, while one that turns from failed to stopped has not
     * moved on. Only the steps retried are followed.
     */
    turns: ReadonlyMap<string, { group: SteerGroup; turn: number }>;
    /** What a screen reader was told of the last changes. */
    heard: string;
    /**
     * The changes not yet told: the states as of the last telling, and the
     * steps that changed since. The first change starts a second, and what
     * changed in it is told at its end, each step once, as it then is.
     */
    unheard: { since: ReadonlyMap<string, StepState>; changed: ReadonlySet<string> } | null;
    /** The key of the step last selected here. */
    ownSelectedKey: string | null;
};

/** How long the timeline gathers changes before it tells a screen reader of them. */
export const TELL_MS = 1_000;

/** The view of a run as it first comes: the app's `defaultExpanded` (above `FOLD_DEPTH`) and what opens by itself. */
function freshView(index: TimelineIndex | null, defaultExpanded: readonly string[] | undefined): TimelineView {
    const steps = new Set<string>();

    for (const id of defaultExpanded ?? []) {
        const entry = index?.entries.get(JSON.stringify([id]));

        if (entry !== undefined && entry.depth < FOLD_DEPTH) {
            steps.add(entry.key);
        }
    }

    index?.autoOpen.forEach((key) => steps.add(key));

    return {
        runId: index?.root.step.id ?? null,
        index,
        steps,
        ownSteps: new Set(),
        attempts: new Set(),
        opened: new Set(index?.autoOpen),
        drawnFrom: null,
        more: new Map(),
        turns: new Map(),
        heard: '',
        unheard: null,
        ownSelectedKey: null,
    };
}

/**
 * The view as the same run moves on: a branch that starts to run, wait or
 * fail opens once, and one with a step under it that newly needs a person
 * or fails opens once more, each down to `AUTO_OPEN_DEPTH`; a step now
 * `FOLD_DEPTH` levels under the run or deeper stays open only if the
 * reader opened it; what changed is gathered for a screen reader (see
 * `tell`).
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
    const said = changedSteps(before.states, index.states);
    const unheard =
        said.length === 0
            ? view.unheard
            : {
                  since: view.unheard?.since ?? before.states,
                  changed: new Set([...(view.unheard?.changed ?? []), ...said]),
              };

    const steps = changed ? new Set([...view.steps, ...newlyOpening, ...reopening]) : view.steps;
    let turns: Map<string, { group: SteerGroup; turn: number }> | null = null;

    for (const [key, was] of view.turns) {
        const group = steerGroup(index.entries.get(key)?.step.status);

        if (group !== was.group) {
            turns ??= new Map(view.turns);
            turns.set(key, { group, turn: was.turn + 1 });
        }
    }

    const isDeep = (key: string) => (index.entries.get(key)?.depth ?? 0) >= FOLD_DEPTH && !view.ownSteps.has(key);
    const kept = [...steps].some(isDeep) ? new Set([...steps].filter((key) => !isDeep(key))) : steps;

    return {
        ...view,
        index,
        steps: kept,
        opened: newlyOpening.length > 0 ? new Set([...view.opened, ...newlyOpening]) : view.opened,
        turns: turns ?? view.turns,
        unheard,
    };
}

/** Which steering button a status shows: Stop while live, Retry once failed or stopped, none otherwise. */
type SteerGroup = 'stop' | 'retry' | null;

function steerGroup(status: unknown): SteerGroup {
    if (isLive(status as RunStatus)) {
        return 'stop';
    }

    return isEnded(status as RunStatus) && status !== 'done' ? 'retry' : null;
}

/** How many of the levels over the step the timeline is drawn from are named above it. */
const LEVELS_NAMED = 3;

/** What a step is called in the row over the timeline: an earlier attempt by its number. */
const entryName = (entry: TimelineEntry) => (entry.attempt !== null ? `Attempt ${entry.attempt}` : entry.texts.name);

/**
 * The row over a timeline drawn from a deep step, as the run tree's: Back
 * to the top, how many levels lie between, and the nearest few over the
 * step, each of which draws the timeline from itself.
 */
function LevelsAbove({ index, from, openFrom }: { index: TimelineIndex; from: TimelineEntry; openFrom: (key: string | null) => void }) {
    const named: TimelineEntry[] = [];

    for (let entry = from; entry.parent !== null && named.length < LEVELS_NAMED; ) {
        entry = index.entries.get(entry.parent)!;

        if (entry.parent === null) {
            break;
        }

        named.unshift(entry);
    }

    const more = from.depth - 1 - named.length;
    const link = cn('cursor-pointer rounded-sm underline underline-offset-2 hover:text-foreground', BUTTON_FOCUS);
    const between = <ChevronRightIcon aria-hidden="true" className="size-3 shrink-0" />;

    return (
        <nav data-slot="run-timeline-levels" aria-label={`Levels above ${plainText(entryName(from))}`}>
            <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                <li>
                    <button type="button" className={link} onClick={() => openFrom(null)}>
                        Back to the top
                    </button>
                </li>
                {more > 0 ? (
                    <li data-part="more-levels" className="flex items-center gap-1.5">
                        {between}
                        {more} more {more === 1 ? 'level' : 'levels'}
                    </li>
                ) : null}
                {named.map((entry) => (
                    <li key={entry.key} className="flex min-w-0 items-center gap-1.5">
                        {between}
                        <button type="button" className={cn(link, 'max-w-48 truncate')} onClick={() => openFrom(entry.key)}>
                            <Isolated>{entryName(entry)}</Isolated>
                        </button>
                    </li>
                ))}
            </ol>
        </nav>
    );
}

/** Tells a screen reader what changed in the second just gone: each step once, as it now is. */
function tell(view: TimelineView): TimelineView {
    if (view.unheard === null || view.index === null) {
        return view;
    }

    return { ...view, heard: describeChanges(view.unheard.since, view.index.states, view.unheard.changed), unheard: null };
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
            {index.root.texts.reason ? (
                <p data-part="end-reason" className="col-start-2 mt-1 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                    <Isolated>{index.root.texts.reason}</Isolated>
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

/** The key of the step a latch's target is for (see `sentTarget`): the second of its parts. */
const targetKey = (target: string): string => (JSON.parse(target) as [unknown, string])[1];

/** Where a latch's last value went, by its step's key, with the host's message on it; null for none. */
const placedFailure = (failure: { target: string; text: string } | null) =>
    failure === null ? null : { key: targetKey(failure.target), text: failure.text };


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
 * failed, down to eight levels. It draws at most 64 levels and 2,000 steps
 * at a time: a deeper step opens the timeline from itself, and a longer
 * list says how many more it holds. A step that arrives goes where its start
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
    answerError,
    onSteer,
    steerError,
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

    const runId = view.runId;

    /* Gather what changed for a second, then tell it. */
    const telling = view.unheard !== null;

    useEffect(() => {
        if (!telling) {
            return;
        }

        const timer = setTimeout(() => setView(tell), TELL_MS);

        return () => clearTimeout(timer);
    }, [telling]);

    /*
     | What was sent, by target (see `sentTarget`), held here, not in the
     | buttons, as the run tree's is: a gate drawn again (its question or its
     | step's name changed) still waits on what was sent, and so does a Retry
     | drawn again, until the host passes a message, the step moves on, or
     | another run comes. A host's message is text: anything else, such as
     | an `Error`, is no message. Stop is held by its button, not here (see
     | `SteerButtons`): the latch only says which step a message on it is for.
     */
    const answerSaid = dataText(answerError) || null;
    /* The load error's text: an `Error` or another object is none, as with answerError. */
    const errorText = dataText(error);
    const steerSaid = dataText(steerError) || null;
    const answers = useActionLatch<RunAnswer>(answerSaid, runId);
    const steers = useActionLatch<RunSteer['type']>(steerSaid, runId);
    /* Each Stop is a target of its own, as no Stop is held. */
    const stops = useRef(0);

    const [settled, setSettled] = useState(false);
    const latest = useRef({ onSelect, onAnswer, onSteer, runId, turns: view.turns });

    useLayoutEffect(() => {
        latest.current = { onSelect, onAnswer, onSteer, runId, turns: view.turns };
    });

    useEffect(() => setSettled(true), []);

    /*
     | The guards of the buttons that answer or steer, as the run tree's (see
     | `useSettleLayout`): they measure from the viewport, after each commit
     | here while the pointer is over the timeline, and each time it changes
     | size, and take each place afresh on a scroll and as the pointer comes
     | in. So a step that grows above a button, an alert over the steps, or
     | the host's page growing above the timeline makes it wait, and a
     | scroll does not.
     */
    const root = useRef<HTMLDivElement>(null);
    const list = useRef<HTMLOListElement>(null);
    const settle = useSettleLayout(root);

    const select = useCallback((step: RunTimelineStep, key: string) => {
        setView((current) => ({ ...current, ownSelectedKey: key }));
        latest.current.onSelect?.(step);
    }, []);
    const sendAnswer = answers.send;
    const answer = useCallback(
        (gate: string, step: RunTimelineStep, given: RunAnswer) => {
            sendAnswer(gate, given, () => latest.current.onAnswer?.(step, given));
        },
        [sendAnswer],
    );
    const turns = view.turns;
    const sendSteer = steers.send;
    const steer = useCallback(
        (key: string, step: RunTimelineStep, given: RunSteer) => {
            const { runId: run, turns: now } = latest.current;
            let turn = now.get(key)?.turn ?? 0;

            if (given.type === 'stop') {
                stops.current += 1;
                turn = stops.current;
            } else if (!now.has(key)) {
                /* Follows the step retried, so its turn moves on with its steering button (see `TimelineView.turns`). */
                setView((current) =>
                    current.turns.has(key)
                        ? current
                        : { ...current, turns: new Map(current.turns).set(key, { group: steerGroup(step.status), turn: 0 }) },
                );
            }

            sendSteer(sentTarget(run, key, given.type, step, turn), given.type, () => latest.current.onSteer?.(step, given));
        },
        [sendSteer],
    );
    const retryPending = steers.pending;
    const retrying = useCallback(
        (key: string, step: RunTimelineStep) => retryPending(sentTarget(runId, key, 'retry', step, turns.get(key)?.turn ?? 0)) !== null,
        [retryPending, runId, turns],
    );
    const nameOf = useCallback((id: string) => index?.names.get(id) ?? null, [index]);
    const toggle = useCallback(
        (kind: OpenKind, key: string) =>
            setView((current) => {
                const keys = new Set(current[kind]);

                if (kind === 'attempts') {
                    return keys.delete(key) ? { ...current, attempts: keys } : { ...current, attempts: keys.add(key) };
                }

                const own = new Set(current.ownSteps);

                if (keys.delete(key)) {
                    own.delete(key);
                } else {
                    keys.add(key);
                    own.add(key);
                }

                return { ...current, steps: keys, ownSteps: own };
            }),
        [],
    );
    /** Set when the reader draws the timeline from another step: the first step drawn then takes focus, as the button pressed has gone. */
    const focusOnceDrawn = useRef(false);
    const openFrom = useCallback((key: string | null) => {
        focusOnceDrawn.current = true;
        setView((current) => {
            const entry = key === null ? undefined : current.index?.entries.get(key);

            if (entry === undefined || entry.depth === 0) {
                return { ...current, drawnFrom: null };
            }

            return {
                ...current,
                drawnFrom: entry.key,
                steps: entry.children.length > 0 ? new Set(current.steps).add(entry.key) : current.steps,
                ownSteps: entry.children.length > 0 ? new Set(current.ownSteps).add(entry.key) : current.ownSteps,
                attempts: entry.attempts.length > 0 ? new Set(current.attempts).add(entry.key) : current.attempts,
            };
        });
    }, []);
    const more = useCallback(
        (list: string) =>
            setView((current) => ({ ...current, more: new Map(current.more).set(list, (current.more.get(list) ?? 0) + STEP_BUDGET) })),
        [],
    );
    /*
     | What is drawn: the run's own steps, or the one step the reader opened
     | the timeline from, and of each open list what the budget leaves it.
     */
    const fromEntry = view.drawnFrom !== null ? index?.entries.get(view.drawnFrom) : undefined;
    const drawnFrom = fromEntry !== undefined && fromEntry.depth > 0 ? fromEntry : null;
    const base = drawnFrom === null ? 0 : drawnFrom.depth - 1;
    const tops = useMemo(() => (drawnFrom !== null ? [drawnFrom] : (index?.root.children ?? [])), [drawnFrom, index]);
    const topList = drawnFrom !== null ? listKey('from', drawnFrom.key) : listKey('steps', index?.root.key ?? '');
    const { counts: drawn, keys: drawnKeys } = useMemo(
        () => drawnCounts(tops, topList, { steps: view.steps, attempts: view.attempts }, view.more, base),
        [tops, topList, view.steps, view.attempts, view.more, base],
    );
    const topsDrawn = drawn.get(topList) ?? 0;
    const selectable = onSelect !== undefined;
    const answering = onAnswer !== undefined;
    const steering = onSteer !== undefined;
    const context = useMemo<TimelineContextValue>(
        () => ({
            clock,
            timeZone,
            hydrated,
            runId: runId ?? '',
            select: selectable ? select : undefined,
            toggle,
            openFrom,
            more,
            base,
            answer: answering ? answer : undefined,
            retrying,
            sentAnswer: answers.pending,
            answerError: placedFailure(answers.failure),
            steer: steering ? steer : undefined,
            steerCount: steers.count,
            steerError: placedFailure(steers.failure),
            nameOf,
            settled,
        }),
        [
            clock,
            timeZone,
            hydrated,
            runId,
            selectable,
            select,
            toggle,
            openFrom,
            more,
            base,
            answering,
            answer,
            retrying,
            answers.pending,
            answers.failure,
            steering,
            steer,
            steers.count,
            steers.failure,
            nameOf,
            settled,
        ],
    );

    const ended = run !== null && isEnded(run.status);
    const passed = useMemo(() => passedSteps(tops.map((top) => top.step), ended), [tops, ended]);
    const open = useMemo<OpenSets>(() => ({ steps: view.steps, attempts: view.attempts, drawn }), [view.steps, view.attempts, drawn]);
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
    /* The selected step's key: the one selected here when it has the app's id, else the first with that id. */
    const own = view.ownSelectedKey !== null ? index?.entries.get(view.ownSelectedKey) : undefined;
    const selectedKey =
        selectedId === undefined
            ? (own?.key ?? null)
            : selectedId === null
              ? null
              : own !== undefined && own.step.id === selectedId
                ? own.key
                : (index?.keys.get(selectedId) ?? null);
    const selectedTop = selectedKey !== null ? index?.entries.get(selectedKey)?.top : undefined;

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
    /* A message on nothing sent in this run, or on a step not drawn (closed in, over the budget, above where the timeline is drawn from, or gone), shows over the timeline. */
    const unplaced = (text: string | null, failure: { target: string } | null) =>
        text && (failure === null || !drawnKeys.has(targetKey(failure.target))) ? text : null;
    const answerUnplaced = unplaced(answerSaid, answers.failure);
    const steerUnplaced = unplaced(steerSaid, steers.failure);
    const listId = JSON.stringify([runId, drawnFrom?.key ?? null]);

    /* Once drawn from another step, the first step drawn takes focus: its name, or the step itself. */
    useLayoutEffect(() => {
        if (!focusOnceDrawn.current) {
            return;
        }

        focusOnceDrawn.current = false;

        const first = list.current?.querySelector<HTMLElement>(':scope > li');
        const name = first?.querySelector<HTMLElement>('[data-timeline-focus]');

        (name?.closest('[data-step-id]') === first ? name : first)?.focus();
    });

    return (
        <TimelineContext.Provider value={context}>
            <SettleLayoutContext.Provider value={settle.layout}>
                <div
                    ref={root}
                    onPointerEnter={settle.onPointerEnter}
                    onPointerLeave={settle.onPointerLeave}
                    data-slot="run-timeline"
                    aria-busy={showsLoading || undefined}
                    className={cn('flex min-h-0 min-w-0 flex-col gap-3 text-sm', className)}
                >
                    {index !== null ? <Summary index={index} /> : null}
                    {error ? (
                        /*
                         | A border style, and the icon's nudge down, of its own: the shared
                         | Alert's `border` and `translate-y-0.5` read Tailwind variables a
                         | shadow root never sets, as in #26's NotTaken.
                         */
                        <Alert variant="destructive" className="border-solid [&>svg]:[translate:0_calc(var(--spacing)*0.5)]">
                            <CircleAlertIcon aria-hidden="true" />
                            <AlertTitle>The run could not be loaded</AlertTitle>
                            <div className="col-start-2 flex flex-col items-start gap-2 text-foreground [overflow-wrap:anywhere]">
                                {errorText ? (
                                    <p>
                                        <Isolated>{errorText}</Isolated>
                                    </p>
                                ) : null}
                                {onReload ? (
                                    <Button variant="outline" size="sm" onClick={onReload}>
                                        Try again
                                    </Button>
                                ) : null}
                            </div>
                        </Alert>
                    ) : null}
                    {answerUnplaced ? <NotTaken title="The answer was not taken" text={answerUnplaced} /> : null}
                    {steerUnplaced ? <NotTaken title="The step was not steered" text={steerUnplaced} /> : null}
                    {showsLoading ? <Loading /> : null}
                    {index !== null && drawnFrom !== null ? <LevelsAbove index={index} from={drawnFrom} openFrom={openFrom} /> : null}
                    {run !== null && index !== null && hasSteps ? (
                        <div data-slot="run-timeline-scroller" className="min-h-0 flex-1 overflow-y-auto p-2">
                            <HistoryContext.Provider value={drawnFrom?.history ?? false}>
                                <ol
                                    key={listId}
                                    ref={list}
                                    role="list"
                                    aria-label={plainText(label ?? index.root.texts.name)}
                                    onKeyDown={onKeyDown}
                                    className="flex flex-col"
                                >
                                    {tops.slice(0, topsDrawn).map((top, position) => (
                                        <StepItem
                                            key={top.key}
                                            entry={top}
                                            passed={drawnFrom === null && (position < tops.length - 1 || ended) ? passed[position] : null}
                                            open={openTops.has(top.top) ? open : NOTHING_OPEN}
                                            selectedKey={selectedTop === top.top ? selectedKey : null}
                                            place={JSON.stringify([runId, drawnFrom?.key ?? null, position])}
                                        />
                                    ))}
                                </ol>
                            </HistoryContext.Provider>
                            {topsDrawn < tops.length ? (
                                <MoreSteps
                                    rest={tops.length - topsDrawn}
                                    what={['step', 'steps']}
                                    label="the run’s steps"
                                    onMore={() => more(topList)}
                                />
                            ) : null}
                            {ended && drawnFrom === null ? <End index={index} /> : null}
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
            </SettleLayoutContext.Provider>
        </TimelineContext.Provider>
    );
}
