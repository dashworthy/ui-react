import { ArrowRightIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useActionLatch } from '../../lib/runs/action-latch';
import type { ActionLatch } from '../../lib/runs/action-latch';
import { formatClockRange, formatClockTime, formatCost as formatDollars, resolveTimeZone } from '../../lib/runs/format';
import { idText, indexRelay, useRelayArrivals, useRelayRun } from '../../lib/runs/relay';
import type { RelayHandoff, RelayIndex, RelayStep } from '../../lib/runs/relay';
import { SettleLayoutContext } from '../../lib/runs/settled-click';
import type { SettleLayout } from '../../lib/runs/settled-click';
import { cutText, dataText, nodeName, plainText } from '../../lib/runs/text';
import { isMomentMs, runsToNow } from '../../lib/runs/time';
import type { RunAnswer, RunHandoff, RunMoment, RunPart, RunRelay, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import {
    FOCUS_OUTLINE,
    HandoffCard,
    handoffName,
    RelayMomentContext,
    RelayNowContext,
    RelayStepCard,
} from './handoff-relay-cards';
import { CARD_BUDGET } from './run-tree';
import { NotTaken } from './run-tree-reason';

/** What the person selected: a step, or a handoff between two. */
export type HandoffRelaySelection = { type: 'step'; step: RunPart } | { type: 'handoff'; handoff: RunHandoff };

export type HandoffRelayProps = {
    /** The relay: its steps in order, and the handoffs between them. */
    relay: RunRelay;
    /**
     * Called with a step or a handoff when the person selects its card, by a
     * click or with Enter or Space on its title. Without it, cards are not
     * selectable.
     */
    onSelect?: (selection: HandoffRelaySelection) => void;
    /**
     * The id of the selected step or handoff, for an app that holds the
     * selection (null for none), marked with or without `onSelect`. Without
     * it, the relay remembers the last card selected, until it is another
     * run.
     */
    selectedId?: string | null;
    /** The relay's accessible name; `Handoffs` by default. */
    label?: string;
    /**
     * Now, for live times: the app's clock. Without one the relay ticks on
     * the viewer's clock, each second while a step is live, and a live step
     * shows no time on a server or until the page has hydrated.
     */
    now?: RunMoment | null;
    /** Answers a step that needs a person. Approve and Reject show in its dialog only when this is given. */
    onAnswer?: (step: RunPart, answer: RunAnswer) => void;
    /**
     * Steers a step: Stop on a live step, Retry on a failed or stopped one.
     * The buttons show only when this is given.
     */
    onSteer?: (step: RunPart, steer: RunSteer) => void;
    /**
     * Why the host did not take the last answer, as #26's run tree takes
     * it: shown on the step it was for, or over the relay when nothing was
     * sent in this run. A step takes one answer until the host moves it on,
     * or sets or changes this.
     */
    answerError?: string | null;
    /** Why the host did not take the last Stop or Retry, shown and taken as `answerError` is. */
    steerError?: string | null;
    /**
     * The IANA zone the times of handoffs and steps are shown in; the
     * viewer's own by default, which is UTC on a server and until the page
     * has hydrated. A moment with no offset is read as UTC whatever this is.
     */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    className?: string;
};

const plural = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** A count as the relay writes it: `2,000`. */
const written = (amount: number) => amount.toLocaleString('en-US');

/** The most arrivals a screen reader hears at once, each cut to `ANNOUNCED_LENGTH` characters; the rest are counted. */
const ANNOUNCED = 3;
const ANNOUNCED_LENGTH = 200;

/** How long the relay gathers arrivals before it tells a screen reader of them, as the run timeline does. */
export const TELL_MS = 1_000;

/** How many cards (steps and handoffs) the relay draws at first, and how many more each "Show more" adds: #26's `CARD_BUDGET`. */
export const RELAY_CARD_BUDGET = CARD_BUDGET;

/** The card budget a relay under it draws with: `RELAY_CARD_BUDGET`, or a smaller one a test sets. Not in the entry. */
export const RelayCardBudgetContext = createContext(RELAY_CARD_BUDGET);

/** Nothing to subscribe to: a value that changes only from server to browser. */
const subscribeToNothing = () => () => undefined;

/** True outside a production build, as #26's tree reads it: a bundler writes the build's NODE_ENV in, and a page with none has no process. */
function isDevelopment(): boolean {
    try {
        return process.env.NODE_ENV !== 'production';
    } catch {
        return true;
    }
}

/** How many of the ids given twice the development warning names, as #26's does. */
const DUPLICATES_NAMED = 20;

/** The controls and the bidirectional characters, which the warning writes as escapes. */
const UNPRINTABLE = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** An id as the warning names it: quoted, a control or a bidirectional character in it written as `\u{…}`. */
function quotedId(id: string): string {
    const escaped = id
        .replace(/["\\]/g, '\\$&')
        .replace(UNPRINTABLE, (character) => `\\u{${character.codePointAt(0)!.toString(16).toUpperCase()}}`);

    return `"${escaped}"`;
}

/** The warning's sentence for the ids of one kind given twice: the first 20, and how many more. */
function duplicatesSaid(ids: readonly string[], kind: 'step' | 'handoff'): string {
    const named = ids.slice(0, DUPLICATES_NAMED).map(quotedId);
    const more = ids.length - named.length;

    return `${named.join(', ')}${more > 0 ? `, and ${more} more,` : ''} ${ids.length === 1 ? 'is the id' : 'are ids'} of more than one ${kind}.`;
}

/** The bar over the relay: how many steps and handoffs, how many items passed on, and how many were lost. */
function Summary({ counts }: { counts: RelayIndex['counts'] }) {
    const parts = [
        plural(counts.steps, 'step', 'steps'),
        plural(counts.handoffs, 'handoff', 'handoffs'),
        counts.items > 0 ? `${plural(counts.items, 'item', 'items')} passed on` : null,
    ].filter((part): part is string => part !== null);

    return (
        <p data-slot="handoff-relay-summary" className="text-sm">
            {parts.join(' · ')}
            {counts.lost > 0 ? (
                <>
                    {' · '}
                    <span data-part="lost" className="font-medium text-destructive-foreground">
                        {counts.lost} lost
                    </span>
                </>
            ) : null}
        </p>
    );
}

/** The sides of a scrolling box there is more on, out of view. */
type Edges = { left: boolean; right: boolean };

/**
 * Which sides of `box` there is more on: measured when it mounts, when it
 * scrolls, when it or its content changes size, and whenever `content`
 * changes. A pixel of slack keeps a rounding error from showing a fade.
 */
function useScrollEdges(content: unknown): { ref: (element: HTMLDivElement | null) => void; edges: Edges } {
    const [box, setBox] = useState<HTMLDivElement | null>(null);
    const [edges, setEdges] = useState<Edges>({ left: false, right: false });
    const measure = useCallback(() => {
        if (!box) {
            return;
        }

        const left = box.scrollLeft > 1;
        const right = box.scrollWidth - box.clientWidth - box.scrollLeft > 1;

        setEdges((current) => (current.left === left && current.right === right ? current : { left, right }));
    }, [box]);

    useLayoutEffect(measure, [measure, content]);

    useEffect(() => {
        if (!box) {
            return;
        }

        const observer = new ResizeObserver(measure);

        observer.observe(box);
        [...box.children].forEach((child) => observer.observe(child));
        box.addEventListener('scroll', measure, { passive: true });

        return () => {
            observer.disconnect();
            box.removeEventListener('scroll', measure);
        };
    }, [box, measure]);

    return { ref: setBox, edges };
}

/** A fade at one side of the relay's region, where there is more to scroll to. */
function MoreFade({ side }: { side: 'left' | 'right' }) {
    return (
        <span
            aria-hidden="true"
            data-part="more"
            data-side={side}
            className={cn(
                'pointer-events-none absolute inset-y-0 w-10 from-background to-transparent',
                side === 'left' ? 'left-0 bg-gradient-to-r' : 'right-0 bg-gradient-to-l',
            )}
        />
    );
}

/** The arrow from one step to the next, through the gap that holds the handoffs between them. */
function Arrow({ lit }: { lit: boolean }) {
    return (
        <span
            data-part="arrow"
            data-lit={lit || undefined}
            className={cn(
                'flex h-6 shrink-0 items-center text-muted-foreground',
                lit && 'text-info-line motion-safe:animate-lit-pulse',
            )}
        >
            <ArrowRightIcon aria-hidden="true" className="size-4 rotate-90 @2xl:rotate-0" />
        </span>
    );
}

/** The day a moment falls on in `zone`, to tell when "today" has moved on: one formatter per zone. */
const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function dayOf(ms: number, zone: string | undefined): string {
    const key = zone ?? '';
    let formatter = dayFormatters.get(key);

    if (formatter === undefined) {
        const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' };

        try {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: zone });
        } catch {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
        }

        dayFormatters.set(key, formatter);
    }

    return isMomentMs(ms) ? formatter.format(ms) : '';
}

/**
 * The relay's clock: now, which only a live step's time reads, and how a
 * moment is written, its date too when it is not today, which changes once
 * a day. It ticks here, so a tick draws nothing above it: the relay's
 * cards come in as `children`, made by the relay, and React keeps them.
 */
function RelayClock({
    live,
    clock,
    zone,
    children,
}: {
    live: boolean;
    clock: RunMoment | null | undefined;
    zone: string | undefined;
    children: ReactNode;
}) {
    const now = useNow(live, clock);
    const day = now === null ? null : dayOf(now, zone);
    const [today, setToday] = useState<{ day: string | null; zone: string | undefined; at: number | null }>(() => ({
        day,
        zone,
        at: now,
    }));
    let current = today;

    if (current.day !== day || current.zone !== zone) {
        current = { day, zone, at: now };
        setToday(current);
    }

    const moment = useMemo(() => {
        const { at, zone: written } = current;

        return at === null
            ? (ms: number) => formatClockTime(ms, written)
            : (ms: number) => formatClockRange(ms, at, written)[0];
    }, [current]);

    return (
        <RelayNowContext.Provider value={now}>
            <RelayMomentContext.Provider value={moment}>{children}</RelayMomentContext.Provider>
        </RelayNowContext.Provider>
    );
}

/**
 * What a screen reader hears of the handoffs that arrive: those of each
 * second, told at its end (see `TELL_MS`), as they then are. The first
 * three, each cut to 200 characters and without bidirectional controls,
 * then how many more. Another run starts again.
 */
function useAnnouncer(index: RelayIndex, run: number, fresh: readonly string[], nameOf: (id: string | null) => string | null) {
    const [heard, setHeard] = useState('');
    const pending = useRef<string[]>([]);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const latest = useRef({ index, nameOf });

    useLayoutEffect(() => {
        latest.current = { index, nameOf };
    });

    useEffect(() => {
        clearTimeout(timer.current);
        timer.current = undefined;
        pending.current = [];
        setHeard('');
    }, [run]);

    useEffect(() => {
        if (fresh.length === 0) {
            return;
        }

        pending.current = pending.current.concat(fresh);

        if (timer.current !== undefined) {
            return;
        }

        timer.current = setTimeout(() => {
            timer.current = undefined;

            const { index: now, nameOf: name } = latest.current;
            const arrived = [...new Set(pending.current)].flatMap((key) => now.byKey.get(key) ?? []);
            const said = arrived.slice(0, ANNOUNCED).map(({ handoff, from, to }) => {
                const text = dataText(handoff.text);

                return cutText(plainText(`${handoffName(name(from), name(to))}${text ? `: ${text}` : ''}.`), ANNOUNCED_LENGTH);
            });
            const more = arrived.length - ANNOUNCED;

            pending.current = [];
            setHeard([...said, ...(more > 0 ? [`And ${more} more.`] : [])].join(' '));
        }, TELL_MS);
    }, [fresh]);

    useEffect(() => () => clearTimeout(timer.current), []);

    return heard;
}

/**
 * What a press is sent to, for the latch: the step, what was sent, its
 * attempt and visit, and how often it has moved on since (its turn), as
 * #26's tree targets its nodes. Another attempt, another visit or a step
 * that has moved on is another target, with nothing sent.
 */
function targetOf(step: RunPart, stepId: string, sent: string, turn: number): string {
    const ordinal = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 1);

    return JSON.stringify([stepId, sent, ordinal(step.attempt), ordinal(step.visit), turn]);
}

