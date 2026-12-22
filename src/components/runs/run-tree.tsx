import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, MouseEvent } from 'react';
import { formatCost as formatDollars, formatTokens } from '../../lib/runs/format';
import { lightHandoffs, useHandoffArrivals } from '../../lib/runs/handoffs';
import type { BusPoint, BusSpan, ConnectorLights } from '../../lib/runs/handoffs';
import { mostUrgent, statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { countStatuses, flattenRun, rollUpTotals, runsLive } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunNode, RunStatus, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { Badge, badgeVariants } from '../badge';
import { cardDescriptionIds, isMuted, RunTreeCard } from './run-tree-card';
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
     * while anything in it is live.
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
     * moment with no offset is read as UTC whatever this is.
     */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    className?: string;
};

type TreeContext = {
    now: number;
    /** Every node of the run, by id. */
    nodes: ReadonlyMap<string, RunNode>;
    folded: ReadonlySet<string>;
    toggleFold: (id: string) => void;
    /** Selects a node; undefined when the app passes no onSelect. */
    select?: (node: RunNode) => void;
    /** True when the tree shows a selection: the app takes one, or names one. */
    selectable: boolean;
    selectedId: string | null;
    /** The connectors lit for the handoffs that just arrived. */
    lights: ConnectorLights;
    /** Keeps each card's tree item, by node id, for the keyboard to move focus to. */
    register: (id: string, element: HTMLElement | null) => ItemCleanup;
    /** Moves focus to a card's tree item. */
    focusItem: (id: string | undefined) => void;
    /**
     * The card that is the tree's one Tab stop: the card last focused, or
     * at first the selected one or the run, or the nearest card shown over
     * it once it is folded away. Only its own buttons are in the Tab order.
     */
    tabStop: string;
    /** Makes a card the tree's Tab stop, as it or one of its buttons takes focus. */
    takeTabStop: (id: string) => void;
    onAnswer?: RunTreeProps['onAnswer'];
    onSteer?: RunTreeProps['onSteer'];
    timeZone?: string;
    formatCost: (amount: number) => string;
};

const RunTreeContext = createContext<TreeContext | null>(null);

function useTree(): TreeContext {
    return useContext(RunTreeContext)!;
}

