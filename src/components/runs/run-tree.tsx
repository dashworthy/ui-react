import { useId, useMemo } from 'react';
import { formatCost as formatDollars } from '../../lib/runs/format';
import { statusLabel } from '../../lib/runs/status';
import { flattenRun, runsLive } from '../../lib/runs/tree';
import type { RunMoment, RunNode } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { isMuted, RunTreeCard } from './run-tree-card';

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
    /** The IANA zone a time's start and end are given in; the viewer's own by default. */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    className?: string;
};

type BranchProps = {
    node: RunNode;
    level: number;
    position: number;
    siblings: number;
    now: number;
    names: ReadonlyMap<string, string>;
    timeZone?: string;
    formatCost: (amount: number) => string;
};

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

function Branch({ node, level, position, siblings, now, names, timeZone, formatCost }: BranchProps) {
    const idBase = useId();
    const children = node.children ?? [];
    const open = children.length > 0;
    const giver = node.handoff?.from ? (names.get(node.handoff.from) ?? null) : null;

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
                '[&:focus-visible>[data-slot=run-tree-card]]:border-ring [&:focus-visible>[data-slot=run-tree-card]]:ring-[3px] [&:focus-visible>[data-slot=run-tree-card]]:ring-ring/50',
            )}
        >
            {level > 1 ? <Connectors position={position} siblings={siblings} muted={isMuted(node)} /> : null}
            <RunTreeCard
                node={node}
                now={now}
                giverName={giver}
                idBase={idBase}
                formatCost={formatCost}
                timeZone={timeZone}
            />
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
                                now={now}
                                names={names}
                                timeZone={timeZone}
                                formatCost={formatCost}
                            />
                        ))}
                    </ul>
                </>
            ) : null}
        </li>
    );
}

/**
 * A run as a tree of cards: the run at the root, its children side by side
 * beneath it in order, joined by connectors, each holding its own children
 * (a group its stages, a parallel stage its branches or items). Each card
 * shows its status and time, its whole branch's time for a card with
 * children, ticking while live, and what else its node carries. A wide tree
 * scrolls sideways in its own box.
 */
export function RunTree({ run, label, now: clock, timeZone, formatCost = formatDollars, className }: RunTreeProps) {
    const now = useNow(runsLive(run), clock);
    const names = useMemo(() => new Map(flattenRun(run).map((node) => [node.id, node.name])), [run]);

    return (
        <div data-slot="run-tree" className={cn('flex min-w-0 flex-col gap-3', className)}>
            <div data-slot="run-tree-scroller" className="overflow-x-auto pb-4">
                <ul role="tree" aria-label={label ?? run.name} className="flex w-max min-w-full justify-center p-1">
                    <Branch
                        node={run}
                        level={1}
                        position={1}
                        siblings={1}
                        now={now}
                        names={names}
                        timeZone={timeZone}
                        formatCost={formatCost}
                    />
                </ul>
                {(run.children?.length ?? 0) === 0 ? (
                    <p className="mt-3 text-center text-sm text-muted-foreground">No steps yet.</p>
                ) : null}
            </div>
        </div>
    );
}
