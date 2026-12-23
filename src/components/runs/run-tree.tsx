import { ChevronDownIcon, ChevronRightIcon, ChevronsDownIcon, ChevronUpIcon } from 'lucide-react';
import {
    createContext,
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
import type { FocusEvent, KeyboardEvent, MouseEvent } from 'react';
import { useActionLatch } from '../../lib/runs/action-latch';
import type { ActionLatch, LatchKeep } from '../../lib/runs/action-latch';
import { formatCost as formatDollars, formatTokens, resolveTimeZone } from '../../lib/runs/format';
import { lightHandoffs, useHandoffArrivals } from '../../lib/runs/handoffs';
import type { BusPoint, BusSpan, ConnectorLights } from '../../lib/runs/handoffs';
import { isEnded, isLive, statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { Isolated } from '../../lib/runs/isolated';
import { cutText, dataText, isolate, nodeName, plainText } from '../../lib/runs/text';
import { FOLD_DEPTH, indexRun } from '../../lib/runs/tree';
import type { RunIndex, RunIndexEntry } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunNode, RunStatus, RunSteer } from '../../lib/runs/types';
import { SettleLayoutContext, useSettleLayout } from '../../lib/runs/settled-click';
import { useNow } from '../../lib/runs/use-now';
import { isDevelopment, nameIds } from '../../lib/runs/warnings';
import { cn } from '../../lib/utils';
import { Badge, badgeVariants } from '../badge';
import { cardDescriptionIds, isMuted, RunTreeCard, RunTreeNowContext } from './run-tree-card';
import { BUTTON_FOCUS, NotTaken, opensReason, ReasonStatus, SteerButtons } from './run-tree-reason';
import { useTreeItems } from './use-tree-items';
import type { ItemCleanup } from './use-tree-items';

export type RunTreeProps = {
    /** The run: the root card, with its stages, groups, branches and commands under it. */
    run: RunNode;
    /**
     * Called with a card's node when the person selects it, by a click or
     * with Enter or Space. Without it, cards are not selectable.
     */
    onSelect?: (node: RunNode) => void;
    /**
     * The selected node's id, for an app that holds the selection (null for
     * none), marked with or without `onSelect`. Without it, the tree
     * remembers the last card selected.
     */
    selectedId?: string | null;
    /** The tree's accessible name; the run's name by default. */
    label?: string;
    /**
     * Now, for live times: the app's clock (its server's time, or a fixed
     * moment). Without one the tree ticks on the viewer's clock, each second
     * while anything in it is live. A tree drawn on a server draws no
     * running time without one, as the server's clock is not the viewer's,
     * and the browser fills it in once the page has hydrated.
     */
    now?: RunMoment | null;
    /**
     * Answers a card that needs a person. Approve and Reject show in its
     * dialog only when this is given. A gate takes one answer: after a
     * press its buttons say what is being sent, and take no other until the
     * app passes a new `answerError`, or the gate moves on (its status
     * changes, or it comes to another visit or attempt), or another run
     * comes.
     */
    onAnswer?: (node: RunNode, answer: RunAnswer) => void;
    /**
     * Why the last answer sent was not taken: the host's message. Pass null
     * as you send an answer, and the message when the send fails, so the
     * same message again counts. It is taken to be for the gate answered
     * last when it comes: it shows in an alert on that card (over the tree
     * when the card is not drawn, or nothing was sent in this run), cut to
     * 280 characters, and lets that gate alone take an answer again. A value
     * that is not text, such as an `Error`, is no message.
     */
    answerError?: string | null;
    /**
     * Steers a card: Stop on a live card, Retry on a failed or stopped one.
     * The buttons show only when this is given. After a press, Stop says
     * "Stopping…" for 3 s, then takes a press again. Retry says
     * "Retrying…" and sends nothing more until the app passes a new
     * `steerError` for it, or the card moves on (from failed or stopped to
     * live and back, or to another visit or attempt), or another run comes.
     */
    onSteer?: (node: RunNode, steer: RunSteer) => void;
    /**
     * Why the last Stop or Retry was not taken: the host's message. Pass
     * null as you send, and the message when the send fails:
     * `onSteer={(node, steer) => { setSteerError(null); send(node, steer).catch((error) => setSteerError(error.message)); }}`.
     * It is taken to be for the card steered last when it comes: it shows in
     * an alert on that card (over the tree when the card is not drawn, or
     * nothing was sent in this run), cut to 280 characters, and lets that
     * card's Retry alone take a press again. A value that is not text is no
     * message.
     */
    steerError?: string | null;
    /** The ids of the nodes whose branches start folded. */
    defaultFolded?: readonly string[];
    /**
     * The IANA zone the start and end in a time's tooltip are shown in; the
     * viewer's own by default. It changes only how they are written: a
     * moment with no offset is read as UTC whatever this is. A tree drawn on
     * a server writes them in this zone, or in UTC without one, until the
     * page has hydrated, as the server's zone is not the viewer's.
     */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    className?: string;
};

/**
 * How deep a branch draws open (see `FOLD_DEPTH` in lib/runs/tree): a card
 * this many levels under the card the tree is drawn from is folded, and
 * opens from there, the tree then drawn from it, so the tree never draws
 * deeper than this, however a person opens it.
 */
export { FOLD_DEPTH };

/**
 * How many cards the tree draws at most by default: breadth first from the
 * card it is drawn from, a branch whose children would take it past this
 * many starts folded, its fold button counting what it hides. A person can
 * open any of them: a branch they open draws all its children, and the
 * budget starts afresh under them.
 */
export const CARD_BUDGET = 2_000;

/**
 * What folds a branch the person has not opened or folded: the app's
 * `defaultFolded` when the run came, and the branches the card budget
 * folds (see `budgetFolds`).
 */
type FoldRule = {
    initial: ReadonlySet<string>;
    budget: ReadonlySet<string>;
};

/**
 * True when a node's branch is folded, decided as the tree draws: never
 * for a leaf; always `FOLD_DEPTH` levels or more under the card the tree is
 * drawn from, as it opens from there instead; otherwise as the person last
 * left it, and, when they have not, by the default rule.
 */
function foldedBy(rule: FoldRule, entry: RunIndexEntry, drawnDepth: number, personFolded: boolean | undefined): boolean {
    if (entry.children.length === 0) {
        return false;
    }

    if (drawnDepth >= FOLD_DEPTH) {
        return true;
    }

    return personFolded ?? (rule.initial.has(entry.node.id) || rule.budget.has(entry.node.id));
}

/**
 * The branches the card budget folds, breadth first from `top`: one whose
 * children would take the cards drawn past `CARD_BUDGET` is folded. A
 * branch the person folded counts as open, so folding one never opens
 * another. A branch the person opened where the default would fold it
 * draws all its children, and is walked again from there with a budget of
 * its own. It walks only the cards it would draw, so it costs about the
 * cards drawn, however large the run.
 */
function budgetFolds(
    index: RunIndex,
    top: string,
    initial: ReadonlySet<string>,
    folds: ReadonlyMap<string, boolean>,
): ReadonlySet<string> {
    const folded = new Set<string>();
    const topDepth = index.nodes.get(top)!.depth;
    const roots = [top];

    for (let walk = 0; walk < roots.length; walk += 1) {
        const root = roots[walk];
        const queue = [root];
        let drawn = 1;

        for (let at = 0; at < queue.length; at += 1) {
            const id = queue[at];
            const { children, depth } = index.nodes.get(id)!;

            if (children.length === 0 || depth - topDepth >= FOLD_DEPTH) {
                continue;
            }

            const opened = folds.get(id) === false;
            const foldedByDefault = initial.has(id) || drawn + children.length > CARD_BUDGET;

            if (foldedByDefault && !(opened && id === root)) {
                if (opened) {
                    roots.push(id);
                } else if (!initial.has(id)) {
                    folded.add(id);
                }

                continue;
            }

            drawn += children.length;
            children.forEach((child) => queue.push(child.id));
        }
    }

    return folded;
}

/** True when two sets hold the same members. */
function sameMembers(one: ReadonlySet<string>, other: ReadonlySet<string>): boolean {
    if (one.size !== other.size) {
        return false;
    }

    for (const member of one) {
        if (!other.has(member)) {
            return false;
        }
    }

    return true;
}

/**
 * What changes as a person moves about the tree: what they have opened or
 * folded, what is selected, which card is the Tab stop, and what is lit.
 * Each card reads only its own part of it (see `useBranchFlags`), so a move
 * draws again the cards it changes, not every card. Whether a branch is
 * folded is decided as each card draws, from this and the tree's context.
 */
type TreeState = {
    /** The root id of the run it is for: a card of another run reads none of it. */
    runId: string;
    /** The branches the person has folded (true) or opened (false), by node id. */
    folds: ReadonlyMap<string, boolean>;
    /** The selected node's id, null for none or when the tree shows no selection. */
    selectedId: string | null;
    /**
     * The card that is the tree's one Tab stop: the card last focused, or
     * at first the selected one or the run, or the nearest card shown over
     * it once it is folded away. Only its own buttons are in the Tab order.
     */
    tabStop: string;
    /** The connectors lit for the handoffs that just arrived. */
    lights: ConnectorLights;
};

type TreeStore = {
    get: () => TreeState;
    set: (state: TreeState) => void;
    subscribe: (listener: () => void) => () => void;
};

function createTreeStore(initial: TreeState): TreeStore {
    let state = initial;
    const listeners = new Set<() => void>();

    return {
        get: () => state,
        set: (next) => {
            if (next !== state) {
                state = next;
                listeners.forEach((listener) => listener());
            }
        },
        subscribe: (listener) => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
    };
}

const TAB_STOP = 1;
const SELECTED = 2;
const PERSON_FOLDED = 4;
const PERSON_OPENED = 8;
const LIT_CARD = 16;
const LIT_DROP = 32;
const LIT_STUB = 64;

/**
 * A card's part of the tree's state, as bits, so it draws again only when
 * its own part changes. The store takes a new run's state only once the
 * tree has drawn it, so a card of a run with another root id reads none.
 * Ids are compared with Object.is, as the turns hook compares them, so an
 * id of NaN is itself.
 */
function useBranchFlags(store: TreeStore, id: string, runId: string): number {
    const read = () => {
        const state = store.get();

        if (!Object.is(state.runId, runId)) {
            return 0;
        }

        const { tabStop, selectedId, folds, lights } = state;
        const folded = folds.get(id);

        return (
            (Object.is(tabStop, id) ? TAB_STOP : 0) |
            (Object.is(selectedId, id) ? SELECTED : 0) |
            (folded === true ? PERSON_FOLDED : folded === false ? PERSON_OPENED : 0) |
            (lights.cards.has(id) ? LIT_CARD : 0) |
            (lights.drops.has(id) ? LIT_DROP : 0) |
            (lights.stubs.has(id) ? LIT_STUB : 0)
        );
    };

    return useSyncExternalStore(store.subscribe, read, read);
}

/** The lit stretch of a card's children's bus, when one is lit. */
function useLitBus(store: TreeStore, id: string, runId: string): BusSpan | undefined {
    const read = () => {
        const state = store.get();

        return Object.is(state.runId, runId) ? state.lights.buses.get(id) : undefined;
    };

    return useSyncExternalStore(store.subscribe, read, read);
}

/** What does not change as a person moves about the tree: the run, and how to act on it. */
type TreeContext = {
    index: RunIndex;
    /** The run's root id: a card reads the store only while it is for this run. */
    runId: string;
    store: TreeStore;
    /** What folds a branch the person has not opened or folded (see `foldedBy`). */
    fold: FoldRule;
    /** Folds a branch (true) or opens it (false), as the person asks. */
    setFolded: (id: string, folded: boolean) => void;
    /** Draws the tree from a card, or from the run again given its id. */
    openFrom: (id: string) => void;
    /** Selects a node; undefined when the app passes no onSelect. */
    select?: (node: RunNode) => void;
    /** True when the tree shows a selection: the app takes one, or names one. */
    selectable: boolean;
    /** Keeps each card's tree item, by node id, for the keyboard to move focus to. */
    register: (id: string, element: HTMLElement | null) => ItemCleanup;
    /** Moves focus to a card's tree item. */
    focusItem: (id: string | undefined) => void;
    /** Makes a card the tree's Tab stop, as it or one of its buttons takes focus. */
    takeTabStop: (id: string) => void;
    onAnswer?: RunTreeProps['onAnswer'];
    onSteer?: RunTreeProps['onSteer'];
    /** The zone a time's title is written in; the viewer's own when undefined. */
    timeZone?: string;
    formatCost: (amount: number) => string;
    /** False while there is no now (see `useNow`), when no running time is shown. */
    hasNow: boolean;
};

const RunTreeContext = createContext<TreeContext | null>(null);

function useTree(): TreeContext {
    return useContext(RunTreeContext)!;
}

/**
 * What the buttons that answer or steer read of what was sent and what the
 * host said, apart from `TreeContext`, so a press or an error draws again
 * only the cards' buttons and alerts, not every card.
 */
type TreeActions = {
    /** Where a guard stands: the run's id, so another run's buttons wait half a second again (see `useSettledClick`). */
    place: string;
    /** The answer sent to a node's gate that still waits on the host, or null. */
    sentAnswer: (node: RunNode) => RunAnswer | null;
    /** Whether a retry sent to a node still waits on the host. */
    retrying: (node: RunNode) => boolean;
    /** How many `steerError`s have come: Retry's `failures`. */
    failures: number;
    /** The host's message, by the id of the node answered last when it came; null for none. */
    answerError: { id: unknown; text: string } | null;
    /** The host's message, by the id of the node steered last when it came; null for none. */
    steerError: { id: unknown; text: string } | null;
};

const RunTreeActionsContext = createContext<TreeActions | null>(null);

/** Where a view that draws a run tree again for the same run (the fleet) keeps what the tree's latches held. Not exported from the entry. */
export const RunTreeKeepContext = createContext<{ answers: LatchKeep; steers: LatchKeep; turns: Map<unknown, Turns> } | null>(null);

/**
 * A latch's target for what is sent to a node (`'answer'`, `'stop'` or
 * `'retry'`): the node's id as it is (so 5 and "5" stay apart), its
 * attempt and visit, and `turn`: for Retry, how often the card has moved
 * on (see `useTurns`); for Stop, the press, as no Stop is held; for an
 * answer, 0, as a gate takes another only on another visit or attempt. It
 * is JSON of ids, words and numbers only, never of the host's objects.
 */
function targetOf(node: RunNode, sent: string, turn: number): string {
    const ordinal = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 1);

    return JSON.stringify([node.id, sent, ordinal(node.attempt), ordinal(node.visit), turn]);
}

