import { isKnownStatus, RUN_STATUSES, statusRank } from './status';
import { runsToNow, toMs } from './time';
import type { RunSpan } from './time';
import type { RunNode, RunStatus } from './types';

/*
 | A run's JSON is a host's, and may nest as deep or spread as wide as the
 | host sends it. No helper here recurses over it or spreads its moments
 | into one call, as either overflows the stack on a run deep or wide
 | enough, and every walk ends: ids are meant to be unique, so each id is
 | its first node's, depth first, and a later node with the same id is left
 | out with what is under it. A node that holds itself ends that way too.
 */

/**
 * How deep a view draws a run open, in levels under the node it is drawn
 * from: a node this many levels under it, or deeper, is folded, and does
 * not open in place. React commits nested elements by recursion of its
 * own, so a chain drawn open overflows the stack, however a view walks its
 * data, a few hundred levels down: past about 500 in Chromium, where the
 * tab can crash, and 460 in jsdom. 64 is well under that, and deeper than a
 * reader follows. The run tree opens a branch that deep from there, drawn
 * from its card.
 */
export const FOLD_DEPTH = 64;

const NO_CHILDREN: readonly RunNode[] = [];

/** A node's children as the data holds them: its array, or none. */
function childrenOf(node: RunNode): readonly RunNode[] {
    return Array.isArray(node.children) ? node.children : NO_CHILDREN;
}

/**
 * True for something a run's data can hold as a node: an object with an id,
 * a string or a number. An entry of `children` that is not one (null, a
 * string, `{}`, an array) is left out, as a node with an id given twice is.
 */
function isNode(node: unknown): node is RunNode {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) {
        return false;
    }

    const { id } = node as { id?: unknown };

    return typeof id === 'string' || typeof id === 'number';
}

/**
 * Every node of the tree, depth first, the root first. A node whose id came
 * earlier is left out, with what is under it.
 */
export function flattenRun(root: RunNode): RunNode[] {
    const nodes: RunNode[] = [];
    const seen = new Set<string>();
    const stack: RunNode[] = [root];

    while (stack.length > 0) {
        const node = stack.pop()!;

        if (!isNode(node) || seen.has(node.id)) {
            continue;
        }

        seen.add(node.id);
        nodes.push(node);

        const children = childrenOf(node);

        for (let i = children.length - 1; i >= 0; i -= 1) {
            stack.push(children[i]);
        }
    }

    return nodes;
}

/** The node with `id`, anywhere in the tree, or null. */
export function findNode(root: RunNode, id: string): RunNode | null {
    return flattenRun(root).find((node) => node.id === id) ?? null;
}

/**
 * What a subtree's time is made of, without now: enough to give its span at
 * any now in one step (see `spanAt`). Only the nodes that have a span count
 * their moments: a start, and a status other than not started.
 */
export type SpanParts = {
    /** The first start of a node in it, or null when no node in it has started. */
    start: number | null;
    /** The last start of a node in it. */
    lastStart: number | null;
    /** The last end a node in it says. */
    end: number | null;
    /** A node in it is live and says no end, so the subtree's time runs to now. */
    live: boolean;
};

function ownSpanParts(node: RunNode): SpanParts {
    const start = node.status === 'not-started' ? null : toMs(node.start);

    return { start, lastStart: start, end: start === null ? null : toMs(node.end), live: runsToNow(node) };
}

function addSpanParts(into: SpanParts, from: SpanParts): void {
    if (from.start !== null) {
        into.start = into.start === null ? from.start : Math.min(into.start, from.start);
    }

    if (from.lastStart !== null) {
        into.lastStart = into.lastStart === null ? from.lastStart : Math.max(into.lastStart, from.lastStart);
    }

    if (from.end !== null) {
        into.end = into.end === null ? from.end : Math.max(into.end, from.end);
    }

    into.live ||= from.live;
}

/**
 * A subtree's whole time, as of `now`, from its parts: from the first start
 * of any node in it to the last end, running to now while any of them is
 * live, even one with no start of its own. A wall-clock span, not a sum, as
 * parallel branches overlap. It never ends before the latest start in it.
 * Null when nothing in it has started; the end is null when no node that
 * started says when it ended.
 */