function targetId(target: string): string {
    return (JSON.parse(target) as [string])[0];
}

/**
 * How often each step sent to has moved on (its status changed), from the
 * first press on it, for the latch's targets, afresh for another run: a
 * gate that waits again after the host answered it is a new target. As
 * #26's tree counts its own, which it keeps inside run-tree.tsx.
 */
function useTurns(index: RelayIndex, run: string): { turnOf: (id: string) => number; note: (step: RunPart, id: string) => number } {
    type Turns = { run: string; of: ReadonlyMap<string, { status: unknown; turn: number }> };

    const [stored, setTurns] = useState<Turns>(() => ({ run, of: new Map() }));
    let turns = stored;

    if (turns.run !== run) {
        turns = { run, of: new Map() };
        setTurns(turns);
    } else {
        let of: Map<string, { status: unknown; turn: number }> | null = null;

        for (const [id, was] of turns.of) {
            const position = index.positions.get(id);
            const status = position === undefined ? undefined : index.steps[position].step.status;

            if (status !== was.status) {
                of ??= new Map(turns.of);
                of.set(id, { status, turn: was.turn + 1 });
            }
        }

        if (of !== null) {
            turns = { run, of };
            setTurns(turns);
        }
    }

    const latest = useRef(turns);

    useLayoutEffect(() => {
        latest.current = turns;
    });

    const note = useCallback((step: RunPart, id: string) => {
        const was = latest.current.of.get(id);

        if (was !== undefined) {
            return was.turn;
        }

        const next = { ...latest.current, of: new Map(latest.current.of).set(id, { status: step.status, turn: 0 }) };

        latest.current = next;
        setTurns(next);

        return 0;
    }, []);
    const of = turns.of;
    const turnOf = useCallback((id: string) => of.get(id)?.turn ?? 0, [of]);

    return { turnOf, note };
}