/** The id of the node a target is for (see `targetOf`), as the node has it. */
function targetId(target: string): unknown {
    return (JSON.parse(target) as [unknown])[0];
}

/** Which steering button a status shows: Stop while live, Retry once failed or stopped, none otherwise. */
function steerGroup(status: unknown): 'stop' | 'retry' | null {
    if (isLive(status as RunStatus)) {
        return 'stop';
    }

    return isEnded(status as RunStatus) && status !== 'done' ? 'retry' : null;
}

type Turn = { id: unknown; group: string | null; turn: number };

export type Turns = { runId: unknown; of: ReadonlyMap<string, Turn> };

/** What a node's turn follows by default: the steering button its status shows. */
const retryGroup = (node: RunNode): string | null => steerGroup(node.status);

/** `useTurns`' options: an object, so that more can join them. */
type TurnsOptions = {
    /** What a node's turn follows, as a stable function: its steering by default, and for an answer, the question asked. */
    groupOf?: (node: RunNode) => string | null;
    /** Where a run's turns are kept for when its view comes back (the fleet's folded trees), by run id. */
    keep?: Map<unknown, Turns>;
};

/**
 * Each followed node's turn moved on where its group changed since (see
 * `useTurns`); the same object when none did. A node the data leaves out for
 * a while has not moved on.
 */
