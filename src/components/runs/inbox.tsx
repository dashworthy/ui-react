import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useActionLatch } from '../../lib/runs/action-latch';
import type { ActionLatch } from '../../lib/runs/action-latch';
import { formatClockRange, formatClockTime, resolveTimeZone } from '../../lib/runs/format';
import { arrivalText, cleanInbox, INBOX_COLUMNS, inboxArrivals, inboxLive, shareBudget } from '../../lib/runs/inbox';
import type { CleanInbox, InboxColumnId, InboxEntry } from '../../lib/runs/inbox';
import { SettleLayoutContext, useSettleLayout } from '../../lib/runs/settled-click';
import { isMomentMs, toMs } from '../../lib/runs/time';
import type { RunAnswer, RunMoment, RunNode, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { isDevelopment, nameIds } from '../../lib/runs/warnings';
import { cn } from '../../lib/utils';
import { dataText } from '../../lib/runs/text';
import { InboxCard, InboxMomentContext, InboxNowContext } from './inbox-card';
import { CARD_BUDGET } from './run-tree';
import { BUTTON_FOCUS, NotTaken } from './run-tree-reason';

/** How the inbox lays its columns out: side by side as a board (stacked in a narrow box), or one under another as a list. */
export type RunInboxLayout = 'board' | 'list';

export type RunInboxProps = {
    /**
     * The runs, each a `RunNode`: in flight, waiting on a person, or ended.
     * Each goes in its status's column, in the order given. Ids are meant to
     * be unique: the first run of an id is drawn, and a later one is left
     * out, as is an entry that is not an object with an id.
     */
    runs: readonly RunNode[];
    /** Side by side as a board, the default, or one column under another as a list. */
    layout?: RunInboxLayout;
    /**
     * Called with the layout the person picks. Board and List show over the
     * inbox only when this is given; the app holds the layout and passes it
     * back as `layout`.
     */
    onLayoutChange?: (layout: RunInboxLayout) => void;
    /** Opens a run, such as its page. Each card's Open shows only when this is given. */
    onOpen?: (run: RunNode) => void;
    /**
     * Answers a run that waits on a person. Approve and Reject show under
     * what it asks only when this is given. A run takes one answer: a
     * pointer's click counts once the buttons have stood half a second where
     * they are, and after a press they say what is being sent and take no
     * other until the app passes a new `answerError`, or the run moves on
     * (its status changes, or it asks a new question: keep `reason` the same while one gate waits).
     */
    onAnswer?: (run: RunNode, answer: RunAnswer) => void;
    /**
     * Why the last answer sent was not taken: the host's message, shown on
     * the run it was for, or over the inbox when that run is not drawn or
     * nothing was sent. Pass null as you send, and the message when the send
     * fails, so the same message again counts. A value set or changed after
     * a press lets that run take an answer again.
     */
    answerError?: string | null;
    /**
     * Steers a run: Stop while it is live, Retry once it has failed or
     * stopped. The buttons show only when this is given. After a press, Stop
     * says "Stopping…" for 3 s, then takes a press again; Retry says
     * "Retrying…" and sends nothing more until the app passes a new
     * `steerError`, or the run moves on.
     */
    onSteer?: (run: RunNode, steer: RunSteer) => void;
    /** Why the last Stop or Retry was not taken, shown and taken as `answerError` is. */
    steerError?: string | null;
    /** The inbox's accessible name; `Inbox` by default. */
    label?: string;
    /**
     * Now, for live times: the app's clock (its server's time, or a fixed
     * moment). Without one the inbox ticks on the viewer's clock, each second
     * while a run is live, and a live run shows no time on a server or until
     * the page has hydrated.
     */
    now?: RunMoment | null;
    /**
     * The IANA zone a run's start and end, and its steps' times, are shown
     * in; the viewer's own by default, which is UTC on a server and until the
     * page has hydrated. A moment with no offset is read as UTC whatever
     * this is.
     */
    timeZone?: string;
    className?: string;
};

/** How many cards the inbox draws at first, shared out between its columns, and how many more each column's "Show more" adds: #26's `CARD_BUDGET`. */
export const INBOX_CARD_BUDGET = CARD_BUDGET;

/** The card budget an inbox under it draws with: `INBOX_CARD_BUDGET`, or a smaller one a test sets. Not in the entry. */
export const InboxCardBudgetContext = createContext(INBOX_CARD_BUDGET);

/** How long the inbox gathers runs that came to need a person or ended before it tells a screen reader of them, as the other run views do. */
export const TELL_MS = 1_000;

/** The most runs a screen reader hears of at once; the rest are counted. */
const ANNOUNCED = 3;

/** A column's words when it holds nothing. */
const EMPTY: Record<InboxColumnId, string> = {
    running: 'Nothing running.',
    'needs-person': 'Nothing needs you.',
    ended: 'Nothing has ended.',
};

/** A count as the inbox writes it: `2,000`. */
const written = (amount: number) => amount.toLocaleString('en-US');

const runs = (amount: number) => `${written(amount)} ${amount === 1 ? 'run' : 'runs'}`;

/** Nothing to subscribe to: a value that changes only from server to browser. */
const subscribeToNothing = () => () => undefined;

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
 * The inbox's clock: now, which only a live run's time reads, and how a
 * step's moment is written, its date too when it is not today, which
 * changes once a day. It ticks here, so a tick draws nothing above it: the
 * inbox's cards come in as `children`, made by the inbox, and React keeps
 * them.
 */
function InboxClock({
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

        return at === null ? (ms: number) => formatClockTime(ms, written) : (ms: number) => formatClockRange(ms, at, written)[0];
    }, [current]);

    return (
        <InboxNowContext.Provider value={now}>
            <InboxMomentContext.Provider value={moment}>{children}</InboxMomentContext.Provider>
        </InboxNowContext.Provider>
    );
}