export function spanAt(parts: SpanParts, now: number): RunSpan | null {
    const { start, lastStart, end } = parts;

    if (start === null || lastStart === null) {
        return null;
    }

    if (parts.live) {
        return { start, end: Math.max(now, lastStart, end ?? lastStart), live: true };
    }

    return { start, end: end === null ? null : Math.max(lastStart, end), live: false };
}

/** The parts of the time of `node` and everything under it. */
function subtreeSpanParts(node: RunNode): SpanParts {
    const parts: SpanParts = { start: null, lastStart: null, end: null, live: false };

    for (const part of flattenRun(node)) {
        addSpanParts(parts, ownSpanParts(part));
    }

    return parts;
}

/**
 * A subtree's whole time, as of `now` (see `spanAt`), in one walk of it. A
 * view that spans every card each tick takes them from `indexRun` instead.
 */
export function rollUpSpan(node: RunNode, now: number): RunSpan | null {
    return spanAt(subtreeSpanParts(node), now);
}

/** A subtree's cost and tokens, summed; null for what no node in it carries. */
export type RunTotals = {
    cost: number | null;
    tokens: number | null;
};

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const sum = (one: number | null, other: number | null): number | null =>
    one === null ? other : other === null ? one : one + other;

/** The cost and tokens of the node and everything under it, each node's own counted once. */
export function rollUpTotals(node: RunNode): RunTotals {
    const totals: RunTotals = { cost: null, tokens: null };

    for (const part of flattenRun(node)) {
        totals.cost = sum(totals.cost, finite(part.cost));
        totals.tokens = sum(totals.tokens, finite(part.tokens));
    }

    return totals;
}

/** How many nodes a run has under its root, and how many are in each status. */
export type RunCounts = Record<RunStatus, number> & { total: number };

/** A node of a run's index: the node, where it sits, and what its subtree adds up to. */
export type RunIndexEntry = {
    readonly node: RunNode;
    /** Its parent's id; null at the root. */
    readonly parent: string | null;
    /** How far under the root it sits: 0 at the root. */
    readonly depth: number;
    /** Its place among its parent's children, from 0. */
    readonly position: number;
    /** Its children the index keeps, in order: those whose ids came first. */
    readonly children: readonly RunNode[];
    /** How many nodes are under it. */
    readonly size: number;
    /** The most urgent status under it, not its own (the first of any that rank alike), or null with nothing under it. */
    readonly urgent: RunStatus | null;
    /** What its whole subtree's time is made of: `spanAt(entry.span, now)` is its span as of now. */
    readonly span: SpanParts;
    /** Its whole subtree's cost and tokens. */
    readonly totals: RunTotals;
};

/**
 * A run in one pass: each node by id, with its parent, depth and place,
 * and what its subtree adds up to, so a view reads a card's span, totals,
 * hidden count and most urgent status in one step, and a tick costs one
 * pass over the run however deep it nests.
 */
export type RunIndex = {
    readonly root: RunNode;
    /** Each node by id, depth first, the root first: the first of any nodes that share an id. */
    readonly nodes: ReadonlyMap<string, RunIndexEntry>;
    /** How many nodes are under the root, and how many in each status (see `countStatuses`). */
    readonly counts: RunCounts;
    /** The id of each node left out because its id came earlier, in the order they came. */
    readonly duplicates: readonly string[];
};

type MutableEntry = {
    -readonly [K in keyof RunIndexEntry]: K extends 'children' ? RunNode[] : RunIndexEntry[K];
} & {
    /** The known statuses under it, a bit each, as `RUN_STATUSES` orders them. */
    under: number;
};

const statusBit = (status: RunStatus): number => (isKnownStatus(status) ? 1 << statusRank(status) : 0);

/** The more urgent of two statuses; `candidate` on a tie, as it comes first depth first. */
const moreUrgent = (current: RunStatus | null, candidate: RunStatus | null): RunStatus | null =>
    candidate === null || (current !== null && statusRank(current) < statusRank(candidate)) ? current : candidate;

function emptyCounts(): RunCounts {
    const counts = { total: 0 } as RunCounts;

    for (const status of RUN_STATUSES) {
        counts[status] = 0;
    }

    return counts;
}

/**
 * Indexes a run in one walk down it and one back up, with no recursion.
 * Each id keeps its first node, depth first; a later node with the same id
 * is left out, with what is under it, and named in `duplicates`.
 */
