import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import {
    createContext,
    Fragment,
    memo,
    useCallback,
    useContext,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { cleanFleet, countFleet, drawnRuns, fleetLive, statusChanges } from '../../lib/runs/fleet';
import type { FleetCounts, FleetRun, FleetStatuses } from '../../lib/runs/fleet';
import {
    formatClockRange,
    formatClockTime,
    formatCost as formatDollars,
    formatDuration,
    formatTokens,
    resolveTimeZone,
} from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { RunStatusBadge, statusAccentClass, statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { cutText, dataText, nodeName, plainText } from '../../lib/runs/text';
import { spanMs } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import { spanAt } from '../../lib/runs/tree';
import type { RunTotals, SpanParts } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunNode, RunStatus, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { isDevelopment, nameIds } from '../../lib/runs/warnings';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { CARD_BUDGET, moveTurns, RunTree, RunTreeKeepContext } from './run-tree';
import { BUTTON_FOCUS, useHandBackFocus } from './run-tree-reason';
import { useTreeItems } from './use-tree-items';

export type RunFleetProps = {
    /** The runs, in the order their cards are drawn: each the root of its tree, with its stages, groups, branches and commands under it. */
    runs: readonly RunNode[];
    /**
     * The id of the run whose tree is open, for an app that holds it (null
     * for none). Without it, the fleet remembers the run last opened.
     */
    openId?: string | null;
    /** The id of the run whose tree is open at first, when the app does not hold it. */
    defaultOpenId?: string | null;
    /**
     * Called with the run a person opens, by a click on its card or with
     * Enter or Space, and with null when they fold its tree. Opening one
     * folds the one open before.
     */
    onOpenChange?: (run: RunNode | null) => void;
    /** Called with a card of the open tree when the person selects it, and its run. Without it, the tree's cards are not selectable. */
    onSelect?: (node: RunNode, run: RunNode) => void;
    /** The selected card's id in the open tree, for an app that holds the selection (null for none). */
    selectedId?: string | null;
    /** Answers a card of the open tree that needs a person; Approve and Reject show only when this is given (see `RunTree`). */
    onAnswer?: (node: RunNode, answer: RunAnswer, run: RunNode) => void;
    /** Why the last answer sent from the open tree was not taken: the host's message (see `RunTree`). */
    answerError?: string | null;
    /** Steers a card of the open tree: Stop and Retry show only when this is given (see `RunTree`). */
    onSteer?: (node: RunNode, steer: RunSteer, run: RunNode) => void;
    /** Why the last Stop or Retry sent from the open tree was not taken: the host's message (see `RunTree`). */
    steerError?: string | null;
    /**
     * Now, for live times: the app's clock (its server's time, or a fixed
     * moment). Without one the fleet ticks on the viewer's clock, each
     * second while a run is live, and its open tree keeps to the same
     * clock. Drawn on a server, it draws no running time without one, until
     * the page has hydrated.
     */
    now?: RunMoment | null;
    /**
     * The IANA zone a time's title is written in, on a card and in the open
     * tree; the viewer's own by default, and UTC on a server until the page
     * has hydrated.
     */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    /** The cards' accessible name; `Runs` by default. */
    label?: string;
    className?: string;
};

/** How long the fleet gathers changes to its runs' statuses before a screen reader is told of them, as the other run views do. */
const TELL_MS = 1_000;

/** The most changes a screen reader hears at once, each cut to `ANNOUNCED_LENGTH` characters; the rest are counted. */
const ANNOUNCED = 3;
const ANNOUNCED_LENGTH = 200;

/**
 * A card: a button the width of its grid column, with a style of its own
 * for its border, so it draws in a shadow root too. Its left edge takes its
 * status's colour (see `statusAccentClass`).
 */
const CARD =
    'relative flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-lg border border-l-4 border-solid bg-card p-3 text-left text-sm text-card-foreground';

/** A card not started or stopped: dashed and muted, as the run tree draws one. */
const MUTED = 'border-dashed bg-muted/40';

/** A card's shadow, Tailwind's shadow-xs written out, so it draws in a shadow root too, where the utility's variables are not registered. */
const CARD_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';

/**
 * The open card's outline, on its edge: solid, 3:1 or more in both themes.
 * Focus takes its place, in the foreground's colour and 2px out.
 */
const OPEN = 'outline-solid [outline-width:2px] outline-primary';

/**
 * The cards side by side, as many to a row as fit at 17rem or more, one to
 * a row in a box narrower than that. The open tree takes a whole row under
 * its card's, and dense placing lets the cards after it fill the rest of
 * that row, so the cards keep their order and their rows.
 */
const GRID = 'grid grid-flow-row-dense gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]';

/** The open tree's box: a whole row of the grid, its edge 3:1 or more against the page in both themes. */
const TREE_BOX = 'col-span-full min-w-0 rounded-lg border border-solid border-muted-foreground/80 p-3';

/** What a card counts of its run's steps, and the colour of a count's icon when there is one: 3:1 or more against a card in both themes. */
const COUNTED: { status: RunStatus; text: (count: number) => string; mark: string }[] = [
    { status: 'running', text: (count) => `${count.toLocaleString('en-US')} running`, mark: 'text-info-line' },
    {
        status: 'needs-person',
        text: (count) => `${count.toLocaleString('en-US')} ${count === 1 ? 'needs' : 'need'} you`,
        mark: 'text-warning-line',
    },
    {
        status: 'failed',
        text: (count) => `${count.toLocaleString('en-US')} failed`,
        mark: 'text-destructive dark:text-destructive-foreground',
    },
];

/** Nothing to subscribe to: a value that changes only from server to browser. */
const subscribeToNothing = () => () => undefined;

/**
 * Now, for the live times only: its own context, so a tick draws again the
 * times that run to now, and the open tree, and no card. Null on a server,
 * and while the page hydrates, without the app's clock.
 */
const FleetNowContext = createContext<number | null>(null);

/**
 * The fleet's clock: it ticks each second while a run is live (see
 * `useNow`), and draws again only what reads it. What it holds is drawn by
 * the fleet, so a tick does not draw it again.
 */
function FleetClock({ live, clock, children }: { live: boolean; clock?: RunMoment | null; children: ReactNode }) {
    const now = useNow(live, clock);

    return <FleetNowContext.Provider value={now}>{children}</FleetNowContext.Provider>;
}

/** A run's time's title: its start and end, dated when they fall on different days in `timeZone`, the end of a live run being now. */
function timeTitle(span: RunSpan, timeZone: string | undefined): string {
    if (span.end === null) {
        return `From ${formatClockTime(span.start, timeZone)}`;
    }

    const [start, end] = formatClockRange(span.start, span.end, timeZone);

    return span.live ? `From ${start}, still going` : `From ${start} to ${end}`;
}

/** A run's time: its length, and its moments in a title. Empty while it has no length to show. */
function TimeText({ id, span, timeZone }: { id: string; span: RunSpan | null; timeZone?: string }) {
    const ms = spanMs(span);

    return (
        <span
            id={id}
            data-part="time"
            data-live={span?.live || undefined}
            title={span === null ? undefined : timeTitle(span, timeZone)}
            className="shrink-0 tabular-nums"
        >
            {ms === null ? null : formatDuration(ms)}
        </span>
    );
}

/** A run's time that runs to now, drawn again on each tick; empty while there is no now. */
function LiveTime({ id, parts, timeZone }: { id: string; parts: SpanParts; timeZone?: string }) {
    const now = useContext(FleetNowContext);

    return <TimeText id={id} span={now === null ? null : spanAt(parts, now)} timeZone={timeZone} />;
}

/** A run's cost and tokens, its whole tree's, in words; null when it has neither. */
function usageText(totals: RunTotals, formatCost: (amount: number) => string): string | null {
    const parts = [
        totals.cost !== null ? formatCost(totals.cost) : null,
        totals.tokens !== null ? `${formatTokens(totals.tokens)} tokens` : null,
    ].filter((part): part is string => part !== null);

    return parts.length > 0 ? parts.join(' · ') : null;
}

type CardProps = {
    item: FleetRun;
    open: boolean;
    tabStop: boolean;
    /** The id of the open tree's box, which an open card controls. */
    treeId: string;
    onToggle: (key: string, event: MouseEvent<HTMLButtonElement>) => void;
    onFocusCard: (key: string) => void;
    register: (key: string, element: HTMLElement | null) => (() => void) | undefined;
    formatCost: (amount: number) => string;
    timeZone?: string;
};

/**
 * One run, summed up from its tree: its name and status, its caption, its
 * cost and tokens when it has them, and its time, its latest activity, and
 * how many of its steps are running, need a person and have failed, counted
 * as the run tree counts them. A long caption gives way to the rest. Each line has a height of its own, so a
 * card keeps its size as its run moves on. Memoised: it draws again when its
 * run or its place does, and not on a tick (only a live time reads now).
 */
const FleetCard = memo(function RunFleetCard({
    item,
    open,
    tabStop,
    treeId,
    onToggle,
    onFocusCard,
    register,
    formatCost,
    timeZone,
}: CardProps) {
    const idBase = useId();
    const { key, run, index } = item;
    const entry = index.nodes.get(run.id)!;
    const { counts } = index;
    const ref = useCallback((element: HTMLElement | null) => register(key, element), [register, key]);
    /* Text from the data, as text whatever the host sent (see `dataText`): a card with no name shows its id. */
    const name = nodeName(run);
    const caption = dataText(run.caption);
    const activity = dataText(run.activity);
    const usage = usageText(entry.totals, formatCost);
    const hasTime = entry.span.start !== null;
    const muted = run.status === 'not-started' || run.status === 'stopped';
    const Chevron = open ? ChevronUpIcon : ChevronDownIcon;
    const described = [caption ? 'caption' : null, hasTime ? 'time' : null, activity ? 'activity' : null, 'counts', usage ? 'usage' : null]
        .filter((part): part is string => part !== null)
        .map((part) => `${idBase}-${part}`)
        .join(' ');

    return (
        <button
            ref={ref}
            type="button"
            data-slot="run-fleet-card"
            data-run-id={key}
            data-status={dataText(run.status) || undefined}
            tabIndex={tabStop ? 0 : -1}
            aria-expanded={open}
            aria-controls={open ? treeId : undefined}
            aria-label={`${plainText(name)}, ${statusLabel(run.status)}`}
            aria-describedby={described}
            onClick={(event) => onToggle(key, event)}
            onFocus={() => onFocusCard(key)}
            className={cn(CARD, statusAccentClass(run.status), muted ? MUTED : CARD_SHADOW, BUTTON_FOCUS, open && OPEN)}
        >
            <span className="flex h-6 min-w-0 items-center gap-2">
                <span data-part="name" title={plainText(name)} className="min-w-0 flex-1 truncate font-medium">
                    <Isolated>{name}</Isolated>
                </span>
                <RunStatusBadge status={run.status} className="border-solid" />
                <Chevron aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </span>
            <span className="flex h-5 min-w-0 items-center gap-2 text-xs text-muted-foreground">
                <span
                    id={caption ? `${idBase}-caption` : undefined}
                    data-part="caption"
                    title={caption ? plainText(caption) : undefined}
                    className="min-w-0 flex-1 truncate"
                >
                    {caption ? <Isolated>{caption}</Isolated> : null}
                </span>
                {usage !== null ? (
                    <span id={`${idBase}-usage`} data-part="usage" className="shrink-0 tabular-nums">
                        {usage}
                    </span>
                ) : null}
                {!hasTime ? null : entry.span.live ? (
                    <LiveTime id={`${idBase}-time`} parts={entry.span} timeZone={timeZone} />
                ) : (
                    <TimeText id={`${idBase}-time`} span={spanAt(entry.span, 0)} timeZone={timeZone} />
                )}
            </span>
            <span
                id={activity ? `${idBase}-activity` : undefined}
                data-part="activity"
                title={activity ? plainText(activity) : undefined}
                className="block h-5 min-w-0 truncate text-xs text-muted-foreground"
            >
                {activity ? <Isolated>{activity}</Isolated> : null}
            </span>
            <span className="flex h-5 min-w-0 items-center text-xs">
                <span id={`${idBase}-counts`} data-part="counts" className="flex shrink-0 items-center gap-2.5">
                    <span className="sr-only">
                        {counts.total.toLocaleString('en-US')} {counts.total === 1 ? 'step' : 'steps'}:{' '}
                    </span>
                    {COUNTED.map(({ status, text, mark }) => {
                        const count = counts[status];
                        const Icon = statusIcon(status);

                        return (
                            <span
                                key={status}
                                data-count={status}
                                className={cn('flex items-center gap-1 whitespace-nowrap', count > 0 ? 'text-foreground' : 'text-muted-foreground')}
                            >
                                <Icon aria-hidden="true" className={cn('size-3 shrink-0', count > 0 && mark)} />
                                {text(count)}{' '}
                            </span>
                        );
                    })}
                </span>
            </span>
        </button>
    );
});

/**
 * The bar over the cards: how many runs there are, and how many of them
 * are running, need a person and have failed, by each run's own status,
 * with their cost and tokens when they have them. It is no live region:
 * the announcer tells of a run's status as it changes, gathered over a
 * second. Drawn again only when the runs change, not on a tick.
 */
const FleetSummary = memo(function RunFleetSummary({ counts, formatCost }: { counts: FleetCounts; formatCost: (amount: number) => string }) {
    const usage = usageText(counts, formatCost);

    return (
        <div data-slot="run-fleet-summary" className="flex flex-wrap items-center gap-2 text-sm">
            <span data-count="runs" className="mr-1 font-medium">
                {counts.runs.toLocaleString('en-US')} {counts.runs === 1 ? 'run' : 'runs'}
            </span>
            {COUNTED.map(({ status, text }) => {
                const count = counts[status];
                const Icon = statusIcon(status);

                return (
                    <Badge
                        key={status}
                        data-count={status}
                        variant={count > 0 ? statusBadgeVariant(status) : 'outline'}
                        className={cn('border-solid', count === 0 && 'text-muted-foreground')}
                    >
                        <Icon aria-hidden="true" />
                        {text(count)}
                    </Badge>
                );
            })}
            {usage !== null ? (
                <span data-count="usage" className="ml-auto text-xs tabular-nums text-muted-foreground">
                    {usage}
                </span>
            ) : null}
        </div>
    );
});

type TreeProps = {
    item: FleetRun;
    treeId: string;
    selectedId?: string | null;
    answerError?: string | null;
    steerError?: string | null;
    timeZone?: string;
    formatCost: (amount: number) => string;
    /** The fleet's callbacks, each with the run; undefined where the app passes none. */
    select?: (node: RunNode, run: RunNode) => void;
    answer?: (node: RunNode, answer: RunAnswer, run: RunNode) => void;
    steer?: (node: RunNode, steer: RunSteer, run: RunNode) => void;
    /** Takes focus back to the cards when the tree goes with focus in it. */
    handBack: (key: string) => void;
};

/**
 * The open run's tree, a whole row of the grid under its card's: #26's run
 * tree, with its folding, its handoffs' light, and its answers and
 * steering when the app passes their callbacks, on the fleet's clock.
 */
function FleetTree({ item, treeId, selectedId, answerError, steerError, timeZone, formatCost, select, answer, steer, handBack }: TreeProps) {
    const now = useContext(FleetNowContext);
    const box = useRef<HTMLElement>(null);
    const { key, run } = item;

    useHandBackFocus([box], () => handBack(key));

    const onSelect = useMemo(() => (select ? (node: RunNode) => select(node, run) : undefined), [select, run]);
    const onAnswer = useMemo(() => (answer ? (node: RunNode, given: RunAnswer) => answer(node, given, run) : undefined), [answer, run]);
    const onSteer = useMemo(() => (steer ? (node: RunNode, given: RunSteer) => steer(node, given, run) : undefined), [steer, run]);

    return (
        <section
            ref={box}
            id={treeId}
            data-slot="run-fleet-tree"
            data-run-id={key}
            aria-label={`Steps of ${plainText(nodeName(run))}`}
            className={TREE_BOX}
        >
            <RunTree
                key={key}
                run={run}
                now={now}
                onSelect={onSelect}
                selectedId={selectedId}
                onAnswer={onAnswer}
                answerError={answerError}
                onSteer={onSteer}
                steerError={steerError}
                timeZone={timeZone}
                formatCost={formatCost}
            />
        </section>
    );
}

/** What the fleet remembers: the run opened when the app does not hold it, the card last focused, and how many cards are drawn. */
type View = {
    ownOpenKey: string | null;
    activeKey: string | null;
    /** How many cards are drawn, in order: `CARD_BUDGET`, and as many more each time more are asked for. */
    shown: number;
};

const idText = (id: unknown): string | null => (typeof id === 'string' || typeof id === 'number' ? String(id) : null);

/** The words to tell, changed by a no-break space at the end when they are the words told last, so the region changes and a screen reader hears them again. */
const again = (was: string, text: string): string => (was === text ? `${text}\u00A0` : text);

/** What a screen reader is told of runs whose status changed: the first three, each cut to 200 characters, and how many more. */
function tell(said: readonly string[]): string {
    const more = said.length - ANNOUNCED;

    return [...said.slice(0, ANNOUNCED), ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');
}

/**
 * Several runs side by side, a card each, as many to a row as fit: each
 * card sums up its run's tree (its status and time, its latest activity,
 * and how many of its steps are running, need a person and have failed),
 * and opens the run's tree under its row, one tree open at a time. A bar
 * over the cards counts the runs by status, and a screen reader hears a
 * run's status as it changes. Live times tick each second, on the app's
 * clock or the viewer's. At most 2,000 cards are drawn, and more on request.
 *
 * Ids are meant to be unique: the first run of an id is drawn, and a later
 * one is left out and named in a warning in development.
 */
export function RunFleet({
    runs: given,
    openId,
    defaultOpenId,
    onOpenChange,
    onSelect,
    selectedId,
    onAnswer,
    answerError,
    onSteer,
    steerError,
    now: clock,
    timeZone,
    formatCost = formatDollars,
    label = 'Runs',
    className,
}: RunFleetProps) {
    const { runs, duplicates } = useMemo(() => cleanFleet(given), [given]);
    const live = useMemo(() => fleetLive(runs), [runs]);
    const counts = useMemo(() => countFleet(runs), [runs]);
    const byKey = useMemo(() => new Map(runs.map((item) => [item.key, item] as const)), [runs]);
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolved = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /** The zone a card's time's title is written in: the one given, else UTC until the page has hydrated, then the viewer's. */
    const zone = resolved ?? (hydrated ? undefined : 'UTC');
    const treeId = `${useId()}-tree`;
    const [view, setView] = useState<View>(() => ({ ownOpenKey: idText(defaultOpenId), activeKey: null, shown: CARD_BUDGET }));
    const openKey = openId !== undefined ? idText(openId) : view.ownOpenKey;
    const open = openKey === null ? null : (byKey.get(openKey) ?? null);
    const drawn = useMemo(() => drawnRuns(runs, view.shown, open?.key ?? null), [runs, view.shown, open]);
    const drawnKeys = useMemo(() => new Set(drawn.map(({ key }) => key)), [drawn]);
    /* A folded run's kept turns move on with each update the fleet is given, as its tree is not there to see it; the open tree moves its own. */
    const [keep] = useState(() => ({ answers: new Map(), steers: new Map(), turns: new Map() }));

    useLayoutEffect(() => {
        for (const [key, kept] of keep.turns) {
            const item = byKey.get(key as string);

            if (item !== undefined && key !== open?.key) {
                keep.turns.set(key, moveTurns(kept, item.index));
            }
        }
    }, [keep, byKey, open]);
    const hidden = runs.length - drawn.length;

    /*
     | A development warning, once for each set of ids given twice: it names
     | the first 20, its controls written as escapes, and counts the rest, as
     | #26's tree does. A production build does none of this work.
     */
    const warned = useRef('');

    useEffect(() => {
        if (duplicates.length === 0 || !isDevelopment()) {
            return;
        }

        const ids = [...new Set(duplicates)];
        const key = JSON.stringify(ids);

        if (key === warned.current) {
            return;
        }

        warned.current = key;
        console.warn(
            `RunFleet: ${nameIds(ids)} ${ids.length === 1 ? 'is the id' : 'are ids'} of more than one run. Each id keeps its first run, in order; the later ones are left out.`,
        );
    }, [duplicates]);

    /*
     | What a screen reader is told: the runs whose status changed, and the
     | runs new since, gathered for a second and told together, each with its
     | status as it then is, or what "Show more" added. The first runs, and
     | the first after none, are what was there, and are not told.
     */
    const [told, setTold] = useState('');
    const [sentFrom, setSentFrom] = useState<{ answer: string | null; steer: string | null }>({ answer: null, steer: null });
    const statuses = useRef<FleetStatuses | null>(null);
    const gathered = useRef<{ keys: string[]; timer?: ReturnType<typeof setTimeout> }>({ keys: [] });
    const latest = useRef({ byKey, openKey, onOpenChange, onSelect, onAnswer, onSteer, controlled: openId !== undefined });

    useLayoutEffect(() => {
        latest.current = { byKey, openKey, onOpenChange, onSelect, onAnswer, onSteer, controlled: openId !== undefined };
    });

    useEffect(() => {
        if (runs.length === 0) {
            return;
        }

        const { statuses: now, changed } = statusChanges(statuses.current, runs);

        statuses.current = now;

        if (changed.length === 0) {
            return;
        }

        const gathering = gathered.current;
        const keys = new Set(gathering.keys);

        changed.forEach((key) => {
            keys.delete(key);
            keys.add(key);
        });
        gathering.keys = [...keys];

        if (gathering.timer !== undefined) {
            return;
        }

        gathering.timer = setTimeout(() => {
            const current = latest.current.byKey;
            const said = gathering.keys
                .map((key) => current.get(key))
                .filter((item): item is FleetRun => item !== undefined)
                .map(({ run }) => cutText(plainText(`${nodeName(run)}: ${statusLabel(run.status)}.`), ANNOUNCED_LENGTH));

            gathering.keys = [];
            gathering.timer = undefined;

            if (said.length > 0) {
                setTold((was) => again(was, tell(said)));
            }
        }, TELL_MS);
    }, [runs]);

    useEffect(() => () => clearTimeout(gathered.current.timer), []);

    const { register, focus } = useTreeItems();

    /*
     | A click or Enter or Space on a card opens its tree, or folds it when
     | it is open, and the second click of a double click does neither, so a
     | double click opens a tree and leaves it open.
     */
    const toggle = useCallback((key: string, event: MouseEvent<HTMLButtonElement>) => {
        if (event.detail > 1) {
            return;
        }

        const { openKey: current, byKey: known, onOpenChange: change, controlled } = latest.current;
        const next = current === key ? null : key;

        if (!controlled) {
            setView((was) => ({ ...was, ownOpenKey: next }));
        }

        change?.(next === null ? null : (known.get(next)?.run ?? null));
    }, []);
    const focusCard = useCallback(
        (key: string) => setView((was) => (was.activeKey === key ? was : { ...was, activeKey: key })),
        [],
    );
    const tabStop =
        view.activeKey !== null && drawnKeys.has(view.activeKey)
            ? view.activeKey
            : open !== null && drawnKeys.has(open.key)
              ? open.key
              : (drawn[0]?.key ?? null);
    const moveTo = (key: string | undefined) => {
        if (key !== undefined) {
            focusCard(key);
            focus(key);
        }
    };

    /** The cards' keys: the arrows move along them in order, Home and End go to the first and last; a key pressed in the open tree is the tree's. */
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;

        if (target.dataset.slot !== 'run-fleet-card' || target.dataset.runId === undefined) {
            return;
        }

        const order = drawn.map(({ key }) => key);
        const at = order.indexOf(target.dataset.runId);

        switch (event.key) {
            case 'ArrowRight':
            case 'ArrowDown':
                moveTo(order[at + 1]);
                break;
            case 'ArrowLeft':
            case 'ArrowUp':
                moveTo(order[at - 1]);
                break;
            case 'Home':
                moveTo(order[0]);
                break;
            case 'End':
                moveTo(order[order.length - 1]);
                break;
            default:
                return;
        }

        event.preventDefault();
    };

    /*
     | When the open tree goes with focus in it (the app folds it, or its run
     | leaves the data), focus comes back to its card, or to the cards' Tab
     | stop once its card has gone too, rather than to the page.
     */
    const frame = useRef<HTMLDivElement>(null);
    const handBackTo = useRef<string | null>(null);
    const handBack = useCallback((key: string) => {
        handBackTo.current = key;
    }, []);

    useLayoutEffect(() => {
        const key = handBackTo.current;

        if (key === null) {
            return;
        }

        handBackTo.current = null;

        const root = frame.current?.getRootNode() as Document | ShadowRoot | undefined;
        const active = root?.activeElement ?? null;

        if (active === null || active === document.body) {
            moveTo(drawnKeys.has(key) ? key : (tabStop ?? undefined));
        }
    });

    /* "Show more": draw the next cards, say so, and take focus to the first of them drawn. */
    const focusAfterMore = useRef<string | null>(null);
    const showMore = () => {
        const next = drawnRuns(runs, view.shown + CARD_BUDGET, open?.key ?? null);
        const added = next.filter(({ key }) => !drawnKeys.has(key));

        focusAfterMore.current = added[0]?.key ?? null;
        setView((was) => ({ ...was, shown: was.shown + CARD_BUDGET }));
        setTold((was) => again(was, `${added.length.toLocaleString('en-US')} more ${added.length === 1 ? 'run' : 'runs'} shown.`));
    };

    useLayoutEffect(() => {
        const key = focusAfterMore.current;

        if (key !== null) {
            focusAfterMore.current = null;
            moveTo(key);
        }
    });

    /* The callbacks the open tree takes, each with the run, steady while the app's are given, so a tick does not hand the tree new ones. */
    const [canSelect, canAnswer, canSteer] = [onSelect !== undefined, onAnswer !== undefined, onSteer !== undefined];
    const select = useCallback((node: RunNode, run: RunNode) => latest.current.onSelect?.(node, run), []);
    const answer = useCallback((node: RunNode, given: RunAnswer, run: RunNode) => {
        setSentFrom((was) => (was.answer === run.id ? was : { ...was, answer: run.id }));
        latest.current.onAnswer?.(node, given, run);
    }, []);
    const steer = useCallback((node: RunNode, given: RunSteer, run: RunNode) => {
        setSentFrom((was) => (was.steer === run.id ? was : { ...was, steer: run.id }));
        latest.current.onSteer?.(node, given, run);
    }, []);
    const nextMore = Math.min(hidden, CARD_BUDGET);

    return (
        <div ref={frame} data-slot="run-fleet" className={cn('flex min-w-0 flex-col gap-3', className)}>
            <FleetSummary counts={counts} formatCost={formatCost} />
            <RunTreeKeepContext.Provider value={keep}>
            <FleetClock live={live} clock={clock}>
                <div role="group" aria-label={plainText(label)} data-slot="run-fleet-cards" onKeyDown={onKeyDown} className={GRID}>
                    {drawn.map((item) => (
                        <Fragment key={item.key}>
                            <FleetCard
                                item={item}
                                open={open !== null && item.key === open.key}
                                tabStop={item.key === tabStop}
                                treeId={treeId}
                                onToggle={toggle}
                                onFocusCard={focusCard}
                                register={register}
                                formatCost={formatCost}
                                timeZone={zone}
                            />
                            {open !== null && item.key === open.key ? (
                                <FleetTree
                                    item={item}
                                    treeId={treeId}
                                    selectedId={selectedId}
                                    answerError={sentFrom.answer === null || sentFrom.answer === item.key ? answerError : null}
                                    steerError={sentFrom.steer === null || sentFrom.steer === item.key ? steerError : null}
                                    timeZone={timeZone}
                                    formatCost={formatCost}
                                    select={canSelect ? select : undefined}
                                    answer={canAnswer ? answer : undefined}
                                    steer={canSteer ? steer : undefined}
                                    handBack={handBack}
                                />
                            ) : null}
                        </Fragment>
                    ))}
                </div>
            </FleetClock>
            </RunTreeKeepContext.Provider>
            {runs.length === 0 ? <p className="text-sm text-muted-foreground">No runs.</p> : null}
            {hidden > 0 ? (
                <div data-part="more" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <Button size="sm" variant="outline" className={cn('border-solid', BUTTON_FOCUS)} onClick={showMore}>
                        Show {nextMore.toLocaleString('en-US')} more {nextMore === 1 ? 'run' : 'runs'}
                    </Button>
                    <span>
                        {hidden.toLocaleString('en-US')} {hidden === 1 ? 'run is' : 'runs are'} not drawn.
                    </span>
                </div>
            ) : null}
            <p data-slot="run-fleet-announcer" aria-live="polite" className="sr-only">
                {told}
            </p>
        </div>
    );
}