export function moveTurns(turns: Turns, index: RunIndex, groupOf: (node: RunNode) => string | null = retryGroup): Turns {
    let of: Map<string, Turn> | null = null;

    for (const [key, was] of turns.of) {
        const entry = index.nodes.get(was.id as string);

        /* Left out of the data for a while: it has not moved on. */
        if (entry === undefined) {
            continue;
        }

        const group = groupOf(entry.node);

        if (!Object.is(group, was.group)) {
            of ??= new Map(turns.of);
            of.set(key, { ...was, group, turn: was.turn + 1 });
        }
    }

    return of === null ? turns : { ...turns, of };
}

/**
 * How many times each node a retry went to has moved on since, for the
 * latch's targets: a card that goes from Retry to Stop and back (failed,
 * retried, failed again) with no new attempt or visit takes a press again,
 * while one that flips between running and waiting, or failed and
 * stopped, has not moved on, nor has one the data leaves out for a while
 * (a run drawn with no children as it reloads). Keyed by the id as it is.
 * Only nodes sent to are followed, so each draw looks at a handful, and
 * another run (another `runId`, compared with `Object.is`) starts with
 * none. The options' `groupOf` says what a node's turn follows: its
 * steering by default, and a view may follow a gate's question with it
 * too. Shared by the run views that take a `RunIndex`: no entry exports it.
 */
export function useTurns(
    index: RunIndex,
    runId: unknown,
    { groupOf = retryGroup, keep }: TurnsOptions = {},
): { turnOf: (node: RunNode) => number; note: (node: RunNode) => number } {
    const [stored, setTurns] = useState<Turns>(() => keep?.get(runId) ?? { runId, of: new Map() });
    let turns = stored;

    if (!Object.is(turns.runId, runId)) {
        turns = { runId, of: new Map() };
        setTurns(turns);
    } else {
        const moved = moveTurns(turns, index, groupOf);

        if (moved !== turns) {
            turns = moved;
            setTurns(turns);
        }
    }

    /* What a press reads: the latest turns, as a second press may come before the next draw. */
    const latest = useRef(turns);

    useLayoutEffect(() => {
        latest.current = turns;
        keep?.set(runId, turns);
    });

    const note = useCallback((node: RunNode) => {
        const key = JSON.stringify([node.id]);
        const was = latest.current.of.get(key);

        if (was !== undefined) {
            return was.turn;
        }

        const next = {
            ...latest.current,
            of: new Map(latest.current.of).set(key, { id: node.id, group: groupOf(node), turn: 0 }),
        };

        latest.current = next;
        setTurns(next);

        return 0;
    }, [groupOf]);
    const of = turns.of;
    const turnOf = useCallback((node: RunNode) => of.get(JSON.stringify([node.id]))?.turn ?? 0, [of]);

    return { turnOf, note };
}

/** The host's message on a latch, by the id of the node it is taken to be for. */
function failureOf(latch: Pick<ActionLatch<unknown>, 'failure'>): { id: unknown; text: string } | null {
    return latch.failure === null ? null : { id: targetId(latch.failure.target), text: latch.failure.text };
}

/**
 * A card's status as the button that opens its reason (see `ReasonStatus`),
 * with what the tree holds of an answer or a retry sent to it.
 */
