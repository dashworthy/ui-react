import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { isEnded, isKnownStatus, isLive, RUN_STATUSES } from './status';
import { dataText } from './text';
import { FOLD_DEPTH } from './tree';
import type { RunIndex } from './tree';
import type { RunContext, RunNode, RunStatus } from './types';

/*
 | What ./crew works out from a run's index (see `indexRun`): which members
 | it draws, how many are in each status, and what it reads of a member's
 | context and tools. Like the rest of the run model, nothing here recurses
 | over the host's data or spreads it into one call.
 */

/** Which members a crew draws, and what it leaves out. */
export type CrewDrawn = {
    /** The ids drawn, breadth first from the lead: the lead, its members in order, then theirs. */
    readonly order: readonly string[];
    readonly drawn: ReadonlySet<string>;
    /** By the id of a member drawn: how many under it are not drawn as the budget ran out, each member left out counted with all under it. */
    readonly over: ReadonlyMap<string, number>;
    /** By the id of a member at the deepest level drawn: how many are under it, which no budget draws. */
    readonly nested: ReadonlyMap<string, number>;
    /** How many members a larger budget would draw: those not drawn, above the deepest level. */
    readonly more: number;
};

/**
 * The members a crew draws: breadth first from the lead, at most `limit` of
 * them (the lead at least), and at most `maxDepth` levels, the lead the
 * first (see `FOLD_DEPTH`: React draws nested elements by recursion, so a
 * chain drawn open overflows the stack a few hundred levels down). A member
 * whose members would take it past the budget has the rest counted in
 * `over`; one at the deepest level has what is under it counted in
 * `nested`. It walks the members it draws and their lists, so it costs
 * about what it draws, however large the run.
 */
export function crewDrawn(index: RunIndex, limit: number, maxDepth: number = FOLD_DEPTH): CrewDrawn {
    const root = index.nodes.get(index.root.id);
    const order: string[] = [];
    const over = new Map<string, number>();
    const nested = new Map<string, number>();

    if (root === undefined) {
        return { order, drawn: new Set(), over, nested, more: 0 };
    }

    const budget = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 1;
    const deepest = Math.max(1, maxDepth) - 1;

    order.push(root.node.id);

    for (let at = 0; at < order.length; at += 1) {
        const id = order[at];
        const entry = index.nodes.get(id)!;

        if (entry.children.length === 0) {
            continue;
        }

        if (entry.depth >= deepest) {
            nested.set(id, entry.size);
            continue;
        }

        for (const child of entry.children) {
            if (order.length < budget) {
                order.push(child.id);
            } else {
                over.set(id, (over.get(id) ?? 0) + 1 + index.nodes.get(child.id)!.size);
            }
        }
    }

    let reachable = 0;

    for (const entry of index.nodes.values()) {
        if (entry.depth <= deepest) {
            reachable += 1;
        }
    }

    return { order, drawn: new Set(order), over, nested, more: reachable - order.length };
}

/** How many members a crew has, the lead among them, and how many are in each status. */
export type CrewCounts = Record<RunStatus, number> & { total: number };

/**
 * Counts every member of a crew by its own status, the lead too: in a crew
 * each card is a worker, and a lead that runs while its members run is one
 * more at work. A status the library does not know counts in the total only.
 */
export function crewCounts(index: RunIndex): CrewCounts {
    const counts = { total: 0 } as CrewCounts;

    for (const status of RUN_STATUSES) {
        counts[status] = 0;
    }

    for (const { node } of index.nodes.values()) {
        counts.total += 1;

        if (isKnownStatus(node.status)) {
            counts[node.status] += 1;
        }
    }

    return counts;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * A member's context, as a crew draws it: tokens used, 0 or more, of a limit
 * over 0, each a finite number. Anything else (no limit, a limit of 0, text,
 * NaN) is no context, and draws no bar. Tokens over the limit fill the bar.
 */
export function crewContext(value: unknown): RunContext | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return null;
    }

    const { used, limit } = value as { used?: unknown; limit?: unknown };

    return finite(used) && finite(limit) && used >= 0 && limit > 0 ? { used, limit } : null;
}

