import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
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
import { formatCost as formatDollars, formatTokens, resolveTimeZone } from '../../lib/runs/format';
import { lightHandoffs, useHandoffArrivals } from '../../lib/runs/handoffs';
import type { BusPoint, BusSpan, ConnectorLights } from '../../lib/runs/handoffs';
import { statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { cutText, plainText } from '../../lib/runs/text';
import { indexRun } from '../../lib/runs/tree';
import type { RunIndex, RunIndexEntry } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunNode, RunStatus, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { Badge, badgeVariants } from '../badge';
import { cardDescriptionIds, isMuted, RunTreeCard, RunTreeNowContext } from './run-tree-card';
import { opensReason, ReasonStatus, SteerButtons } from './run-tree-reason';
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
     * dialog only when this is given.
     */
    onAnswer?: (node: RunNode, answer: RunAnswer) => void;
    /**
     * Steers a card: Stop on a live card, Retry on a failed or stopped one.
     * The buttons show only when this is given.
     */
    onSteer?: (node: RunNode, steer: RunSteer) => void;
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
 * How deep a branch draws open: a card this many levels under the root, or
 * deeper, starts folded, as a stub that counts what is nested in it and
 * opens one level at a time. React commits nested elements by recursion of
 * its own, so a chain drawn open overflows the stack, however the tree
 * walks its data, a few hundred levels down: past about 500 in Chromium,
 * where the tab can crash, and 460 in jsdom. 64 is well under that, and
 * deeper than a reader follows.
 */
export const FOLD_DEPTH = 64;

/**
 * What changes as a person moves about the tree: what is folded, what is
 * selected, which card is the Tab stop, and what is lit. Each card reads
 * only its own part of it (see `useBranchFlags`), so a move draws again the
 * cards it changes, not every card.
 */
type TreeState = {
    isFolded: (id: string) => boolean;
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
const FOLDED = 4;
const LIT_CARD = 8;
const LIT_DROP = 16;
const LIT_STUB = 32;

/** A card's part of the tree's state, as bits, so it draws again only when its own part changes. */
function useBranchFlags(store: TreeStore, id: string): number {
    const read = () => {
        const { tabStop, selectedId, isFolded, lights } = store.get();

        return (
            (tabStop === id ? TAB_STOP : 0) |
            (selectedId === id ? SELECTED : 0) |
            (isFolded(id) ? FOLDED : 0) |
            (lights.cards.has(id) ? LIT_CARD : 0) |
            (lights.drops.has(id) ? LIT_DROP : 0) |
            (lights.stubs.has(id) ? LIT_STUB : 0)
        );
    };

    return useSyncExternalStore(store.subscribe, read, read);
}

/** The lit stretch of a card's children's bus, when one is lit. */
function useLitBus(store: TreeStore, id: string): BusSpan | undefined {
    const read = () => store.get().lights.buses.get(id);

    return useSyncExternalStore(store.subscribe, read, read);
}

/** What does not change as a person moves about the tree: the run, and how to act on it. */
type TreeContext = {
    index: RunIndex;
    store: TreeStore;
    toggleFold: (id: string) => void;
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

/** A line between cards: full-strength muted-foreground, 3:1 or more against the page in both themes. */
const LINE = 'border-muted-foreground';

/**
 * A lit connector: solid, in the info colour lines take, pulsing where
 * motion is welcome, and 3:1 or more in both themes at the faintest of its
 * pulse.
 */
const LIT_LINE = 'border-solid border-info-line motion-safe:animate-lit-pulse';

/**
 * The focused card's outline, outside it: 3:1 or more in both themes, and
 * apart from the selection's ring, so a selected card with focus shows both.
 * It is offset 4px, past the ring's 2px, so a gap of the page lies between
 * them; the tree's padding leaves it room.
 */
const FOCUS_OUTLINE =
    '[&:focus-visible>[data-slot=run-tree-card]]:outline-2 [&:focus-visible>[data-slot=run-tree-card]]:outline-offset-4 [&:focus-visible>[data-slot=run-tree-card]]:outline-foreground';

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
 * colour or no colour. Past `FOLD_DEPTH`, folded, it says how many more are
 * nested.
 */
function FoldButton({ entry, open, tabIndex }: { entry: RunIndexEntry; open: boolean; tabIndex: number }) {
    const { toggleFold } = useTree();
    const { node, size: hidden } = entry;
    const urgent: RunStatus = entry.urgent ?? 'done';
    const name = plainText(node.name);
    const Icon = open ? ChevronUpIcon : ChevronDownIcon;
    const UrgentIcon = statusIcon(urgent);
    const label = open
        ? `Fold ${name}, ${hidden} inside`
        : `Unfold ${name}, ${hidden} inside${urgent === 'done' ? '' : `, most urgent: ${statusLabel(urgent)}`}`;

    return (
        <button
            type="button"
            data-part="fold"
            data-status={open ? undefined : urgent}
            aria-expanded={open}
            aria-label={label}
            title={label}
            tabIndex={tabIndex}
            onClick={() => toggleFold(node.id)}
            className={cn(
                badgeVariants({ variant: open ? 'outline' : statusBadgeVariant(urgent) }),
                'absolute -bottom-3 left-1/2 z-10 -translate-x-1/2 cursor-pointer gap-0.5 rounded-full px-1.5',
                'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground',
                open && 'bg-card text-muted-foreground hover:text-foreground',
            )}
        >
            <Icon aria-hidden="true" />
            {open ? null : <UrgentIcon aria-hidden="true" data-status-icon={urgent} />}
            {!open && entry.depth >= FOLD_DEPTH ? `${hidden} more nested` : hidden}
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
    const flags = useBranchFlags(store, id);
    const bus = useLitBus(store, id);
    const idBase = useId();
    const ref = useCallback((element: HTMLElement | null) => register(id, element), [register, id]);
    const handBackFocus = useCallback(() => focusItem(id), [focusItem, id]);
    const entry = tree.index.nodes.get(id);

    if (entry === undefined) {
        return null;
    }

    const { node, children } = entry;
    const buttonTabIndex = flags & TAB_STOP ? 0 : -1;
    const open = children.length > 0 && !(flags & FOLDED);
    const selected = (flags & SELECTED) !== 0;
    const giverId = node.handoff?.from;
    const giver = typeof giverId === 'string' ? (tree.index.nodes.get(giverId)?.node.name ?? null) : null;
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
            aria-label={`${plainText(node.name)}, ${statusLabel(node.status)}`}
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
                className={cn(select && 'cursor-pointer', selected && 'ring-2 ring-primary')}
                status={
                    opensReason(node, tree) ? (
                        /*
                         | Keyed by status: the button belongs to the status it
                         | shows, so one that moves on (an answer, a retry) takes
                         | its button and dialog with it, and focus goes back to
                         | the card, even when the card keeps its reason.
                         */
                        <ReasonStatus
                            key={node.status}
                            node={node}
                            onAnswer={tree.onAnswer}
                            onSteer={tree.onSteer}
                            handBackFocus={handBackFocus}
                            tabIndex={buttonTabIndex}
                        />
                    ) : undefined
                }
            >
                <SteerButtons
                    node={node}
                    onSteer={tree.onSteer}
                    handBackFocus={handBackFocus}
                    tabIndex={buttonTabIndex}
                />
                {children.length > 0 ? <FoldButton entry={entry} open={open} tabIndex={buttonTabIndex} /> : null}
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

/** The cards shown, in reading order: depth first, a folded branch's cards left out. */
function shownNodes(index: RunIndex, isFolded: (id: string) => boolean): string[] {
    const shown: string[] = [];
    const stack = [index.root.id];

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
 * the outermost folded card over it. Null for an id not in the run. The
 * walk up takes at most as many steps as the run has nodes.
 */
function shownCard(index: RunIndex, isFolded: (id: string) => boolean, id: string): string | null {
    const entry = index.nodes.get(id);

    if (entry === undefined) {
        return null;
    }

    let shown = id;
    let steps = 0;

    for (let parent = entry.parent; parent !== null; parent = index.nodes.get(parent)?.parent ?? null) {
        steps += 1;

        if (steps > index.nodes.size) {
            return null;
        }

        if (isFolded(parent)) {
            shown = parent;
        }
    }

    return shown;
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
 * arrived, so one update cannot flood a screen reader.
 */
function announce(index: RunIndex, arrivals: readonly string[]): string {
    const said = arrivals.flatMap((id) => {
        const node = index.nodes.get(id)?.node;

        if (node === undefined) {
            return [];
        }

        const from = node.handoff?.from;
        const giver = typeof from === 'string' ? index.nodes.get(from)?.node.name : undefined;
        const text = node.handoff?.text ? `: ${node.handoff.text}` : '';

        return [cutText(plainText(`Handoff ${giver ? `from ${giver} ` : ''}to ${node.name}${text}.`), ANNOUNCED_LENGTH)];
    });
    const more = said.length - ANNOUNCED;

    return [...said.slice(0, ANNOUNCED), ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');
}

/** True outside a production build: a bundler writes the build's NODE_ENV in, and a page with none has no process. */
function isDevelopment(): boolean {
    try {
        return process.env.NODE_ENV !== 'production';
    } catch {
        return true;
    }
}

const subscribeToNothing = () => () => undefined;

/** What the tree remembers of the run it draws, afresh for a run with another root id. */
type RunView = {
    runId: string;
    /** The branches folded at first: the app's `defaultFolded` when the run came. */
    initial: ReadonlySet<string>;
    /** The branches folded or unfolded since, from how they started. */
    toggled: ReadonlySet<string>;
    /** The card last selected, when the app does not hold the selection. */
    ownSelectedId: string | null;
    /** The card last focused. */
    focusedId: string | null;
};

const freshView = (runId: string, defaultFolded: readonly string[] | undefined): RunView => ({
    runId,
    initial: new Set(defaultFolded),
    toggled: new Set(),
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
    onSteer,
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
    const announcement = useMemo(() => announce(index, arrivals), [index, arrivals]);
    const warned = useRef('');
    const [stored, setView] = useState(() => freshView(run.id, defaultFolded));
    let view = stored;

    if (view.runId !== run.id) {
        view = freshView(run.id, defaultFolded);
        setView(view);
    }

    useEffect(() => {
        const ids = [...new Set(index.duplicates)];
        const key = JSON.stringify(ids);

        if (ids.length > 0 && key !== warned.current && isDevelopment()) {
            warned.current = key;
            console.warn(
                `RunTree: ${ids.map((id) => JSON.stringify(id)).join(', ')} ${ids.length === 1 ? 'is an id' : 'are ids'} of more than one node. Each id keeps its first node, depth first; the later ones are left out, with what is under them.`,
            );
        }
    }, [index]);

    const { register, focus } = useTreeItems();
    const latest = useRef({ onSelect, onAnswer, onSteer });

    useLayoutEffect(() => {
        latest.current = { onSelect, onAnswer, onSteer };
    });

    const toggleFold = useCallback(
        (id: string) =>
            setView((current) => {
                const toggled = new Set(current.toggled);

                if (!toggled.delete(id)) {
                    toggled.add(id);
                }

                return { ...current, toggled };
            }),
        [],
    );
    const takeTabStop = useCallback((id: string) => setView((current) => ({ ...current, focusedId: id })), []);
    const select = useCallback((node: RunNode) => {
        setView((current) => ({ ...current, ownSelectedId: node.id }));
        latest.current.onSelect?.(node);
    }, []);
    const answer = useCallback((node: RunNode, given: RunAnswer) => latest.current.onAnswer?.(node, given), []);
    const steer = useCallback((node: RunNode, given: RunSteer) => latest.current.onSteer?.(node, given), []);
    const { initial, toggled } = view;
    const isFolded = useCallback(
        (id: string) => {
            const entry = index.nodes.get(id);

            if (entry === undefined || entry.children.length === 0) {
                return false;
            }

            return (initial.has(id) || entry.depth >= FOLD_DEPTH) !== toggled.has(id);
        },
        [index, initial, toggled],
    );
    const selectable = onSelect !== undefined || selectedId !== undefined;
    const appSelectedId = selectedId !== undefined ? selectedId : view.ownSelectedId;
    const tabStop = shownCard(index, isFolded, view.focusedId ?? appSelectedId ?? run.id) ?? run.id;
    const state = useMemo<TreeState>(
        () => ({ isFolded, selectedId: selectable ? appSelectedId : null, tabStop, lights }),
        [isFolded, selectable, appSelectedId, tabStop, lights],
    );
    const [store] = useState(() => createTreeStore(state));

    useLayoutEffect(() => store.set(state), [store, state]);

    const [canSelect, canAnswer, canSteer] = [onSelect !== undefined, onAnswer !== undefined, onSteer !== undefined];
    const hasNow = now !== null;
    const titleZone = zone ?? (hydrated ? undefined : 'UTC');
    const context = useMemo<TreeContext>(
        () => ({
            index,
            store,
            toggleFold,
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
        [index, store, toggleFold, canSelect, select, selectable, register, focus, takeTabStop, canAnswer, answer, canSteer, steer, titleZone, formatCost, hasNow],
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
        const shown = () => shownNodes(index, isFolded);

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
                    toggleFold(id);
                } else if (open) {
                    focus(entry.children[0].id);
                }
                break;
            case 'ArrowLeft':
                if (open) {
                    toggleFold(id);
                } else {
                    focus(entry.parent ?? undefined);
                }
                break;
            case 'Home':
                focus(run.id);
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

    return (
        <RunTreeContext.Provider value={context}>
            <RunTreeNowContext.Provider value={now}>
                <div data-slot="run-tree" className={cn('flex min-w-0 flex-col gap-3', className)}>
                    <Summary index={index} formatCost={formatCost} />
                    <div data-slot="run-tree-scroller" className="overflow-x-auto pb-4">
                        <ul
                            role="tree"
                            aria-label={plainText(label ?? run.name)}
                            onKeyDown={onKeyDown}
                            className="flex w-max min-w-full justify-start p-2"
                        >
                            <Branch id={run.id} level={1} position={1} siblings={1} />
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
        </RunTreeContext.Provider>
    );
}