function TreeReasonStatus({ node, handBackFocus, tabIndex }: { node: RunNode; handBackFocus: () => void; tabIndex: number }) {
    const tree = useTree();
    const actions = useContext(RunTreeActionsContext)!;

    return (
        <ReasonStatus
            node={node}
            onAnswer={tree.onAnswer}
            onSteer={tree.onSteer}
            handBackFocus={handBackFocus}
            tabIndex={tabIndex}
            place={actions.place}
            sentAnswer={actions.sentAnswer(node)}
            retrying={actions.retrying(node)}
        />
    );
}

/**
 * A card's Stop or Retry (see `SteerButtons`), drawn anew for another run,
 * and the host's message on what was last sent to it, when there is one.
 */
function TreeSteering({ node, handBackFocus, tabIndex }: { node: RunNode; handBackFocus: () => void; tabIndex: number }) {
    const tree = useTree();
    const actions = useContext(RunTreeActionsContext)!;
    const { answerError, steerError } = actions;

    return (
        <>
            <SteerButtons
                key={tree.runId}
                node={node}
                onSteer={tree.onSteer}
                handBackFocus={handBackFocus}
                tabIndex={tabIndex}
                place={actions.place}
                failures={actions.failures}
                retrying={actions.retrying(node)}
            />
            {answerError !== null && Object.is(answerError.id, node.id) ? <NotTaken title="The answer was not taken" text={answerError.text} /> : null}
            {steerError !== null && Object.is(steerError.id, node.id) ? <NotTaken title="The step was not steered" text={steerError.text} /> : null}
        </>
    );
}

/** A line between cards: full-strength muted-foreground, 3:1 or more against the page in both themes, solid unless muted, in a shadow root too. */
const LINE = 'border-solid border-muted-foreground';

/**
 * A lit connector: solid, in the info colour lines take, pulsing where
 * motion is welcome, and 3:1 or more in both themes at the faintest of its
 * pulse.
 */
const LIT_LINE = 'border-solid border-info-line motion-safe:animate-lit-pulse';

/**
 * The focused card's outline, outside it: 3:1 or more in both themes, solid
 * (so it draws in a shadow root too), and offset 4px from the card's edge,
 * where a selected card's own outline is; while a selected card has focus,
 * this takes its place. The tree's padding leaves it room.
 */
const FOCUS_OUTLINE =
    '[&:focus-visible>[data-slot=run-tree-card]]:outline-2 [&:focus-visible>[data-slot=run-tree-card]]:outline-solid [&:focus-visible>[data-slot=run-tree-card]]:outline-offset-4 [&:focus-visible>[data-slot=run-tree-card]]:outline-foreground';

/**
 * The lines into a child: the bus on each side it has a sibling, and the
 * drop to its card. Cards are 15rem wide and sit at the left of their
 * branch, so every line meets a card at its middle, 7.5rem in.
 */
function Connectors({
    position,
    siblings,
    muted,
    lit,
}: {
    position: number;
    siblings: number;
    muted: boolean;
    lit: boolean;
}) {
    return (
        <>
            {position > 1 ? (
                <span
                    aria-hidden="true"
                    data-part="bus-left"
                    className={cn('absolute top-0 left-0 w-[7.5rem] border-t', LINE)}
                />
            ) : null}
            {position < siblings ? (
                <span
                    aria-hidden="true"
                    data-part="bus-right"
                    className={cn('absolute top-0 left-[7.5rem] right-0 border-t', LINE)}
                />
            ) : null}
            <span
                aria-hidden="true"
                data-part="drop"
                data-lit={lit || undefined}
                className={cn(
                    'absolute top-0 left-[7.5rem] h-6 border-l',
                    LINE,
                    muted && 'border-dashed',
                    lit && LIT_LINE,
                )}
            />
        </>
    );
}

/**
 * The lit stretch of a parent's bus, measured from where its children's
 * drops meet the bus. The parent's stub meets it over the first child. It
 * sits beside its children's list, not in it, and measures from the list,
 * so a branch unfolded while lit shows it at once, and again whenever the
 * list or a card in it changes size, as a fold elsewhere moves the drops.
 */
function LitBus({ span }: { span: BusSpan }) {
    const self = useRef<HTMLSpanElement>(null);
    const [box, setBox] = useState<{ left: number; width: number } | null>(null);

    useLayoutEffect(() => {
        const list = self.current?.parentElement?.querySelector<HTMLElement>(':scope > [role="group"]');

        if (!list) {
            return;
        }

        const measure = () => {
            const items = [...list.children].filter(
                (child): child is HTMLElement => child.getAttribute('role') === 'treeitem',
            );
            const x = (point: BusPoint) => {
                const child = items[point === 'center' ? 0 : point];
                const drop = child?.querySelector<HTMLElement>(':scope > [data-part="drop"]');

                return child ? child.offsetLeft + (drop?.offsetLeft ?? 0) : 0;
            };
            const [from, to] = [x(span.from), x(span.to)];
            const next = { left: Math.min(from, to), width: Math.abs(from - to) };

            setBox((current) =>
                current?.left === next.left && current.width === next.width ? current : next,
            );
        };
        const observer = new ResizeObserver(measure);

        measure();
        observer.observe(list);
        [...list.children].forEach((child) => observer.observe(child));

        return () => observer.disconnect();
    }, [span.from, span.to]);

    return (
        <span
            ref={self}
            aria-hidden="true"
            data-part="bus-lit"
            data-from={span.from}
            data-to={span.to}
            className={cn('pointer-events-none absolute top-0 border-t-2', LIT_LINE, box === null && 'hidden')}
            style={box ? { left: box.left, width: box.width, marginTop: -0.5 } : undefined}
        />
    );
}

/**
 * Folds or unfolds a node's branch, on the card's bottom edge. It counts
 * what the branch holds, and, folded, takes the colour and the icon of the
 * most urgent status it hides, so a gate or a failure inside still shows,
 * colour or no colour. `FOLD_DEPTH` levels under the card the tree is drawn
 * from (`deep`), it opens the branch from there instead, and says how many
 * more are nested. Its title sets the name apart (see `isolate`).
 */
