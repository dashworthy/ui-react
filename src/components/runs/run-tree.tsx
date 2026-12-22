import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import { createContext, useContext, useId, useMemo, useState } from 'react';
import { formatCost as formatDollars, formatTokens } from '../../lib/runs/format';
import { mostUrgent, statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { countStatuses, flattenRun, rollUpTotals, runsLive } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunNode, RunStatus, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { Badge, badgeVariants } from '../badge';
import { isMuted, RunTreeCard } from './run-tree-card';
import { opensReason, ReasonStatus, SteerButtons } from './run-tree-reason';

export type RunTreeProps = {
    /** The run: the root card, with its stages, groups, branches and commands under it. */
    run: RunNode;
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
    /** The IANA zone a time's start and end are given in; the viewer's own by default. */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    className?: string;
};

type TreeContext = {
    now: number;
    names: ReadonlyMap<string, string>;
    folded: ReadonlySet<string>;
    toggleFold: (id: string) => void;
    onAnswer?: RunTreeProps['onAnswer'];
    onSteer?: RunTreeProps['onSteer'];
    timeZone?: string;
    formatCost: (amount: number) => string;
};

const RunTreeContext = createContext<TreeContext | null>(null);

function useTree(): TreeContext {
    return useContext(RunTreeContext)!;
}

/** The lines into a child: its half of the bus on each side it has a sibling, and the drop to its card. */
function Connectors({ position, siblings, muted }: { position: number; siblings: number; muted: boolean }) {
    return (
        <>
            {position > 1 ? (
                <span
                    aria-hidden="true"
                    data-part="bus-left"
                    className="absolute top-0 left-0 w-1/2 border-t border-muted-foreground/40"
                />
            ) : null}
            {position < siblings ? (
                <span
                    aria-hidden="true"
                    data-part="bus-right"
                    className="absolute top-0 right-0 w-1/2 border-t border-muted-foreground/40"
                />
            ) : null}
            <span
                aria-hidden="true"
                data-part="drop"
                className={cn(
                    'absolute top-0 left-1/2 h-6 border-l border-muted-foreground/40',
                    muted && 'border-dashed',
                )}
            />
        </>
    );
}

/**
 * Folds or unfolds a node's branch, on the card's bottom edge. It counts
 * what the branch holds, and, folded, takes the colour of the most urgent
 * status it hides, so a gate or a failure inside still shows.
 */
function FoldButton({ node, open }: { node: RunNode; open: boolean }) {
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
    const children = node.children ?? [];
    const open = children.length > 0 && !tree.folded.has(node.id);
    const giver = node.handoff?.from ? (tree.names.get(node.handoff.from) ?? null) : null;

    return (
        <li
            role="treeitem"
            tabIndex={0}
            data-node-id={node.id}
            aria-level={level}
            aria-posinset={position}
            aria-setsize={siblings}
            aria-expanded={children.length > 0 ? open : undefined}
            aria-label={`${node.name}, ${statusLabel(node.status)}`}
            aria-describedby={['caption', 'visit', 'time', 'details'].map((part) => `${idBase}-${part}`).join(' ')}
            className={cn(
                'relative flex flex-col items-center outline-none',
                level > 1 && 'px-2 pt-6',
                children.length > 0 && !open && 'pb-3',
                '[&:focus-visible>[data-slot=run-tree-card]]:border-ring [&:focus-visible>[data-slot=run-tree-card]]:ring-[3px] [&:focus-visible>[data-slot=run-tree-card]]:ring-ring/50',
            )}
        >
            {level > 1 ? <Connectors position={position} siblings={siblings} muted={isMuted(node)} /> : null}
            <RunTreeCard
                node={node}
                now={tree.now}
                giverName={giver}
                idBase={idBase}
                formatCost={tree.formatCost}
                timeZone={tree.timeZone}
                status={
                    opensReason(node, tree) ? (
                        <ReasonStatus node={node} onAnswer={tree.onAnswer} onSteer={tree.onSteer} />
                    ) : undefined
                }
            >
                <SteerButtons node={node} onSteer={tree.onSteer} />
                {children.length > 0 ? <FoldButton node={node} open={open} /> : null}
            </RunTreeCard>
            {open ? (
                <>
                    <span aria-hidden="true" data-part="stub" className="h-6 border-l border-muted-foreground/40" />
                    <ul role="group" className="relative flex items-start">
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

const COUNTED: { status: RunStatus; text: (count: number) => string }[] = [
    { status: 'running', text: (count) => `${count} running` },
    { status: 'needs-person', text: (count) => `${count} ${count === 1 ? 'needs' : 'need'} you` },
    { status: 'failed', text: (count) => `${count} failed` },
];

/**
 * The bar over the tree: how many steps the run has (every node under the
 * root), how many are running, need a person and have failed, and the run's
 * cost and tokens when it has them. A polite live region, so a change in a
 * count is announced.
 */
function Summary({ run, formatCost }: { run: RunNode; formatCost: (amount: number) => string }) {
    const counts = countStatuses(run);
    const totals = rollUpTotals(run);
    const usage = [
        totals.cost !== null ? formatCost(totals.cost) : null,
        totals.tokens !== null ? `${formatTokens(totals.tokens)} tokens` : null,
    ].filter((part): part is string => part !== null);

    return (
        <div role="status" data-slot="run-tree-summary" className="flex flex-wrap items-center gap-2 text-sm">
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
    const names = useMemo(() => new Map(flattenRun(run).map((node) => [node.id, node.name])), [run]);
    const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set(defaultFolded));
    const context: TreeContext = {
        now,
        names,
        folded,
        toggleFold: (id) =>
            setFolded((current) => {
                const next = new Set(current);

                if (!next.delete(id)) {
                    next.add(id);
                }

                return next;
            }),
        onAnswer,
        onSteer,
        timeZone,
        formatCost,
    };

    return (
        <RunTreeContext.Provider value={context}>
            <div data-slot="run-tree" className={cn('flex min-w-0 flex-col gap-3', className)}>
                <Summary run={run} formatCost={formatCost} />
                <div data-slot="run-tree-scroller" className="overflow-x-auto pb-4">
                    <ul role="tree" aria-label={label ?? run.name} className="flex w-max min-w-full justify-center p-1">
                        <Branch node={run} level={1} position={1} siblings={1} />
                    </ul>
                    {(run.children?.length ?? 0) === 0 ? (
                        <p className="mt-3 text-center text-sm text-muted-foreground">No steps yet.</p>
                    ) : null}
                </div>
            </div>
        </RunTreeContext.Provider>
    );
}