function failureOf(latch: Pick<ActionLatch<unknown>, 'failure'>): { id: string; text: string } | null {
    return latch.failure === null ? null : { id: targetId(latch.failure.target), text: latch.failure.text };
}

/**
 * The layout the relay's guards measure their buttons from: its own box,
 * checked after each commit, when it or its list changes size, and when
 * it scrolls, so a card that grows beside a button, or an alert over the
 * relay, makes it wait again. As #26's tree gives its guards one.
 */
function useSettleLayout(frame: { current: HTMLElement | null }, scroller: { current: HTMLElement | null }): SettleLayout {
    const [layout] = useState(() => {
        const checks = new Set<() => void>();
        const value: SettleLayout = {
            watch: (check) => {
                checks.add(check);

                return () => {
                    checks.delete(check);
                };
            },
            origin: () => frame.current,
        };

        return { value, run: () => checks.forEach((check) => check()) };
    });

    useLayoutEffect(() => layout.run());
    useEffect(() => {
        const along = scroller.current;
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => layout.run());
        let pending = 0;
        const onScroll = () => {
            if (pending === 0) {
                pending = requestAnimationFrame(() => {
                    pending = 0;
                    layout.run();
                });
            }
        };

        for (const part of [frame.current, along?.firstElementChild ?? null]) {
            if (part !== null) {
                observer?.observe(part);
            }
        }

        along?.addEventListener('scroll', onScroll, { passive: true });

        return () => {
            observer?.disconnect();
            along?.removeEventListener('scroll', onScroll);
            cancelAnimationFrame(pending);
        };
    }, [layout, frame, scroller]);

    return layout.value;
}