function FoldButton({ entry, open, deep, tabIndex }: { entry: RunIndexEntry; open: boolean; deep: boolean; tabIndex: number }) {
    const { setFolded, openFrom } = useTree();
    const { node, size: hidden } = entry;
    const urgent: RunStatus = entry.urgent ?? 'done';
    const name = plainText(nodeName(node));
    const Icon = open ? ChevronUpIcon : deep ? ChevronsDownIcon : ChevronDownIcon;
    const UrgentIcon = statusIcon(urgent);
    const verb = deep ? 'Open from' : open ? 'Fold' : 'Unfold';
    const count = deep ? `${hidden} more nested` : `${hidden} inside`;
    const most = open || urgent === 'done' ? '' : `, most urgent: ${statusLabel(urgent)}`;
    const label = (shown: string) => `${verb} ${shown}, ${count}${most}`;

    return (
        <button
            type="button"
            data-part="fold"
            data-opens-from={deep || undefined}
            data-status={open ? undefined : urgent}
            aria-expanded={deep ? undefined : open}
            aria-label={label(name)}
            title={label(isolate(name))}
            tabIndex={tabIndex}
            onClick={() => (deep ? openFrom(node.id) : setFolded(node.id, open))}
            className={cn(
                badgeVariants({ variant: open ? 'outline' : statusBadgeVariant(urgent) }),
                'absolute -bottom-3 left-1/2 z-10 -translate-x-1/2 cursor-pointer gap-0.5 rounded-full px-1.5',
                BUTTON_FOCUS,
                open && 'bg-card text-muted-foreground hover:text-foreground',
            )}
        >
            <Icon aria-hidden="true" />
            {open ? null : <UrgentIcon aria-hidden="true" data-status-icon={urgent} />}
            {deep ? `Open from here · ${hidden} more` : hidden}
        </button>
    );
}

type BranchProps = {
    id: string;
    level: number;
    position: number;
    siblings: number;
};

/**
 * A card and its branch. Memoised: it draws again when the run changes, or
 * when its own part of the tree's state does, and not on a tick (only a
 * live time reads now) or on a move elsewhere in the tree. The function has
 * a name of its own, so the `Branch` it draws for each child is the
 * memoised one, not the function under it.
 */
const Branch = memo(function RunTreeBranch({ id, level, position, siblings }: BranchProps) {
    const tree = useTree();
    const { register, focusItem, store, select } = tree;
    const flags = useBranchFlags(store, id, tree.runId);
    const bus = useLitBus(store, id, tree.runId);
    const idBase = useId();
    const ref = useCallback((element: HTMLElement | null) => register(id, element), [register, id]);
    const handBackFocus = useCallback(() => focusItem(id), [focusItem, id]);
    const entry = tree.index.nodes.get(id);

    if (entry === undefined) {
        return null;
    }

    const { node, children } = entry;
    const buttonTabIndex = flags & TAB_STOP ? 0 : -1;
    /* Decided as it draws, from this render's run: its level is how deep it is drawn. */
    const deep = level - 1 >= FOLD_DEPTH;
    const personFolded = flags & PERSON_FOLDED ? true : flags & PERSON_OPENED ? false : undefined;
    const open = children.length > 0 && !foldedBy(tree.fold, entry, level - 1, personFolded);
    const selected = (flags & SELECTED) !== 0;
    const giverId = node.handoff?.from;
    const giverEntry = typeof giverId === 'string' ? tree.index.nodes.get(giverId) : undefined;
    const giver = giverEntry === undefined ? null : nodeName(giverEntry.node);
    /** The card, or one of its own buttons, taking focus makes it the Tab stop; a card under it does not. */
    const onFocus = (event: FocusEvent<HTMLLIElement>) => {
        if ((event.target as Element).closest('[role="treeitem"]') === event.currentTarget) {
            tree.takeTabStop(id);
        }
    };
    /** A click on the card selects it; one on its buttons, or in a dialog it opened, does not. */
    const onClick = select
        ? (event: MouseEvent<HTMLDivElement>) => {
              const target = event.target as Element;

              if (event.currentTarget.contains(target) && !target.closest('button, a, input, textarea, select')) {
                  select(node);
              }
          }
        : undefined;

    return (
        <li
            ref={ref}
            role="treeitem"
            tabIndex={buttonTabIndex}
            onFocus={onFocus}
            data-node-id={id}
            aria-selected={tree.selectable ? selected : undefined}
            aria-level={level}
            aria-posinset={position}
            aria-setsize={siblings}
            aria-expanded={children.length > 0 ? open : undefined}
            aria-label={`${plainText(nodeName(node))}, ${statusLabel(node.status)}`}
            aria-describedby={cardDescriptionIds(entry, tree.hasNow, idBase)}
            className={cn(
                'relative flex flex-col items-start outline-none',
                level > 1 && 'pt-6 pr-4',
                children.length > 0 && !open && 'pb-3',
                FOCUS_OUTLINE,
            )}
        >
            {level > 1 ? (
                <Connectors
                    position={position}
                    siblings={siblings}
                    muted={isMuted(node)}
                    lit={(flags & LIT_DROP) !== 0}
                />
            ) : null}
            <RunTreeCard
                entry={entry}
                giverName={giver}
                idBase={idBase}
                formatCost={tree.formatCost}
                timeZone={tree.timeZone}
                onClick={onClick}
                lit={(flags & LIT_CARD) !== 0}
                className={cn(select && 'cursor-pointer', selected && 'outline-solid [outline-width:2px] outline-primary')}
                status={
                    opensReason(node, tree) ? (
                        /*
                         | Keyed by run and status: the button belongs to the
                         | status it shows, so one that moves on (an answer, a
                         | retry) takes its button and dialog with it, and focus
                         | goes back to the card, even when the card keeps its
                         | reason. Another run's is its own.
                         */
                        <TreeReasonStatus
                            key={JSON.stringify([tree.runId, dataText(node.status)])}
                            node={node}
                            handBackFocus={handBackFocus}
                            tabIndex={buttonTabIndex}
                        />
                    ) : undefined
                }
            >
                <TreeSteering node={node} handBackFocus={handBackFocus} tabIndex={buttonTabIndex} />
                {children.length > 0 ? (
                    <FoldButton entry={entry} open={open} deep={deep} tabIndex={buttonTabIndex} />
                ) : null}
            </RunTreeCard>
            {open ? (
                <>
                    <span
                        aria-hidden="true"
                        data-part="stub"
                        data-lit={flags & LIT_STUB ? true : undefined}
                        className={cn('ml-[7.5rem] h-6 border-l', LINE, flags & LIT_STUB && LIT_LINE)}
                    />
                    <div data-part="branches" className="relative">
                        {bus ? <LitBus span={bus} /> : null}
                        <ul role="group" className="relative flex items-start">
                            {children.map((child, index) => (
                                <Branch
                                    key={child.id}
                                    id={child.id}
                                    level={level + 1}
                                    position={index + 1}
                                    siblings={children.length}
                                />
                            ))}
                        </ul>
                    </div>
                </>
            ) : null}
        </li>
    );
});