/**
 * What a screen reader hears of the runs that came to need a person, or
 * ended: those of each second, told at its end (see `TELL_MS`), each as it
 * then is, a run that has moved on again by then left out. The first three,
 * then how many more. The runs the inbox first draws are not news, nor are
 * those of the first runs after an inbox drawn empty (while loading). The
 * same words told twice in a row are told again.
 */
function useAnnouncer(inbox: CleanInbox): string {
    const [heard, setHeard] = useState('');
    const known = useRef<Map<string, unknown> | null>(null);
    const pending = useRef<string[]>([]);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const latest = useRef(inbox);

    useLayoutEffect(() => {
        latest.current = inbox;
    });

    useEffect(() => {
        const statuses = new Map<string, unknown>(inbox.entries.map(({ key, run }) => [key, run.status]));
        const before = known.current;

        if (before === null) {
            known.current = inbox.entries.length > 0 ? statuses : null;

            return;
        }

        /* An inbox drawn empty (a host reloading) keeps what it knew, so the same runs again are no news. */
        if (inbox.entries.length === 0) {
            return;
        }

        known.current = statuses;

        const arrived = inboxArrivals(before, inbox.entries);

        if (arrived.length === 0) {
            return;
        }

        pending.current = pending.current.concat(arrived.map(({ key }) => key));

        if (timer.current !== undefined) {
            return;
        }

        timer.current = setTimeout(() => {
            timer.current = undefined;

            const keys = new Set(pending.current);
            const told = inboxArrivals(new Map(), latest.current.entries.filter(({ key }) => keys.has(key)));
            const said = told.slice(0, ANNOUNCED).map(({ run }) => arrivalText(run));
            const more = told.length - ANNOUNCED;

            pending.current = [];

            if (said.length > 0) {
                const text = [...said, ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');

                /* The same words again change the region too, by a no-break space at the end, so a screen reader hears them again. */
                setHeard((current) => (current === text ? `${text}\u00A0` : text));
            }
        }, TELL_MS);
    }, [inbox]);

    useEffect(() => () => clearTimeout(timer.current), []);

    return heard;
}

/**
 * What a press is sent to, for the latch: the run, what was sent, its
 * attempt and visit, and `turn`, how often it has moved on since the first
 * press on it (see `useTurns`), or for Stop the press itself, as no Stop is
 * held. Another attempt, another visit or a run that has moved on is
 * another target, with nothing sent. JSON of ids, words and numbers only.
 */
function targetOf(run: RunNode, key: string, sent: string, turn: number): string {
    const ordinal = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 1);

    return JSON.stringify([key, sent, ordinal(run.attempt), ordinal(run.visit), turn]);
}

function targetKey(target: string): string {
    return (JSON.parse(target) as [string])[0];
}

function failureOf(latch: Pick<ActionLatch<unknown>, 'failure'>): { key: string; text: string } | null {
    return latch.failure === null ? null : { key: targetKey(latch.failure.target), text: latch.failure.text };
}

type Turns = ReadonlyMap<string, { status: unknown; asks: string; turn: number }>;

/**
 * How often each run sent to has moved on (its status or its question changed), from the
 * first press on it, for the latch's targets: a run that waits on a person
 * again after the host took an answer is a new target, and so is one that
 * failed again after a retry. Only runs sent to are followed, and a run
 * gone from the inbox is forgotten.
 */
