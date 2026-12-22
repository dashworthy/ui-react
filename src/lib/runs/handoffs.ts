import { useEffect, useRef, useState } from 'react';
import { toMs } from './time';
import { flattenRun, pathBetween } from './tree';
import type { RunHandoff, RunNode } from './types';

/** How long a new handoff stays lit. */
export const HANDOFF_LIGHT_MS = 2_400;

/** What tells one handoff from another: its id, or without one its giver, moment and text. */
export function handoffKey(handoff: RunHandoff): string {
    if (handoff.id !== undefined) {
        return `id:${handoff.id}`;
    }

    return JSON.stringify([handoff.from ?? null, toMs(handoff.at), handoff.text ?? null]);
}

/**
 * Where a lit stretch of a parent's bus starts and ends: one of its
 * children, by index, or `center`, where the stub from the parent's own
 * card meets the bus (over the first child in ./run-tree, whose parents sit
 * at the left of their branch).
 */
export type BusPoint = number | 'center';

/** A lit stretch of a parent's bus, from the giver's side to the receiver's. */
export type BusSpan = { from: BusPoint; to: BusPoint };

/** What a tree view lights for the handoffs that just arrived, by node id. */
export type ConnectorLights = {
    /** The cards handed work. */
    cards: ReadonlySet<string>;
    /** The nodes whose drop, from their parent's bus down to their card, is lit. */
    drops: ReadonlySet<string>;
    /** The nodes whose stub, from their card down to their children's bus, is lit. */
    stubs: ReadonlySet<string>;
    /** The lit stretch of each parent's bus. */
    buses: ReadonlyMap<string, BusSpan>;
};

/**
 * The connectors to light for handoffs just given to `receivers`: the way
 * along the tree from each one's giver, through every card between them.
 * Between siblings the light runs along their parent's bus and does not
 * climb to the parent's card. A handoff from outside the tree, or from no
 * one named, lights the drop into its card alone, and one a node gave
 * itself lights its card alone. Where two arrivals cross the same bus, the
 * later one's stretch is lit.
 */
export function lightHandoffs(root: RunNode, receivers: readonly string[]): ConnectorLights {
    const nodes = new Map<string, RunNode>();
    const parents = new Map<string, RunNode>();
    const cards = new Set<string>();
    const drops = new Set<string>();
    const stubs = new Set<string>();
    const buses = new Map<string, BusSpan>();

    flattenRun(root).forEach((node) => {
        nodes.set(node.id, node);
        node.children?.forEach((child) => parents.set(child.id, node));
    });

    for (const receiver of receivers) {
        const node = nodes.get(receiver);

        if (!node) {
            continue;
        }

        cards.add(receiver);

        const giver = node.handoff?.from;

        if (giver === receiver) {
            continue;
        }

        const path = giver ? pathBetween(root, giver, receiver) : null;

        if (path === null) {
            if (parents.has(receiver)) {
                drops.add(receiver);
            }

            continue;
        }

        path.forEach((id, index) => {
            const isChild = (neighbour: string | undefined) =>
                neighbour !== undefined && parents.get(neighbour)?.id === id;
            const before = path[index - 1];
            const after = path[index + 1];

            [before, after].filter(isChild).forEach((child) => drops.add(child));

            if (!isChild(before) && !isChild(after)) {
                return;
            }

            const point = (neighbour: string | undefined): BusPoint =>
                isChild(neighbour) ? nodes.get(id)!.children!.findIndex((child) => child.id === neighbour) : 'center';
            const span = { from: point(before), to: point(after) };

            if (span.from === 'center' || span.to === 'center') {
                stubs.add(id);
            }

            buses.set(id, span);
        });
    }

    return { cards, drops, stubs, buses };
}

/**
 * The ids of the nodes handed work since the tree last changed, held for
 * `holdMs`. The handoffs a tree holds when first drawn are history, not
 * news, and the same handoff in fresh data (see `handoffKey`) is not new.
 * A root with another id is another run: it is drawn afresh, its handoffs
 * are history too, and the light of the run before goes out. A later
 * arrival takes the light from an earlier one.
 */
export function useHandoffArrivals(root: RunNode, holdMs: number = HANDOFF_LIGHT_MS): readonly string[] {
    const seen = useRef<{ run: string; keys: ReadonlyMap<string, string> } | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const [arrived, setArrived] = useState<{ run: string; ids: readonly string[] }>({ run: root.id, ids: [] });

    useEffect(() => {
        const keys = new Map(
            flattenRun(root)
                .filter((node) => node.handoff)
                .map((node) => [node.id, handoffKey(node.handoff!)] as const),
        );
        const before = seen.current;

        seen.current = { run: root.id, keys };

        if (before === null) {
            return;
        }

        if (before.run !== root.id) {
            clearTimeout(timer.current);
            setArrived({ run: root.id, ids: [] });

            return;
        }

        const fresh = [...keys].filter(([id, key]) => before.keys.get(id) !== key).map(([id]) => id);

        if (fresh.length === 0) {
            return;
        }

        setArrived({ run: root.id, ids: fresh });
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setArrived({ run: root.id, ids: [] }), holdMs);
    }, [root, holdMs]);

    useEffect(() => () => clearTimeout(timer.current), []);

    return arrived.run === root.id ? arrived.ids : NONE;
}

const NONE: readonly string[] = [];
