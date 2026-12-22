import { RUN_STATUSES } from './status';
import { runsToNow, spanOf } from './time';
import type { RunSpan } from './time';
import type { RunNode, RunStatus } from './types';

/** Every node of the tree, depth first, the root first. */
export function flattenRun(root: RunNode): RunNode[] {
    const nodes: RunNode[] = [];
    const visit = (node: RunNode) => {
        nodes.push(node);
        node.children?.forEach(visit);
    };

    visit(root);

    return nodes;
}

/** The node with `id`, anywhere in the tree, or null. */
export function findNode(root: RunNode, id: string): RunNode | null {
    return flattenRun(root).find((node) => node.id === id) ?? null;
}

/**
 * A subtree's whole time, as of `now`: from the first start of any node in
 * it (the node's own included) to the last end, running to now while any of
 * them is live, even one with no start of its own. A wall-clock span, not a
 * sum, as parallel branches overlap. It never ends before the latest start
 * in it. Null when nothing in it has started; the end is null when no node
 * that started says when it ended.
 */
export function rollUpSpan(node: RunNode, now: number): RunSpan | null {
    const parts = flattenRun(node);
    const spans = parts.map((part) => spanOf(part, now)).filter((span): span is RunSpan => span !== null);

    if (spans.length === 0) {
        return null;
    }

    const starts = spans.map((span) => span.start);
    const ends = spans.map((span) => span.end).filter((end): end is number => end !== null);
    const start = Math.min(...starts);

    if (parts.some(runsToNow)) {
        return { start, end: Math.max(now, ...starts, ...ends), live: true };
    }

    return { start, end: ends.length > 0 ? Math.max(...starts, ...ends) : null, live: false };
}

/** A subtree's cost and tokens, summed; null for what no node in it carries. */
export type RunTotals = {
    cost: number | null;
    tokens: number | null;
};

/** The cost and tokens of the node and everything under it, each node's own counted once. */
export function rollUpTotals(node: RunNode): RunTotals {
    const sum = (key: 'cost' | 'tokens') =>
        flattenRun(node).reduce<number | null>((total, part) => {
            const value = part[key];

            return typeof value === 'number' && Number.isFinite(value) ? (total ?? 0) + value : total;
        }, null);

    return { cost: sum('cost'), tokens: sum('tokens') };
}

/** How many nodes a run has under its root, and how many are in each status. */
export type RunCounts = Record<RunStatus, number> & { total: number };

/**
 * Counts the nodes under the root (the run itself is not one of its steps).
 * A node counts under its status unless a node under it has the same
 * status: a group running because its inner stage runs is one thing
 * running, and a parallel stage failed because two branches failed is two
 * failures, not three.
 */
export function countStatuses(root: RunNode): RunCounts {
    const counts = Object.fromEntries(RUN_STATUSES.map((status) => [status, 0])) as RunCounts;

    counts.total = 0;

    const statusesUnder = (node: RunNode): Set<RunStatus> => {
        const found = new Set<RunStatus>();

        node.children?.forEach((child) => {
            const under = statusesUnder(child);

            counts.total += 1;

            if (!under.has(child.status)) {
                counts[child.status] += 1;
            }

            under.forEach((status) => found.add(status));
            found.add(child.status);
        });

        return found;
    };

    statusesUnder(root);

    return counts;
}

/**
 * True while the run's time runs up to now: a node in it is live and not
 * ended, and something in it has started. A view's clock ticks only then.
 */
export function runsLive(root: RunNode): boolean {
    return rollUpSpan(root, 0)?.live === true;
}

/** The ids from each node up to the root, inclusive. */
function ancestry(root: RunNode, id: string): string[] | null {
    if (root.id === id) {
        return [root.id];
    }

    for (const child of root.children ?? []) {
        const path = ancestry(child, id);

        if (path) {
            return [...path, root.id];
        }
    }

    return null;
}

/**
 * The ids along the tree from `fromId` to `toId`, both included: up to their
 * nearest shared ancestor and down again. Null when either is not in the
 * tree.
 */
export function pathBetween(root: RunNode, fromId: string, toId: string): string[] | null {
    const up = ancestry(root, fromId);
    const down = ancestry(root, toId);

    if (up === null || down === null) {
        return null;
    }

    const shared = up.find((id) => down.includes(id))!;

    return [...up.slice(0, up.indexOf(shared) + 1), ...down.slice(0, down.indexOf(shared)).reverse()];
}