function useTurns(inbox: CleanInbox): { turnOf: (key: string) => number; note: (run: RunNode, key: string) => number } {
    const [stored, setTurns] = useState<Turns>(() => new Map());
    let turns = stored;
    let changed: Map<string, { status: unknown; asks: string; turn: number }> | null = null;
    const statusOf = new Map(inbox.entries.map(({ key, run }) => [key, run.status as unknown]));
    const asksOf = new Map(inbox.entries.map(({ key, run }) => [key, dataText(run.reason)]));

    for (const [key, was] of turns) {
        if (!statusOf.has(key)) {
            changed ??= new Map(turns);
            changed.delete(key);
        } else if (statusOf.get(key) !== was.status || asksOf.get(key) !== was.asks) {
            changed ??= new Map(turns);
            changed.set(key, { status: statusOf.get(key), asks: asksOf.get(key)!, turn: was.turn + 1 });
        }
    }

    if (changed !== null) {
        turns = changed;
        setTurns(turns);
    }

    /* What a press reads: the latest turns, as a second press may come before the next draw. */
    const latest = useRef(turns);

    useLayoutEffect(() => {
        latest.current = turns;
    });

    const note = useCallback((run: RunNode, key: string) => {
        const was = latest.current.get(key);

        if (was !== undefined) {
            return was.turn;
        }

        const next = new Map(latest.current).set(key, { status: run.status, asks: dataText(run.reason), turn: 0 });

        latest.current = next;
        setTurns(next);

        return 0;
    }, []);
    const turnOf = useCallback((key: string) => turns.get(key)?.turn ?? 0, [turns]);

    return { turnOf, note };
}

/** The cards each column draws: the shared-out budget, and what the person added with "Show more", each held to the column's runs. */
function useShown(inbox: CleanInbox, budget: number) {
    const [more, setMore] = useState<Record<InboxColumnId, number>>({ running: 0, 'needs-person': 0, ended: 0 });
    const counts = INBOX_COLUMNS.map(({ id }) => inbox.columns[id].length);
    const shares = shareBudget(counts, budget);
    const limits = Object.fromEntries(
        INBOX_COLUMNS.map(({ id }, column) => [id, Math.min(counts[column], shares[column] + more[id])]),
    ) as Record<InboxColumnId, number>;

    return { limits, addMore: (id: InboxColumnId) => setMore((current) => ({ ...current, [id]: current[id] + budget })) };
}

/**
 * A calm inbox of background work: a column of runs in flight (queued,
 * running or waiting on something else), one of runs waiting on a person,
 * and one of runs that have ended, side by side as a board (stacked in a
 * narrow box) or one under another as a list. Each card shows a run's name
 * and caption, its status and time, its activity, and what it asks a person
 * or why it ended, and unfolds to its last steps. Approve and Reject, Stop
 * and Retry, and Open show only when the app passes their callbacks. A
 * screen reader hears of the runs that come to need a person or end.
 *
 * The runs are read once (see `cleanInbox`): an entry that is not an object
 * with an id is left out, and each id keeps its first run. The inbox draws
 * at most 2,000 cards at first, shared out between its columns, and each
 * column's "Show more" draws 2,000 more of it. A tick draws only the live
 * runs' times. Nothing moves on its own: a card keeps its place in its
 * column, in the order the app gives, and nothing pulses.
 *
 * A server's clock and zone are not the viewer's: without `now`, a live run
 * shows no time, and without `timeZone` the times are written in UTC,
 * until the page has hydrated. Then the viewer's clock and zone take over.
 */