/** A row of the relay, in reading order: a gap's handoffs, a step, or the handoffs that name no step. */
type Row =
    | { kind: 'gap'; key: string; position: number; handoffs: readonly RelayHandoff[] }
    | { kind: 'step'; key: string; position: number; entry: RelayStep }
    | { kind: 'unknown'; key: string; handoffs: readonly RelayHandoff[] };

/**
 * The relay's rows, keyed by the steps' ids: a step by its own, and a gap
 * by the ids of the steps either side of it, so a step put first, or one
 * gone from the front of a windowed relay, remounts nothing after it.
 */
function rowsOf(index: RelayIndex): Row[] {
    const { steps, gaps } = index;
    const gapKey = (position: number) =>
        `gap:${JSON.stringify([steps[position - 1]?.id ?? null, steps[position]?.id ?? null])}`;
    const rows: Row[] = [{ kind: 'gap', key: gapKey(0), position: 0, handoffs: gaps[0] }];

    steps.forEach((entry, position) => {
        rows.push({ kind: 'step', key: `step:${entry.id}`, position, entry });
        rows.push({ kind: 'gap', key: gapKey(position + 1), position: position + 1, handoffs: gaps[position + 1] });
    });

    if (index.unknown.length > 0) {
        rows.push({ kind: 'unknown', key: 'unknown', handoffs: index.unknown });
    }

    return rows;
}