/** A member's tools as text (see `dataText`): a list's entries that are text or a number, in order; anything but a list is none. */
export function crewTools(value: unknown): string[] {
    return Array.isArray(value) ? value.map(dataText).filter((tool) => tool !== '') : [];
}

/** What a crew sends a member: an answer to its gate, or a steer. */
export type CrewSent = 'answer' | 'stop' | 'retry' | 'message';

/**
 * A latch's target (see `useActionLatch`) for what is sent to a member:
 * its id as it is (so 5 and "5" stay apart), what is sent, its attempt and
 * visit, and `turn`: for Retry, how often the member has moved on since it
 * was first retried (see `useRetryTurns`); for Stop and a message, the
 * press, as neither is held; for an answer, 0, as a gate takes another
 * only on another visit or attempt. JSON of ids, words and numbers only,
 * never of the host's objects.
 */
export function crewTarget(node: RunNode, sent: CrewSent, turn: number): string {
    const ordinal = (value: unknown) => (finite(value) ? value : 1);

    return JSON.stringify([node.id, sent, ordinal(node.attempt), ordinal(node.visit), turn]);
}

/** The member's id, as the member has it, and what was sent, from a target (see `crewTarget`). */
export function targetParts(target: string): { id: unknown; sent: CrewSent } {
    const [id, sent] = JSON.parse(target) as [unknown, CrewSent];

    return { id, sent };
}

/** Which steering a status takes: Stop while live, Retry once failed or stopped, none otherwise. */
function steerGroup(status: unknown): 'stop' | 'retry' | null {
    if (isLive(status as RunStatus)) {
        return 'stop';
    }

    return isEnded(status as RunStatus) && status !== 'done' ? 'retry' : null;
}

type Turn = { id: unknown; group: 'stop' | 'retry' | null; turn: number };

type Turns = { runId: unknown; of: ReadonlyMap<string, Turn> };

/**
 * How many times each member retried has moved on since, for Retry's
 * target: a member that goes from Retry to Stop and back (failed, retried,
 * failed again) with no new attempt or visit takes a press again, while
 * one that flips between failed and stopped, or running and waiting, has
 * not moved on. As the run tree counts its cards' turns. Keyed by the id
 * as it is. Only the members `note` was called for are followed, so each
 * draw looks at a handful, and another run starts with none.
 */
export function useRetryTurns(index: RunIndex, runId: unknown): { turnOf: (node: RunNode) => number; note: (node: RunNode) => number } {
    const [stored, setTurns] = useState<Turns>(() => ({ runId, of: new Map() }));
    let turns = stored;

    if (!Object.is(turns.runId, runId)) {
        turns = { runId, of: new Map() };
        setTurns(turns);
    } else {
        let of: Map<string, Turn> | null = null;

        for (const [key, was] of turns.of) {
            const group = steerGroup(index.nodes.get(was.id as string)?.node.status);

            if (!Object.is(group, was.group)) {
                of ??= new Map(turns.of);
                of.set(key, { ...was, group, turn: was.turn + 1 });
            }
        }

        if (of !== null) {
            turns = { runId, of };
            setTurns(turns);
        }
    }

    /* What a press reads: the latest turns, as a second press may come before the next draw. */
    const latest = useRef(turns);

    useLayoutEffect(() => {
        latest.current = turns;
    });

    const note = useCallback((node: RunNode) => {
        const key = JSON.stringify([node.id]);
        const was = latest.current.of.get(key);

        if (was !== undefined) {
            return was.turn;
        }

        const next = {
            ...latest.current,
            of: new Map(latest.current.of).set(key, { id: node.id, group: steerGroup(node.status), turn: 0 }),
        };

        latest.current = next;
        setTurns(next);

        return 0;
    }, []);
    const of = turns.of;
    const turnOf = useCallback((node: RunNode) => of.get(JSON.stringify([node.id]))?.turn ?? 0, [of]);

    return { turnOf, note };
}
