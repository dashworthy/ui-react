import { useEffect, useRef, useState } from 'react';
import { dataText } from './text';
import { toMs } from './time';
import { FOLD_DEPTH, flattenRun, pathBetween } from './tree';
import type { RunIndex } from './tree';
import type { RunHandoff, RunNode } from './types';

/** How long a new handoff stays lit. */
export const HANDOFF_LIGHT_MS = 2_400;

/** How many of the handoffs that arrive together a view lights: the most recent. */
export const HANDOFFS_LIT = 100;

/**
 * What tells one handoff from another: its id, or without one (none, or
 * null) its giver, its `receiver` (its own `to` unless given), its moment,
 * and its `occurrence` among handoffs alike in those (from 0; a tree node
 * holds one handoff, so in a tree it is always 0). Never its text: a giver
 * that writes its handoff as it goes sends a longer text in each update,
 * and that is the same handoff. The key is built from the ids as text and
 * the moment in milliseconds, never from the host's objects.
 */
export function handoffKey(handoff: RunHandoff, receiver: string = dataText(handoff.to), occurrence: number = 0): string {
    if (typeof handoff.id === 'string' || typeof handoff.id === 'number') {
        return `id:${handoff.id}`;
    }

    return JSON.stringify([dataText(handoff.from), receiver, toMs(handoff.at), occurrence]);
}

/** Whether a value is a handoff a node can hold: an object, not a list. */
function isHandoff(value: unknown): value is RunHandoff {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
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
 * The `count` most recent of `receivers`, in the order they came: by when
 * each handoff says it was given, a handoff that does not say counting as
 * the oldest, and of two alike the later in the list.
 */
function mostRecent(index: RunIndex, receivers: readonly string[], count: number): readonly string[] {
    if (receivers.length <= count) {
        return receivers;
    }

    const ranked = receivers.map((id, order) => ({
        id,
        order,
        at: toMs(index.nodes.get(id)?.node.handoff?.at) ?? Number.NEGATIVE_INFINITY,
    }));

    ranked.sort((one, other) => (one.at === other.at ? other.order - one.order : one.at < other.at ? 1 : -1));

    const kept = new Set(ranked.slice(0, count).map(({ id }) => id));

    return receivers.filter((id) => kept.has(id));
}

/**
 * The connectors to light for handoffs just given to `receivers`: the way
 * along the tree from each one's giver, through every card between them.
 * Between siblings the light runs along their parent's bus and does not
 * climb to the parent's card. A handoff from outside the tree, or from no
 * one named, lights the drop into its card alone, and one a node gave
 * itself lights its card alone. Where two arrivals cross the same bus, the
 * later one's stretch is lit. It reads the run's index (see `indexRun`):
 * each id is its first node's, and a parent and a child's place among its
 * siblings are looked up, never searched for.
 *
 * One update lights at most `HANDOFFS_LIT` handoffs, the most recent, and a
 * way longer than `FOLD_DEPTH` steps lights its two end cards only, as a
 * tree never draws both ends of it at once. So the work is bounded however
 * deep or wide the run, and each way costs no more than its length.
 */
export function lightHandoffs(index: RunIndex, receivers: readonly string[]): ConnectorLights {
    const cards = new Set<string>();
    const drops = new Set<string>();
    const stubs = new Set<string>();
    const buses = new Map<string, BusSpan>();

    for (const receiver of mostRecent(index, receivers, HANDOFFS_LIT)) {
        const entry = index.nodes.get(receiver);

        if (!entry) {
            continue;
        }

        cards.add(receiver);

        const giver = entry.node.handoff?.from;

        if (giver === receiver) {
            continue;
        }

        if (typeof giver !== 'string' || !index.nodes.has(giver)) {
            if (entry.parent !== null) {
                drops.add(receiver);
            }

            continue;
        }

        const path = pathBetween(index, giver, receiver, FOLD_DEPTH);

        if (path === null) {
            cards.add(giver);
            continue;
        }

        path.forEach((id, step) => {
            const childOf = (neighbour: string | undefined) => {
                const child = neighbour === undefined ? undefined : index.nodes.get(neighbour);

                return child?.parent === id ? child : undefined;
            };
            const [before, after] = [childOf(path[step - 1]), childOf(path[step + 1])];

            [before, after].forEach((child) => child && drops.add(child.node.id));

            if (!before && !after) {
                return;
            }

            const span: BusSpan = { from: before?.position ?? 'center', to: after?.position ?? 'center' };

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
 * `holdMs`. The handoffs in the first data that holds anything (a node
 * under the root, or a handoff) are history, not news, so a run drawn
 * empty while it loads does not light what fills it. The same handoff in
 * fresh data, its text grown or not (see `handoffKey`), is not new. A root
 * with another id is another run: it starts again, its first data that
 * holds anything is history too, and the light of the run before goes
 * out. A later arrival takes the light from an earlier one.
 */
export function useHandoffArrivals(root: RunNode, holdMs: number = HANDOFF_LIGHT_MS): readonly string[] {
    /* `history` is false until the run's first data that holds anything is seen. */
    const seen = useRef<{ run: string; keys: ReadonlyMap<string, string>; history: boolean } | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const [arrived, setArrived] = useState<{ run: string; ids: readonly string[] }>({ run: root.id, ids: [] });

    useEffect(() => {
        const nodes = flattenRun(root);
        const keys = new Map(
            nodes.flatMap((node) =>
                isHandoff(node.handoff) ? [[node.id, handoffKey(node.handoff, String(node.id))] as const] : [],
            ),
        );
        const before = seen.current;
        const holdsAnything = nodes.length > 1 || keys.size > 0;

        if (before === null || before.run !== root.id) {
            if (before !== null) {
                clearTimeout(timer.current);
                setArrived({ run: root.id, ids: [] });
            }

            seen.current = { run: root.id, keys, history: holdsAnything };

            return;
        }

        /* Data that holds nothing, such as a run drawn empty again while it reloads, leaves what was seen. */
        if (!holdsAnything) {
            return;
        }

        seen.current = { run: root.id, keys, history: true };

        if (!before.history) {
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