/**
 * A run as a relay: a column for each step, in order, and between two steps
 * a card for each handoff the first gave, naming where it came from and went
 * to and listing what it passed on as files, sources, facts, decisions and
 * notes, any item lost struck through with its reason. A handoff that
 * arrives lights up for a moment. In a narrow box the steps stack, each
 * above its handoffs; in a wide one they sit side by side and the relay
 * scrolls sideways in its own region.
 *
 * The relay is read once (see `indexRelay`): entries that are not objects
 * are left out, and each id keeps its first step or handoff. It draws at
 * most 2,000 cards at first, and 2,000 more on each "Show more". A tick
 * draws only the live steps' times.
 *
 * A server's clock and zone are not the viewer's: without `now`, a live
 * step shows no time, and without `timeZone` the times are written in UTC,
 * until the page has hydrated. Then the viewer's clock and zone take over.
 */
export function HandoffRelay({
    relay,
    onSelect,
    selectedId,
    label = 'Handoffs',
    now: clock,
    onAnswer,
    onSteer,
    answerError,
    steerError,
    timeZone,
    formatCost = formatDollars,
    className,
}: HandoffRelayProps) {
    const budget = useContext(RelayCardBudgetContext);
    const index = useMemo(() => indexRelay(relay), [relay]);
    const run = useRelayRun(index);
    const live = useMemo(() => index.steps.some(({ step }) => runsToNow(step)), [index]);
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolved = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /** The zone times are written in: the one given, else UTC until the page has hydrated, then the viewer's. */
    const zone = resolved ?? (hydrated ? undefined : 'UTC');
    const scroller = useScrollEdges(index);
    const region = useRef<HTMLDivElement | null>(null);
    const regionRef = useCallback(
        (element: HTMLDivElement | null) => {
            region.current = element;
            scroller.ref(element);
        },
        [scroller.ref],
    );
    const names = useMemo(() => new Map(index.steps.map(({ id, step }) => [id, nodeName(step)] as const)), [index]);
    const warned = useRef('');

    /*
     | A development warning, once for each set of ids given twice, by #26's
     | rules: it names the first 20, its controls written as escapes, and
     | counts the rest. A production build does none of this work.
     */
    useEffect(() => {
        const { steps, handoffs } = index.duplicates;

        if ((steps.length === 0 && handoffs.length === 0) || !isDevelopment()) {
            return;
        }

        const [stepIds, handoffIds] = [[...new Set(steps)], [...new Set(handoffs)]];
        const key = JSON.stringify([stepIds, handoffIds]);

        if (key === warned.current) {
            return;
        }

        warned.current = key;
        console.warn(
            [
                'HandoffRelay:',
                stepIds.length > 0 ? duplicatesSaid(stepIds, 'step') : null,
                handoffIds.length > 0 ? duplicatesSaid(handoffIds, 'handoff') : null,
                'Each id keeps its first; the later ones are left out.',
            ]
                .filter(Boolean)
                .join(' '),
        );
    }, [index]);
    const nameOf = useCallback((id: string | null) => (id === null ? null : (names.get(id) ?? null)), [names]);
    const arrivals = useRelayArrivals(index, run);
    const heard = useAnnouncer(index, run, arrivals.fresh, nameOf);
    /* What the person selected and how many cards are shown hold for one run: another starts afresh. */
    const [own, setOwn] = useState<{ run: number; key: string | null }>({ run, key: null });
    const ownSelected = own.run === run ? own.key : null;
    const [shown, setShown] = useState<{ run: number; cards: number; focus: number | null; said: string }>({
        run,
        cards: budget,
        focus: null,
        said: '',
    });
    const shownCards = shown.run === run ? shown.cards : budget;
    const latest = useRef({ index, run, onSelect, onAnswer, onSteer });

    useLayoutEffect(() => {
        latest.current = { index, run, onSelect, onAnswer, onSteer };
    });

    /* Stable calls, so a memoised card draws again only when its own data does. */
    const selectKey = useCallback((key: string) => {
        const { index: now, run: current, onSelect: select } = latest.current;

        setOwn({ run: current, key });

        if (key.startsWith('step:')) {
            const position = now.positions.get(key.slice('step:'.length));

            if (position !== undefined) {
                select?.({ type: 'step', step: now.steps[position].step });
            }
        } else {
            const entry = now.byKey.get(key.slice('handoff:'.length));

            if (entry !== undefined) {
                select?.({ type: 'handoff', handoff: entry.handoff });
            }
        }
    }, []);
    /*
     | A step takes one answer, and one Stop or Retry, until the host moves
     | it on or says it was not taken (#26's latch), afresh in another run.
     */
    const runKey = index.id ?? `run:${run}`;
    const answers = useActionLatch<RunAnswer>(answerError, runKey);
    const steers = useActionLatch<RunSteer['type']>(steerError, runKey);
    const { turnOf, note } = useTurns(index, runKey);
    const sendAnswer = answers.send;
    const sendSteer = steers.send;
    const answer = useCallback(
        (step: RunPart, given: RunAnswer) => {
            const id = idText(step.id) ?? '';

            sendAnswer(targetOf(step, id, 'answer', note(step, id)), given, () => latest.current.onAnswer?.(step, given));
        },
        [sendAnswer, note],
    );
    const steer = useCallback(
        (step: RunPart, given: RunSteer) => {
            const id = idText(step.id) ?? '';

            sendSteer(targetOf(step, id, given.type, note(step, id)), given.type, () => latest.current.onSteer?.(step, given));
        },
        [sendSteer, note],
    );
    const answerFailure = failureOf(answers);
    const steerFailure = failureOf(steers);
    /** A message the host sent with no step in this run to show it on: shown over the relay. */
    const unplaced = (text: string | null | undefined, placed: { id: string } | null) =>
        text && (placed === null || !index.positions.has(placed.id)) ? text : null;
    const answerUnplaced = unplaced(answerError, answerFailure);
    const steerUnplaced = unplaced(steerError, steerFailure);
    const frame = useRef<HTMLDivElement>(null);
    const layout = useSettleLayout(frame, region);

    /**
     * Gives focus back to a step when an answer or a steer moves it on and
     * the button pressed goes: to its title when cards are selectable, else
     * to the relay's region.
     */
    const handBack = useCallback((id: string) => {
        const item = [...(region.current?.querySelectorAll<HTMLElement>('[data-part="step"]') ?? [])].find(
            (element) => element.dataset.stepId === id,
        );

        (item?.querySelector<HTMLElement>('[data-relay-focus]') ?? region.current)?.focus();
    }, []);

    /* "Show more" moves focus to the first card it shows. */
    useLayoutEffect(() => {
        if (shown.focus === null || shown.run !== run) {
            return;
        }

        region.current?.querySelector<HTMLElement>(`[data-card="${shown.focus}"]`)?.focus();
        setShown((current) => ({ ...current, focus: null }));
    }, [shown, run]);

    const rows = useMemo(() => rowsOf(index), [index]);

    /** A step or handoff the app names by id; one with no id is never the app's. */
    const isSelected = (key: string, id: string | null) =>
        selectedId !== undefined ? id !== null && id === selectedId : ownSelected === key;
    const select = onSelect ? selectKey : undefined;

    /** The arrow keys move between the cards' titles, in reading order; Home and End go to the ends. */
    const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
        const target = event.target as HTMLElement;

        if (!target.hasAttribute('data-relay-focus')) {
            return;
        }

        const titles = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-relay-focus]')];
        const at = titles.indexOf(target);
        const next = {
            ArrowRight: at + 1,
            ArrowDown: at + 1,
            ArrowLeft: at - 1,
            ArrowUp: at - 1,
            Home: 0,
            End: titles.length - 1,
        }[event.key];

        if (next === undefined) {
            return;
        }

        event.preventDefault();
        titles[Math.min(Math.max(next, 0), titles.length - 1)].focus();
    };

    const total = index.counts.steps + index.counts.handoffs;
    let card = 0;

    const handoffCards = (handoffs: readonly RelayHandoff[]) =>
        handoffs.slice(0, Math.max(0, shownCards - card)).map((entry) => {
            const key = `handoff:${entry.key}`;
            const selected = isSelected(key, idText(entry.handoff.id));
            const number = card;

            card += 1;

            return (
                <li key={entry.key} aria-current={selected ? 'true' : undefined}>
                    <HandoffCard
                        entry={entry}
                        fromName={nameOf(entry.from)}
                        toName={nameOf(entry.to)}
                        cardNumber={number}
                        selectKey={key}
                        onSelectKey={select}
                        selected={selected}
                        lit={arrivals.lit.has(entry.key)}
                    />
                </li>
            );
        });

    const drawn: ReactNode[] = [];

    for (const row of rows) {
        if (card >= shownCards) {
            break;
        }

        if (row.kind === 'step') {
            const { entry, position } = row;
            const key = row.key;
            const selected = isSelected(key, entry.id);
            const number = card;
            const turn = turnOf(entry.id);

            card += 1;
            drawn.push(
                <li
                    key={key}
                    data-part="step"
                    data-step-id={entry.id}
                    aria-current={selected ? 'true' : undefined}
                    className="flex @2xl:w-60 @2xl:shrink-0"
                >
                    <RelayStepCard
                        step={entry.step}
                        stepId={entry.id}
                        position={position + 1}
                        count={index.counts.steps}
                        cardNumber={number}
                        timeZone={zone}
                        formatCost={formatCost}
                        selectKey={key}
                        onSelectKey={select}
                        selected={selected}
                        onAnswer={onAnswer ? answer : undefined}
                        onSteer={onSteer ? steer : undefined}
                        onHandBack={handBack}
                        runKey={runKey}
                        place={JSON.stringify([runKey, number])}
                        sentAnswer={answers.pending(targetOf(entry.step, entry.id, 'answer', turn))}
                        retrying={steers.pending(targetOf(entry.step, entry.id, 'retry', turn)) !== null}
                        failures={steers.count}
                        answerNotTaken={answerFailure?.id === entry.id ? answerFailure.text : null}
                        steerNotTaken={steerFailure?.id === entry.id ? steerFailure.text : null}
                    />
                </li>,
            );
        } else if (row.kind === 'gap') {
            if (row.handoffs.length === 0) {
                // Between two steps an empty gap is the arrow alone; before the first or after the last, nothing.
                if (row.position > 0 && row.position < index.steps.length) {
                    drawn.push(
                        <li key={row.key} data-part="gap" aria-hidden="true" className="flex justify-center px-2 py-1 @2xl:pt-9">
                            <Arrow lit={false} />
                        </li>,
                    );
                }

                continue;
            }

            const lit = row.handoffs.some((entry) => arrivals.lit.has(entry.key));

            drawn.push(
                <li
                    key={row.key}
                    data-part="gap"
                    className="flex flex-col items-center gap-2 px-2 pt-1 pb-3 @2xl:w-64 @2xl:shrink-0 @2xl:pt-9 @2xl:pb-0"
                >
                    <Arrow lit={lit} />
                    <ul className="flex w-full flex-col gap-2">{handoffCards(row.handoffs)}</ul>
                </li>,
            );
        } else {
            drawn.push(
                <li
                    key={row.key}
                    data-part="unknown"
                    className="flex flex-col gap-2 px-2 pt-1 pb-3 @2xl:w-64 @2xl:shrink-0 @2xl:pb-0"
                >
                    <p
                        data-slot="handoff-relay-unknown"
                        className="rounded-lg border border-dashed p-3 text-sm font-medium text-muted-foreground"
                    >
                        Unknown step
                    </p>
                    <ul className="flex w-full flex-col gap-2">{handoffCards(row.handoffs)}</ul>
                </li>,
            );
        }
    }

    const hidden = total - Math.min(total, shownCards);
    const showMore = () => {
        const added = Math.min(budget, hidden);

        setShown({
            run,
            cards: shownCards + budget,
            focus: shownCards,
            said: `Showing ${written(added)} more cards, ${written(shownCards + 1)} to ${written(shownCards + added)} of ${written(total)}.`,
        });
    };

    return (
        <SettleLayoutContext.Provider value={layout}>
            <div ref={frame} data-slot="handoff-relay" className={cn('@container flex min-w-0 flex-col gap-3', className)}>
                {index.empty ? null : <Summary counts={index.counts} />}
                {answerUnplaced ? <NotTaken title="The answer was not taken" text={answerUnplaced} /> : null}
                {steerUnplaced ? <NotTaken title="The step was not steered" text={steerUnplaced} /> : null}
                <div className="relative min-w-0">
                    <div
                        ref={regionRef}
                        role="region"
                        aria-label={label}
                        tabIndex={0}
                        className={cn('relative overflow-x-auto rounded-md pb-4', FOCUS_OUTLINE)}
                    >
                        <RelayClock live={live} clock={clock} zone={zone}>
                            <ol
                                onKeyDown={onKeyDown}
                                className="flex flex-col items-stretch p-1 @2xl:w-max @2xl:min-w-full @2xl:flex-row @2xl:items-start"
                            >
                                {drawn}
                            </ol>
                        </RelayClock>
                        {hidden > 0 ? (
                            <button
                                type="button"
                                data-part="show-more"
                                onClick={showMore}
                                className={cn(
                                    'mt-2 ml-1 cursor-pointer rounded-sm text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground',
                                    FOCUS_OUTLINE,
                                )}
                            >
                                Show {written(Math.min(budget, hidden))} more of {written(hidden)}
                            </button>
                        ) : null}
                        {index.empty ? <p className="mt-3 text-sm text-muted-foreground">No steps yet.</p> : null}
                    </div>
                    {scroller.edges.left ? <MoreFade side="left" /> : null}
                    {scroller.edges.right ? <MoreFade side="right" /> : null}
                </div>
                <p data-slot="handoff-relay-announcer" aria-live="polite" className="sr-only">
                    {heard}
                </p>
                <p data-slot="handoff-relay-shown" aria-live="polite" className="sr-only">
                    {shown.run === run ? shown.said : ''}
                </p>
            </div>
        </SettleLayoutContext.Provider>
    );
}