export function RunInbox({
    runs: given,
    layout = 'board',
    onLayoutChange,
    onOpen,
    onAnswer,
    answerError,
    onSteer,
    steerError,
    label = 'Inbox',
    now: clock,
    timeZone,
    className,
}: RunInboxProps) {
    const budget = useContext(InboxCardBudgetContext);
    const inbox = useMemo(() => cleanInbox(given), [given]);
    const live = useMemo(() => inboxLive(inbox.entries), [inbox]);
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolved = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /** The zone times are written in: the one given, else UTC until the page has hydrated, then the viewer's. */
    const zone = resolved ?? (hydrated ? undefined : 'UTC');
    /** True once there is a now for live times: the app's clock, or the viewer's once the page has hydrated (see `useNow`). */
    const hasNow = toMs(clock) !== null || hydrated;
    const heard = useAnnouncer(inbox);
    const warned = useRef('');

    /*
     | A development warning, once for each set of ids given twice, by the
     | run views' rules: it names the first 20, its controls written as
     | escapes, and counts the rest. A production build does none of this.
     */
    useEffect(() => {
        if (inbox.duplicates.length === 0 || !isDevelopment()) {
            return;
        }

        const ids = [...new Set(inbox.duplicates)];
        const key = JSON.stringify(ids);

        if (key === warned.current) {
            return;
        }

        warned.current = key;
        console.warn(
            `RunInbox: ${nameIds(ids)} ${ids.length === 1 ? 'is the id' : 'are ids'} of more than one run. Each id keeps its first run; the later ones are left out.`,
        );
    }, [inbox]);

    const latest = useRef({ onOpen, onAnswer, onSteer, onLayoutChange });

    useLayoutEffect(() => {
        latest.current = { onOpen, onAnswer, onSteer, onLayoutChange };
    });

    /* The cards' elements by key, for focus to go to. */
    const items = useRef(new Map<string, HTMLElement>());
    const register = useCallback((key: string, element: HTMLElement | null) => {
        if (element === null) {
            return undefined;
        }

        items.current.set(key, element);

        return () => {
            if (items.current.get(key) === element) {
                items.current.delete(key);
            }
        };
    }, []);
    const frame = useRef<HTMLDivElement>(null);
    /** The card to focus once the inbox has drawn: one whose focus went as it moved, or the first that "Show more" drew. */
    const focusOnceDrawn = useRef<string | null>(null);
    const handBack = useCallback((key: string) => {
        focusOnceDrawn.current = key;
    }, []);

    useLayoutEffect(() => {
        const key = focusOnceDrawn.current;

        if (key === null) {
            return;
        }

        focusOnceDrawn.current = null;
        (items.current.get(key) ?? frame.current)?.focus();
    });

    const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
    const toggleSteps = useCallback(
        (key: string) =>
            setUnfolded((current) => {
                const next = new Set(current);

                if (!next.delete(key)) {
                    next.add(key);
                }

                return next;
            }),
        [],
    );

    /*
     | A run takes one answer, and one Retry, until the host moves it on or
     | says it was not taken (#26's latch). A Stop is a target of its own
     | each press, as no Stop is held.
     */
    const answerSaid = dataText(answerError) || null;
    const steerSaid = dataText(steerError) || null;
    const answers = useActionLatch<RunAnswer>(answerSaid, 'inbox');
    const steers = useActionLatch<RunSteer['type']>(steerSaid, 'inbox');
    const { turnOf, note } = useTurns(inbox);
    const stops = useRef(0);
    const sendAnswer = answers.send;
    const sendSteer = steers.send;
    const answer = useCallback(
        (run: RunNode, key: string, given: RunAnswer) => {
            sendAnswer(targetOf(run, key, 'answer', note(run, key)), given, () => latest.current.onAnswer?.(run, given));
        },
        [sendAnswer, note],
    );
    const steer = useCallback(
        (run: RunNode, key: string, given: RunSteer) => {
            const turn = given.type === 'stop' ? (stops.current += 1) : note(run, key);

            sendSteer(targetOf(run, key, given.type, turn), given.type, () => latest.current.onSteer?.(run, given));
        },
        [sendSteer, note],
    );
    const open = useCallback((run: RunNode) => latest.current.onOpen?.(run), []);
    const answerFailure = failureOf(answers);
    const steerFailure = failureOf(steers);

    /*
     | The guards of the buttons that answer or steer measure from the
     | viewport while the pointer is over the inbox, after each of its
     | commits and as it changes size (#26's useSettleLayout): a card that
     | comes above a button, or unfolds beside it, makes it wait.
     */
    const settle = useSettleLayout(frame);
    const { limits, addMore } = useShown(inbox, budget);
    const [shownSaid, setShownSaid] = useState('');
    const drawn = new Set<string>();

    const columns = INBOX_COLUMNS.map(({ id, title }) => {
        const entries = inbox.columns[id];
        const limit = limits[id];
        const hidden = entries.length - limit;
        const showMore = () => {
            const added = Math.min(budget, hidden);

            focusOnceDrawn.current = entries[limit].key;
            addMore(id);
            setShownSaid(
                `Showing ${written(added)} more in ${title}, ${written(limit + 1)} to ${written(limit + added)} of ${written(entries.length)}.`,
            );
        };

        return (
            <div
                key={id}
                role="group"
                aria-label={`${title}, ${runs(entries.length)}`}
                data-slot="run-inbox-column"
                data-column={id}
                className="flex min-w-0 flex-col gap-2"
            >
                <p aria-hidden="true" className="flex items-center gap-2 text-sm font-medium">
                    {title}
                    <span data-part="count" className="rounded-full bg-muted px-2 text-xs tabular-nums text-foreground">
                        {written(entries.length)}
                    </span>
                </p>
                {entries.length === 0 ? (
                    <p data-part="empty" className="text-sm text-muted-foreground">
                        {EMPTY[id]}
                    </p>
                ) : (
                    <ol className="flex min-w-0 flex-col gap-2">
                        {entries.slice(0, limit).map((entry: InboxEntry, position) => {
                            const { key, run } = entry;
                            const turn = turnOf(key);

                            drawn.add(key);

                            return (
                                <InboxCard
                                    key={key}
                                    run={run}
                                    runKey={key}
                                    column={id}
                                    place={JSON.stringify([id, position])}
                                    unfolded={unfolded.has(key)}
                                    hasNow={hasNow}
                                    timeZone={zone}
                                    sentAnswer={answers.pending(targetOf(run, key, 'answer', turn))}
                                    retrying={steers.pending(targetOf(run, key, 'retry', turn)) !== null}
                                    failures={steers.count}
                                    answerNotTaken={answerFailure?.key === key ? answerFailure.text : null}
                                    steerNotTaken={steerFailure?.key === key ? steerFailure.text : null}
                                    onAnswer={onAnswer ? answer : undefined}
                                    onSteer={onSteer ? steer : undefined}
                                    onOpen={onOpen ? open : undefined}
                                    onToggleSteps={toggleSteps}
                                    handBack={handBack}
                                    register={register}
                                />
                            );
                        })}
                    </ol>
                )}
                {hidden > 0 ? (
                    <button
                        type="button"
                        data-part="show-more"
                        onClick={showMore}
                        className={cn(
                            'cursor-pointer self-start rounded-sm text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground',
                            BUTTON_FOCUS,
                        )}
                    >
                        Show {written(Math.min(budget, hidden))} more of {written(hidden)}
                    </button>
                ) : null}
            </div>
        );
    });

    /** A message the host sent with no card drawn to show it on: shown over the inbox. */
    const unplaced = (text: string | null, placed: { key: string } | null) =>
        text !== null && (placed === null || !drawn.has(placed.key)) ? text : null;
    const answerUnplaced = unplaced(answerSaid, answerFailure);
    const steerUnplaced = unplaced(steerSaid, steerFailure);

    return (
        <SettleLayoutContext.Provider value={settle.layout}>
            <div
                ref={frame}
                role="region"
                aria-label={label}
                tabIndex={-1}
                data-slot="run-inbox"
                data-layout={layout}
                onPointerEnter={settle.onPointerEnter}
                onPointerLeave={settle.onPointerLeave}
                className={cn('@container flex min-w-0 flex-col gap-3 rounded-md', BUTTON_FOCUS, className)}
            >
                {onLayoutChange ? (
                    <div role="group" aria-label="Layout" data-slot="run-inbox-layout" className="flex gap-1 self-end">
                        {(['board', 'list'] as const).map((option) => (
                            <button
                                key={option}
                                type="button"
                                aria-pressed={layout === option}
                                onClick={() => latest.current.onLayoutChange?.(option)}
                                className={cn(
                                    'cursor-pointer rounded-md border border-solid px-2 py-0.5 text-xs',
                                    layout === option
                                        ? 'border-foreground bg-foreground text-background'
                                        : 'border-muted-foreground bg-background text-foreground hover:bg-muted',
                                    BUTTON_FOCUS,
                                )}
                            >
                                {option === 'board' ? 'Board' : 'List'}
                            </button>
                        ))}
                    </div>
                ) : null}
                {answerUnplaced ? <NotTaken title="The answer was not taken" text={answerUnplaced} /> : null}
                {steerUnplaced ? <NotTaken title="The run was not steered" text={steerUnplaced} /> : null}
                <InboxClock live={live} clock={clock} zone={zone}>
                    <div
                        data-slot="run-inbox-columns"
                        className={cn('grid min-w-0 grid-cols-1 gap-4', layout === 'board' && '@3xl:grid-cols-3')}
                    >
                        {columns}
                    </div>
                </InboxClock>
                <p data-slot="run-inbox-announcer" aria-live="polite" className="sr-only">
                    {heard}
                </p>
                <p data-slot="run-inbox-shown" aria-live="polite" className="sr-only">
                    {shownSaid}
                </p>
            </div>
        </SettleLayoutContext.Provider>
    );
}