/** The cards shown, in reading order from `top`: depth first, a folded branch's cards left out. */
function shownNodes(index: RunIndex, isFolded: (id: string) => boolean, top: string): string[] {
    const shown: string[] = [];
    const stack = [top];

    while (stack.length > 0) {
        const id = stack.pop()!;

        shown.push(id);

        if (!isFolded(id)) {
            const { children } = index.nodes.get(id)!;

            for (let i = children.length - 1; i >= 0; i -= 1) {
                stack.push(children[i].id);
            }
        }
    }

    return shown;
}

/**
 * The card shown for `id`: its own, or, once a branch over it is folded,
 * the outermost folded card over it, up to `top`, the card the tree is
 * drawn from. Null for an id not in the run, or not under `top`. The walk
 * up takes one step a level, as depth falls by one at each.
 */
function shownCard(index: RunIndex, isFolded: (id: string) => boolean, id: string, top: string): string | null {
    const topEntry = index.nodes.get(top);
    let entry = index.nodes.get(id);

    if (entry === undefined || topEntry === undefined || entry.depth < topEntry.depth) {
        return null;
    }

    let shown = id;

    while (entry.depth > topEntry.depth) {
        entry = index.nodes.get(entry.parent!)!;

        if (isFolded(entry.node.id)) {
            shown = entry.node.id;
        }
    }

    return entry === topEntry ? shown : null;
}

/** How many of the levels over the card the tree is drawn from are named above it. */
const LEVELS_NAMED = 3;

/**
 * The row over a tree drawn from a deep card: Back to the top, how many
 * levels lie between, and the nearest few over the card, each of which
 * draws the tree from itself.
 */
function LevelsAbove({ index, top, openFrom }: { index: RunIndex; top: RunIndexEntry; openFrom: (id: string) => void }) {
    const named: RunIndexEntry[] = [];

    for (let entry = top; entry.parent !== null && named.length < LEVELS_NAMED; ) {
        entry = index.nodes.get(entry.parent)!;

        if (entry.parent === null) {
            break;
        }

        named.unshift(entry);
    }

    const more = top.depth - 1 - named.length;
    const link = cn('cursor-pointer rounded-sm underline underline-offset-2 hover:text-foreground', BUTTON_FOCUS);
    const between = <ChevronRightIcon aria-hidden="true" className="size-3 shrink-0" />;

    return (
        <nav data-slot="run-tree-levels" aria-label={`Levels above ${plainText(nodeName(top.node))}`}>
            <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                <li>
                    <button type="button" className={link} onClick={() => openFrom(index.root.id)}>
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
                    <li key={entry.node.id} className="flex min-w-0 items-center gap-1.5">
                        {between}
                        <button
                            type="button"
                            className={cn(link, 'max-w-48 truncate')}
                            aria-label={plainText(nodeName(entry.node))}
                            title={plainText(nodeName(entry.node))}
                            onClick={() => openFrom(entry.node.id)}
                        >
                            <Isolated>{nodeName(entry.node)}</Isolated>
                        </button>
                    </li>
                ))}
            </ol>
        </nav>
    );
}

const COUNTED: { status: RunStatus; text: (count: number) => string }[] = [
    { status: 'running', text: (count) => `${count} running` },
    { status: 'needs-person', text: (count) => `${count} ${count === 1 ? 'needs' : 'need'} you` },
    { status: 'failed', text: (count) => `${count} failed` },
];

/**
 * The bar over the tree: how many steps the run has (every node under the
 * root), how many are running, need a person and have failed, and the run's
 * cost and tokens when it has them. The counts are a polite live region, so
 * a change in one is announced; the cost and tokens, which change with
 * nearly every message, sit outside it.
 */