/** A lit connector: solid, in the info colour, pulsing where motion is welcome. */
const LIT_LINE = 'border-solid border-info motion-safe:animate-pulse';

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
                    className="absolute top-0 left-0 w-[7.5rem] border-t border-muted-foreground/40"
                />
            ) : null}
            {position < siblings ? (
                <span
                    aria-hidden="true"
                    data-part="bus-right"
                    className="absolute top-0 left-[7.5rem] right-0 border-t border-muted-foreground/40"
                />
            ) : null}
            <span
                aria-hidden="true"
                data-part="drop"
                data-lit={lit || undefined}
                className={cn(
                    'absolute top-0 left-[7.5rem] h-6 border-l border-muted-foreground/40',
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
 * measures from its own place in the list, so a branch unfolded while lit
 * shows it at once, and again whenever the list or a card in it changes
 * size, as a fold elsewhere moves the drops.
 */
function LitBus({ span }: { span: BusSpan }) {
    const self = useRef<HTMLSpanElement>(null);
    const [box, setBox] = useState<{ left: number; width: number } | null>(null);

    useLayoutEffect(() => {
        const list = self.current?.parentElement;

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
 * what the branch holds, and, folded, takes the colour of the most urgent
 * status it hides, so a gate or a failure inside still shows.
 */
function FoldButton({ node, open, tabIndex }: { node: RunNode; open: boolean; tabIndex: number }) {
    const { toggleFold } = useTree();
    const hidden = flattenRun(node).slice(1);
    const urgent: RunStatus = mostUrgent(hidden.map((part) => part.status)) ?? 'done';
    const Icon = open ? ChevronUpIcon : ChevronDownIcon;
    const label = open
        ? `Fold ${node.name}, ${hidden.length} inside`
        : `Unfold ${node.name}, ${hidden.length} inside${urgent === 'done' ? '' : `, most urgent: ${statusLabel(urgent)}`}`;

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
                open && 'bg-card text-muted-foreground hover:text-foreground',
            )}
        >
            <Icon aria-hidden="true" />
            {hidden.length}
        </button>
    );
}

type BranchProps = {
    node: RunNode;
    level: number;
    position: number;
    siblings: number;
};

function Branch({ node, level, position, siblings }: BranchProps) {
    const tree = useTree();
    const idBase = useId();
    const { register } = tree;
    const ref = useCallback((element: HTMLElement | null) => register(node.id, element), [register, node.id]);
    const { focusItem } = tree;
    const handBackFocus = useCallback(() => focusItem(node.id), [focusItem, node.id]);
    const tabStop = tree.tabStop === node.id;
    const buttonTabIndex = tabStop ? 0 : -1;
    /** The card, or one of its own buttons, taking focus makes it the Tab stop; a card under it does not. */
    const onFocus = (event: FocusEvent<HTMLLIElement>) => {
        if ((event.target as Element).closest('[role="treeitem"]') === event.currentTarget) {
            tree.takeTabStop(node.id);
        }
    };
    const children = node.children ?? [];
    const bus = tree.lights.buses.get(node.id);
    const open = children.length > 0 && !tree.folded.has(node.id);
    const giver = node.handoff?.from ? (tree.nodes.get(node.handoff.from)?.name ?? null) : null;
    const selected = tree.selectable && tree.selectedId === node.id;
    const select = tree.select;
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
            data-node-id={node.id}
            aria-selected={tree.selectable ? selected : undefined}
            aria-level={level}
            aria-posinset={position}
            aria-setsize={siblings}
            aria-expanded={children.length > 0 ? open : undefined}
            aria-label={`${node.name}, ${statusLabel(node.status)}`}
            aria-describedby={cardDescriptionIds(node, tree.now, idBase)}
            className={cn(
                'relative flex flex-col items-start outline-none',
                level > 1 && 'pt-6 pr-4',
                children.length > 0 && !open && 'pb-3',
                '[&:focus-visible>[data-slot=run-tree-card]]:ring-[3px] [&:focus-visible>[data-slot=run-tree-card]]:ring-ring/50',
            )}
        >
            {level > 1 ? (
                <Connectors
                    position={position}
                    siblings={siblings}
                    muted={isMuted(node)}
                    lit={tree.lights.drops.has(node.id)}
                />
            ) : null}
            <RunTreeCard
                node={node}
                now={tree.now}
                giverName={giver}
                idBase={idBase}
                formatCost={tree.formatCost}
                timeZone={tree.timeZone}
                onClick={onClick}
                lit={tree.lights.cards.has(node.id)}
                className={cn(select && 'cursor-pointer', selected && 'ring-2 ring-primary')}
                status={
                    opensReason(node, tree) ? (
                        <ReasonStatus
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
                {children.length > 0 ? <FoldButton node={node} open={open} tabIndex={buttonTabIndex} /> : null}
            </RunTreeCard>
            {open ? (
                <>
                    <span
                        aria-hidden="true"
                        data-part="stub"
                        data-lit={tree.lights.stubs.has(node.id) || undefined}
                        className={cn(
                            'ml-[7.5rem] h-6 border-l border-muted-foreground/40',
                            tree.lights.stubs.has(node.id) && LIT_LINE,
                        )}
                    />
                    <ul role="group" className="relative flex items-start">
                        {bus ? <LitBus span={bus} /> : null}
                        {children.map((child, index) => (
                            <Branch
                                key={child.id}
                                node={child}
                                level={level + 1}
                                position={index + 1}
                                siblings={children.length}
                            />
                        ))}
                    </ul>
                </>
            ) : null}
        </li>
    );
}

/** The cards shown, in reading order (depth first, a folded branch's cards left out), each with its parent. */
function shownNodes(root: RunNode, folded: ReadonlySet<string>): { node: RunNode; parent: RunNode | null }[] {
    const shown: { node: RunNode; parent: RunNode | null }[] = [];
    const visit = (node: RunNode, parent: RunNode | null) => {
        shown.push({ node, parent });

        if (!folded.has(node.id)) {
            node.children?.forEach((child) => visit(child, node));
        }
    };

    visit(root, null);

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
function Summary({ run, formatCost }: { run: RunNode; formatCost: (amount: number) => string }) {
    const counts = countStatuses(run);
    const totals = rollUpTotals(run);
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
}

/**
 * A run as a tree of cards: the run at the root, its children side by side
 * beneath it in order, joined by connectors, each holding its own children
 * (a group its stages, a parallel stage its branches or items). Each card
 * shows its status and time, its whole branch's time for a card with
 * children, ticking while live, and what else its node carries. Branches
 * fold, a bar over the tree counts what is running, needs a person and has
 * failed, and a wide tree scrolls sideways in its own box.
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
    const now = useNow(runsLive(run), clock);
    const nodes = useMemo(() => new Map(flattenRun(run).map((node) => [node.id, node])), [run]);
    const parents = useMemo(
        () => new Map(flattenRun(run).flatMap((node) => (node.children ?? []).map((child) => [child.id, node.id] as const))),
        [run],
    );
    const arrivals = useHandoffArrivals(run);
    const lights = useMemo(() => lightHandoffs(run, arrivals), [run, arrivals]);
    const announcement = arrivals
        .map((id) => nodes.get(id))
        .filter((node): node is RunNode => node !== undefined)
        .map((node) => {
            const giver = node.handoff?.from ? nodes.get(node.handoff.from)?.name : undefined;
            const text = node.handoff?.text ? `: ${node.handoff.text}` : '';

            return `Handoff ${giver ? `from ${giver} ` : ''}to ${node.name}${text}.`;
        })
        .join(' ');
    const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set(defaultFolded));
    const [ownSelectedId, setOwnSelectedId] = useState<string | null>(null);
    const { register, focus } = useTreeItems();
    const [focusedId, setFocusedId] = useState<string | null>(null);
    const toggleFold = (id: string) =>
        setFolded((current) => {
            const next = new Set(current);

            if (!next.delete(id)) {
                next.add(id);
            }

            return next;
        });
    const select = onSelect
        ? (node: RunNode) => {
              setOwnSelectedId(node.id);
              onSelect(node);
          }
        : undefined;
    const appSelectedId = selectedId !== undefined ? selectedId : ownSelectedId;
    const shown = new Set(shownNodes(run, folded).map(({ node }) => node.id));
    let tabStop: string | undefined = focusedId ?? appSelectedId ?? run.id;

    while (tabStop !== undefined && !shown.has(tabStop)) {
        tabStop = parents.get(tabStop);
    }

    const context: TreeContext = {
        now,
        nodes,
        folded,
        toggleFold,
        select,
        selectable: select !== undefined || selectedId !== undefined,
        selectedId: appSelectedId,
        lights,
        register,
        focusItem: focus,
        tabStop: tabStop ?? run.id,
        takeTabStop: setFocusedId,
        onAnswer,
        onSteer,
        timeZone,
        formatCost,
    };

    /** The tree's keys, on a card only: a key pressed on a card's button is the button's. */
    const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
        const target = event.target as HTMLElement;

        if (target.getAttribute('role') !== 'treeitem') {
            return;
        }

        const shown = shownNodes(run, folded);
        const index = shown.findIndex(({ node }) => node.id === target.dataset.nodeId);

        if (index === -1) {
            return;
        }

        const { node, parent } = shown[index];
        const hasChildren = (node.children?.length ?? 0) > 0;
        const open = hasChildren && !folded.has(node.id);
        switch (event.key) {
            case 'ArrowDown':
                focus(shown[index + 1]?.node.id);
                break;
            case 'ArrowUp':
                focus(shown[index - 1]?.node.id);
                break;
            case 'ArrowRight':
                if (hasChildren && !open) {
                    toggleFold(node.id);
                } else if (open) {
                    focus(node.children![0].id);
                }
                break;
            case 'ArrowLeft':
                if (open) {
                    toggleFold(node.id);
                } else {
                    focus(parent?.id);
                }
                break;
            case 'Home':
                focus(shown[0].node.id);
                break;
            case 'End':
                focus(shown[shown.length - 1].node.id);
                break;
            case 'Enter':
            case ' ':
                if (!select) {
                    return;
                }
                select(node);
                break;
            default:
                return;
        }

        event.preventDefault();
    };

    return (
        <RunTreeContext.Provider value={context}>
            <div data-slot="run-tree" className={cn('flex min-w-0 flex-col gap-3', className)}>
                <Summary run={run} formatCost={formatCost} />
                <div data-slot="run-tree-scroller" className="overflow-x-auto pb-4">
                    <ul
                        role="tree"
                        aria-label={label ?? run.name}
                        onKeyDown={onKeyDown}
                        className="flex w-max min-w-full justify-start p-1"
                    >
                        <Branch node={run} level={1} position={1} siblings={1} />
                    </ul>
                    {(run.children?.length ?? 0) === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">No steps yet.</p>
                    ) : null}
                </div>
                <p data-slot="run-tree-announcer" aria-live="polite" className="sr-only">
                    {announcement}
                </p>
            </div>
        </RunTreeContext.Provider>
    );
}
