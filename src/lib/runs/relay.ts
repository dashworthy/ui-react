import { useEffect, useRef, useState } from 'react';
import { HANDOFF_LIGHT_MS } from './handoffs';
import { toMs } from './time';
import type { RunHandoff, RunHandoffItem, RunHandoffItemKind, RunRelay } from './types';

/**
 * Each handoff of a relay in the gap it is drawn in: gap 0 is before the
 * first step, gap `n` after step `n`. A handoff sits right after the step
 * that gave it, wherever it went, as the relay reads from left to right; one
 * from outside the relay sits right before the step it went to, and one that
 * names no step of the relay sits at the end. Within a gap, handoffs keep
 * the order they were given in.
 */
export function placeHandoffs(relay: RunRelay): RunHandoff[][] {
    const index = new Map<string, number>();

    relay.steps.forEach((step, position) => {
        if (!index.has(step.id)) {
            index.set(step.id, position);
        }
    });

    const gaps: RunHandoff[][] = Array.from({ length: relay.steps.length + 1 }, () => []);
    const at = (id: string | null | undefined) => (id === null || id === undefined ? undefined : index.get(id));

    for (const handoff of relay.handoffs) {
        const giver = at(handoff.from);
        const taker = at(handoff.to);
        const gap = giver !== undefined ? giver + 1 : taker !== undefined ? taker : relay.steps.length;

        gaps[gap].push(handoff);
    }

    return gaps;
}

/**
 * What tells one handoff of a relay from another: its id, or without one
 * (none, or null) its giver, its taker, its moment and its text. The taker
 * counts, as a fan-out hands the same words to each branch at once.
 */
export function relayHandoffKey(handoff: RunHandoff): string {
    if (handoff.id !== undefined && handoff.id !== null) {
        return `id:${handoff.id}`;
    }

    return JSON.stringify([handoff.from ?? null, handoff.to ?? null, toMs(handoff.at), handoff.text ?? null]);
}

/** The kinds a handoff's items are grouped by, in the order their groups show. */
export const HANDOFF_ITEM_KINDS: readonly RunHandoffItemKind[] = ['file', 'source', 'fact', 'decision', 'note'];

/** A handoff's items of one kind, or those that name no kind (`other`). */
export type HandoffItemGroup = {
    kind: RunHandoffItemKind | 'other';
    items: readonly RunHandoffItem[];
};

/** The group an item is listed in: its kind, or `other` for none or one the library does not know (a newer server's). */
function groupOf(item: RunHandoffItem): HandoffItemGroup['kind'] {
    return HANDOFF_ITEM_KINDS.find((kind) => kind === item.kind) ?? 'other';
}

/**
 * A handoff's items by kind, in `HANDOFF_ITEM_KINDS`' order, then the items
 * that name no kind, or one the library does not know. Kinds it passed none
 * of are left out; items keep their order within a group.
 */
export function groupHandoffItems(items: readonly RunHandoffItem[] | undefined): HandoffItemGroup[] {
    const kinds = [...HANDOFF_ITEM_KINDS, 'other'] as const;

    return kinds
        .map((kind) => ({ kind, items: (items ?? []).filter((item) => groupOf(item) === kind) }))
        .filter((group) => group.items.length > 0);
}

/** How many steps and handoffs a relay has, and how many items its handoffs passed on and lost. */
export function countRelay(relay: RunRelay): { steps: number; handoffs: number; items: number; lost: number } {
    const items = relay.handoffs.flatMap((handoff) => handoff.items ?? []);

    return {
        steps: relay.steps.length,
        handoffs: relay.handoffs.length,
        items: items.length,
        lost: items.filter((item) => item.lost).length,
    };
}

type Seen = { id: string | undefined; steps: ReadonlySet<string>; keys: ReadonlySet<string> };

/** True when `now` is the run `before` was: the same id, or without ids, a step in common. */
function sameRun(before: Seen, now: Seen): boolean {
    if (before.id !== undefined || now.id !== undefined) {
        return before.id === now.id;
    }

    return [...now.steps].some((step) => before.steps.has(step));
}

/**
 * The keys (see `relayHandoffKey`) of the handoffs that arrived since the
 * relay last changed, held for `holdMs`. The handoffs a relay holds when
 * first drawn are history, not news, and so are those of another run (see
 * `RunRelay`'s `id`), whose drawing puts the light of the run before out. A
 * later arrival takes the light from an earlier one.
 */
export function useRelayArrivals(relay: RunRelay, holdMs: number = HANDOFF_LIGHT_MS): readonly string[] {
    const seen = useRef<Seen | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const [arrived, setArrived] = useState<readonly string[]>(NONE);

    useEffect(() => {
        const now: Seen = {
            id: relay.id ?? undefined,
            steps: new Set(relay.steps.map((step) => step.id)),
            keys: new Set(relay.handoffs.map(relayHandoffKey)),
        };
        const before = seen.current;

        seen.current = now;

        if (before === null) {
            return;
        }

        if (!sameRun(before, now)) {
            clearTimeout(timer.current);
            setArrived(NONE);

            return;
        }

        const fresh = [...now.keys].filter((key) => !before.keys.has(key));

        if (fresh.length === 0) {
            return;
        }

        setArrived(fresh);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setArrived(NONE), holdMs);
    }, [relay, holdMs]);

    useEffect(() => () => clearTimeout(timer.current), []);

    return arrived;
}

const NONE: readonly string[] = [];