export function indexRun(root: RunNode): RunIndex {
    const nodes = new Map<string, MutableEntry>();
    const order: MutableEntry[] = [];
    const duplicates: string[] = [];
    const stack: { node: RunNode; parent: MutableEntry | null }[] = [{ node: root, parent: null }];

    while (stack.length > 0) {
        const { node, parent } = stack.pop()!;

        if (!isNode(node)) {
            continue;
        }

        if (nodes.has(node.id)) {
            duplicates.push(node.id);
            continue;
        }

        const entry: MutableEntry = {
            node,
            parent: parent === null ? null : parent.node.id,
            depth: parent === null ? 0 : parent.depth + 1,
            position: parent === null ? 0 : parent.children.length,
            children: [],
            size: 0,
            urgent: null,
            span: ownSpanParts(node),
            totals: { cost: finite(node.cost), tokens: finite(node.tokens) },
            under: 0,
        };

        parent?.children.push(node);
        nodes.set(node.id, entry);
        order.push(entry);

        const children = childrenOf(node);

        for (let i = children.length - 1; i >= 0; i -= 1) {
            stack.push({ node: children[i], parent: entry });
        }
    }

    const counts = emptyCounts();

    // Back up, deepest first: each node's subtree is whole before its parent takes it in.
    for (let i = order.length - 1; i > 0; i -= 1) {
        const entry = order[i];
        const parent = nodes.get(entry.parent!)!;
        const { status } = entry.node;
        const bit = statusBit(status);

        counts.total += 1;

        if (bit !== 0 && (entry.under & bit) === 0) {
            counts[status] += 1;
        }

        parent.under |= entry.under | bit;
        parent.size += entry.size + 1;
        parent.urgent = moreUrgent(moreUrgent(parent.urgent, entry.urgent), status);
        addSpanParts(parent.span, entry.span);
        parent.totals.cost = sum(parent.totals.cost, entry.totals.cost);
        parent.totals.tokens = sum(parent.totals.tokens, entry.totals.tokens);
    }

    return { root, nodes, counts, duplicates };
}

/**
 * Counts the nodes under the root (the run itself is not one of its steps).
 * A node counts under its status unless a node under it has the same
 * status: a group running because its inner stage runs is one thing
 * running, and a parallel stage failed because two branches failed is two
 * failures, not three. A status the library does not know counts in the
 * total only.
 */
export function countStatuses(root: RunNode): RunCounts {
    return indexRun(root).counts;
}

/**
 * True while the run's time runs up to now: a node in it is live and not
 * ended, and something in it has started. A view's clock ticks only then.
 */
export function runsLive(root: RunNode): boolean {
    const parts = subtreeSpanParts(root);

    return parts.start !== null && parts.live;
}

/**
 * The ids along the tree from `fromId` to `toId`, both included: up to their
 * nearest shared ancestor and down again. Null when either is not in the
 * index, or when the path takes more than `longest` steps (one step from a
 * node to its parent or a child). It climbs the index by depth, the deeper
 * of the two first until they are level, then both until they meet, so it
 * takes as many steps as the path is long, and stops once it is longer
 * than `longest`: a parent to its child is one step, however deep the two.
 */
export function pathBetween(
    index: RunIndex,
    fromId: string,
    toId: string,
    longest: number = Number.POSITIVE_INFINITY,
): string[] | null {
    let from = index.nodes.get(fromId);
    let to = index.nodes.get(toId);

    if (from === undefined || to === undefined || Math.abs(from.depth - to.depth) > longest) {
        return null;
    }

    const up: string[] = [];
    const down: string[] = [];
    const parentOf = (entry: RunIndexEntry) => index.nodes.get(entry.parent!)!;

    while (from.depth > to.depth) {
        up.push(from.node.id);
        from = parentOf(from);
    }

    while (to.depth > from.depth) {
        down.push(to.node.id);
        to = parentOf(to);
    }

    while (from !== to) {
        if (up.length + down.length + 2 > longest) {
            return null;
        }

        up.push(from.node.id);
        down.push(to.node.id);
        from = parentOf(from);
        to = parentOf(to);
    }

    up.push(from.node.id);

    return up.concat(down.reverse());
}