const Summary = memo(function Summary({ index, formatCost }: { index: RunIndex; formatCost: (amount: number) => string }) {
    const { counts } = index;
    const { totals } = index.nodes.get(index.root.id)!;
    const usage = [
        totals.cost !== null ? formatCost(totals.cost) : null,
        totals.tokens !== null ? `${formatTokens(totals.tokens)} tokens` : null,
    ].filter((part): part is string => part !== null);

    return (
        <div data-slot="run-tree-summary" className="flex flex-wrap items-center gap-2 text-sm">
            <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2">
                <span data-count="total" className="mr-1 font-medium">
                    {counts.total} {counts.total === 1 ? 'step' : 'steps'}
                </span>
                {COUNTED.map(({ status, text }) => {
                    const count = counts[status];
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
            {usage.length > 0 ? (
                <span data-count="usage" className="ml-auto text-xs tabular-nums text-muted-foreground">
                    {usage.join(' · ')}
                </span>
            ) : null}
        </div>
    );
});

/** How many arrivals the live region reads out at once, and how long each may be. */
const ANNOUNCED = 3;
const ANNOUNCED_LENGTH = 200;

/**
 * What the live region says of handoffs just arrived: who handed what to
 * whom, for the first three, each cut to 200 characters, then how many more
 * arrived, so one update cannot flood a screen reader. It is worked out
 * once for each set of arrivals, from the data they arrived in.
 */
function announce(index: RunIndex, arrivals: readonly string[]): string {
    const said = arrivals.flatMap((id) => {
        const node = index.nodes.get(id)?.node;

        if (node === undefined) {
            return [];
        }

        const from = node.handoff?.from;
        const giverEntry = typeof from === 'string' ? index.nodes.get(from) : undefined;
        const giver = giverEntry === undefined ? '' : nodeName(giverEntry.node);
        const text = dataText(node.handoff?.text);

        return [
            cutText(
                plainText(`Handoff ${giver ? `from ${giver} ` : ''}to ${nodeName(node)}${text ? `: ${text}` : ''}.`),
                ANNOUNCED_LENGTH,
            ),
        ];
    });
    const more = said.length - ANNOUNCED;

    return [...said.slice(0, ANNOUNCED), ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');
}

const subscribeToNothing = () => () => undefined;

/** What the tree remembers of the run it draws, afresh for a run with another root id. */
type RunView = {
    runId: string;
    /** The branches folded at first: the app's `defaultFolded` when the run came. */
    initial: ReadonlySet<string>;
    /** The branches the person has folded (true) or opened (false) since, by node id. */
    folds: ReadonlyMap<string, boolean>;
    /** The card the tree is drawn from, once the person opens a deep branch from there; null for the run. */
    drawnFrom: string | null;
    /** The card last selected, when the app does not hold the selection. */
    ownSelectedId: string | null;
    /** The card last focused. */
    focusedId: string | null;
};

const freshView = (runId: string, defaultFolded: readonly string[] | undefined): RunView => ({
    runId,
    initial: new Set(defaultFolded),
    folds: new Map(),
    drawnFrom: null,
    ownSelectedId: null,
    focusedId: null,
});

/**
 * A run as a tree of cards: the run at the root, its children side by side
 * beneath it in order, joined by connectors, each holding its own children
 * (a group its stages, a parallel stage its branches or items). Each card
 * shows its status and time, its whole branch's time for a card with
 * children, ticking while live, and what else its node carries. Branches
 * fold, a bar over the tree counts what is running, needs a person and has
 * failed, and a wide tree scrolls sideways in its own box.
 *
 * Ids are meant to be unique: each id is its first node's, depth first, and
 * a later node with the same id is left out, with what is under it, and
 * named in a warning in development. A run with another root id is another
 * run, drawn afresh with its own `defaultFolded`.
 */
export function RunTree({
    run,
    onSelect,
    selectedId,
    label,
    now: clock,
    onAnswer,
    answerError,
    onSteer,
    steerError,
    defaultFolded,
    timeZone,
    formatCost = formatDollars,
    className,
}: RunTreeProps) {
    const index = useMemo(() => indexRun(run), [run]);
    const rootEntry = index.nodes.get(run.id)!;
    const now = useNow(rootEntry.span.start !== null && rootEntry.span.live, clock);
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const zone = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    const arrivals = useHandoffArrivals(run);
    const lights = useMemo(() => lightHandoffs(index, arrivals), [index, arrivals]);
    /*
     | The live region says what arrived as it arrived. While it stays lit,
     | an update that grows a handoff's text changes the card, not what is
     | said, so a screen reader does not read the handoff out again.
     */
    const [spoken, setSpoken] = useState(() => ({ arrivals, text: announce(index, arrivals) }));
    let announcement = spoken.text;

    if (spoken.arrivals !== arrivals) {
        announcement = announce(index, arrivals);
        setSpoken({ arrivals, text: announcement });
    }

    const warned = useRef('');
    const [stored, setView] = useState(() => freshView(run.id, defaultFolded));
    let view = stored;

    /* By Object.is, as the turns hook compares: a run id of NaN is the same run drawn again. */
    if (!Object.is(view.runId, run.id)) {
        view = freshView(run.id, defaultFolded);
        setView(view);
    }

    /*
     | A development warning, once for each set of ids given twice: it names
     | the first 20, its controls written as escapes, and counts the rest. A
     | production build does none of this work.
     */
    useEffect(() => {
        if (index.duplicates.length === 0 || !isDevelopment()) {
            return;
        }

        const ids = [...new Set(index.duplicates)];
        const key = JSON.stringify(ids);

        if (key === warned.current) {
            return;
        }

        warned.current = key;

        console.warn(
            `RunTree: ${nameIds(ids)} ${ids.length === 1 ? 'is an id' : 'are ids'} of more than one node. Each id keeps its first node, depth first; the later ones are left out, with what is under them.`,
        );
    }, [index]);

    const { register, focus } = useTreeItems();
    const latest = useRef({ onSelect, onAnswer, onSteer });

    useLayoutEffect(() => {
        latest.current = { onSelect, onAnswer, onSteer };
    });

    const setFolded = useCallback(
        (id: string, folded: boolean) =>
            setView((current) => ({ ...current, folds: new Map(current.folds).set(id, folded) })),
        [],
    );
    /** The card to focus once the tree is drawn from it, as the one that opened it has gone. */
    const focusOnceDrawn = useRef<string | null>(null);
    const openFrom = useCallback((id: string) => {
        focusOnceDrawn.current = id;
        setView((current) => ({ ...current, drawnFrom: id, focusedId: id }));
    }, []);
    const takeTabStop = useCallback((id: string) => setView((current) => ({ ...current, focusedId: id })), []);
    const select = useCallback((node: RunNode) => {
        setView((current) => ({ ...current, ownSelectedId: node.id }));
        latest.current.onSelect?.(node);
    }, []);
    /*
     | What was sent, held here by target (see `targetOf`), not in the
     | buttons, so a button drawn again (its card folded and opened, or the
     | tree drawn from another card) still waits on what it sent, until the
     | host passes a new error, the node moves on, or another run comes.
     */
    /* A host's message is text: anything else, such as an `Error`, is no message. */
    const answerSaid = dataText(answerError) || null;
    const steerSaid = dataText(steerError) || null;
    const keep = useContext(RunTreeKeepContext);
    const answers = useActionLatch<RunAnswer>(answerSaid, run.id, keep?.answers);
    const steers = useActionLatch<RunSteer['type']>(steerSaid, run.id, keep?.steers);
    const { turnOf, note } = useTurns(index, run.id, { keep: keep?.turns });
    /* Each Stop is a target of its own, as no Stop is held: the latch only says which card a message is for. */
    const stops = useRef(0);
    const sendAnswer = answers.send;
    const sendSteer = steers.send;
    const answer = useCallback(
        (node: RunNode, given: RunAnswer) => {
            sendAnswer(targetOf(node, 'answer', 0), given, () => latest.current.onAnswer?.(node, given));
        },
        [sendAnswer],
    );
    const steer = useCallback(
        (node: RunNode, given: RunSteer) => {
            const turn = given.type === 'stop' ? (stops.current += 1) : note(node);

            sendSteer(targetOf(node, given.type, turn), given.type, () => latest.current.onSteer?.(node, given));
        },
        [sendSteer, note],
    );
    const actions = useMemo<TreeActions>(
        () => ({
            place: run.id,
            sentAnswer: (node) => answers.pending(targetOf(node, 'answer', 0)),
            retrying: (node) => steers.pending(targetOf(node, 'retry', turnOf(node))) !== null,
            failures: steers.count,
            answerError: failureOf(answers),
            steerError: failureOf(steers),
        }),
        [run.id, answers, steers, turnOf],
    );

    /*
     | The guards of the buttons that answer or steer measure from the
     | viewport, after each commit here while the pointer is over the tree,
     | and take each place afresh on a scroll and as the pointer comes in
     | (see `useSettleLayout`). So a card that unfolds beside a button, an
     | alert over the tree, or the host's page growing above it makes it
     | wait, and a scroll does not.
     */
    const frame = useRef<HTMLDivElement>(null);
    const settle = useSettleLayout(frame);
    /*
     | Folding is decided here and in each card as they draw, from this
     | render's run: the card the tree is drawn from, the app's
     | `defaultFolded`, the card budget, and what the person opened or
     | folded. No effect decides it, so a run that grows deep or wide in an
     | update is drawn folded in its first commit.
     */
    const { initial, folds } = view;
    const top = view.drawnFrom !== null && index.nodes.has(view.drawnFrom) ? view.drawnFrom : run.id;
    const topEntry = index.nodes.get(top)!;
    const walked = useMemo(() => budgetFolds(index, top, initial, folds), [index, top, initial, folds]);
    /* The same set while its members are, so a fold that changes none draws again only its own card. */
    const lastBudget = useRef(walked);
    const budget = sameMembers(lastBudget.current, walked) ? lastBudget.current : walked;
    const fold = useMemo<FoldRule>(() => ({ initial, budget }), [initial, budget]);

    useLayoutEffect(() => {
        lastBudget.current = budget;
    });
    const isFolded = useCallback(
        (id: string) => {
            const entry = index.nodes.get(id);

            return entry !== undefined && foldedBy(fold, entry, entry.depth - topEntry.depth, folds.get(id));
        },
        [index, fold, folds, topEntry],
    );
    const selectable = onSelect !== undefined || selectedId !== undefined;
    const appSelectedId = selectedId !== undefined ? selectedId : view.ownSelectedId;
    const tabStop = shownCard(index, isFolded, view.focusedId ?? appSelectedId ?? top, top) ?? top;
    const state = useMemo<TreeState>(
        () => ({ runId: run.id, folds, selectedId: selectable ? appSelectedId : null, tabStop, lights }),
        [run.id, folds, selectable, appSelectedId, tabStop, lights],
    );
    const [store] = useState(() => createTreeStore(state));

    useLayoutEffect(() => store.set(state), [store, state]);
    useLayoutEffect(() => {
        const id = focusOnceDrawn.current;

        if (id !== null) {
            focusOnceDrawn.current = null;
            focus(id);
        }
    });

    const [canSelect, canAnswer, canSteer] = [onSelect !== undefined, onAnswer !== undefined, onSteer !== undefined];
    const hasNow = now !== null;
    const titleZone = zone ?? (hydrated ? undefined : 'UTC');
    const context = useMemo<TreeContext>(
        () => ({
            index,
            runId: run.id,
            store,
            fold,
            setFolded,
            openFrom,
            select: canSelect ? select : undefined,
            selectable,
            register,
            focusItem: focus,
            takeTabStop,
            onAnswer: canAnswer ? answer : undefined,
            onSteer: canSteer ? steer : undefined,
            timeZone: titleZone,
            formatCost,
            hasNow,
        }),
        [index, run.id, store, fold, setFolded, openFrom, canSelect, select, selectable, register, focus, takeTabStop, canAnswer, answer, canSteer, steer, titleZone, formatCost, hasNow],
    );

    /** The tree's keys, on a card only: a key pressed on a card's button is the button's. */
    const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
        const target = event.target as HTMLElement;

        if (target.getAttribute('role') !== 'treeitem') {
            return;
        }

        const id = target.dataset.nodeId;
        const entry = id === undefined ? undefined : index.nodes.get(id);

        if (id === undefined || entry === undefined) {
            return;
        }

        const hasChildren = entry.children.length > 0;
        const open = hasChildren && !isFolded(id);
        const shown = () => shownNodes(index, isFolded, top);

        switch (event.key) {
            case 'ArrowDown': {
                const order = shown();

                focus(order[order.indexOf(id) + 1]);
                break;
            }
            case 'ArrowUp': {
                const order = shown();

                focus(order[order.indexOf(id) - 1]);
                break;
            }
            case 'ArrowRight':
                if (hasChildren && !open) {
                    if (entry.depth - topEntry.depth >= FOLD_DEPTH) {
                        openFrom(id);
                    } else {
                        setFolded(id, false);
                    }
                } else if (open) {
                    focus(entry.children[0].id);
                }
                break;
            case 'ArrowLeft':
                if (open) {
                    setFolded(id, true);
                } else if (id !== top) {
                    focus(entry.parent ?? undefined);
                }
                break;
            case 'Home':
                focus(top);
                break;
            case 'End': {
                const order = shown();

                focus(order[order.length - 1]);
                break;
            }
            case 'Enter':
            case ' ':
                if (!context.select) {
                    return;
                }
                context.select(entry.node);
                break;
            default:
                return;
        }

        event.preventDefault();
    };

    /* A message on nothing sent in this run, or on a card not drawn (folded, over the budget, gone, or above where the tree is drawn from), shows over the tree. */
    const unplaced = (text: string | null, placed: { id: unknown } | null) =>
        text && (placed === null || shownCard(index, isFolded, placed.id as string, top) !== placed.id) ? text : null;
    const answerUnplaced = unplaced(answerSaid, actions.answerError);
    const steerUnplaced = unplaced(steerSaid, actions.steerError);

    return (
        <RunTreeContext.Provider value={context}>
            <RunTreeActionsContext.Provider value={actions}>
                <SettleLayoutContext.Provider value={settle.layout}>
                    <RunTreeNowContext.Provider value={now}>
                        <div
                            ref={frame}
                            data-slot="run-tree"
                            className={cn('flex min-w-0 flex-col gap-3', className)}
                            onPointerEnter={settle.onPointerEnter}
                            onPointerLeave={settle.onPointerLeave}
                        >
                            <Summary index={index} formatCost={formatCost} />
                            {answerUnplaced ? <NotTaken title="The answer was not taken" text={answerUnplaced} /> : null}
                            {steerUnplaced ? <NotTaken title="The step was not steered" text={steerUnplaced} /> : null}
                            {!Object.is(top, run.id) ? <LevelsAbove index={index} top={topEntry} openFrom={openFrom} /> : null}
                            <div data-slot="run-tree-scroller" className="overflow-x-auto pb-4">
                                <ul
                                    role="tree"
                                    aria-label={plainText(label ?? nodeName(run))}
                                    onKeyDown={onKeyDown}
                                    className="flex w-max min-w-full justify-start p-2"
                                >
                                    <Branch id={top} level={1} position={1} siblings={1} />
                                </ul>
                                {rootEntry.children.length === 0 ? (
                                    <p className="mt-3 text-sm text-muted-foreground">No steps yet.</p>
                                ) : null}
                            </div>
                            <p data-slot="run-tree-announcer" aria-live="polite" className="sr-only">
                                {announcement}
                            </p>
                        </div>
                    </RunTreeNowContext.Provider>
                </SettleLayoutContext.Provider>
            </RunTreeActionsContext.Provider>
        </RunTreeContext.Provider>
    );
}
