import { useEffect, useRef, useState } from 'react';
import { HANDOFF_LIGHT_MS, handoffKey, HANDOFFS_LIT } from './handoffs';
import { dataText } from './text';
import { toMs } from './time';
import type { RunHandoff, RunHandoffItem, RunHandoffItemKind, RunPart, RunRelay } from './types';

/*
 | A relay's JSON is a host's, and may hold anything: a null step, items
 | that are not a list, two steps or handoffs with one id. The relay is read
 | once, into an index (see `indexRelay`): entries that are not objects are
 | left out, a list that is not an array is empty, and each id keeps its
 | first entry. Keys are built from ids and moments only, never from the
 | host's objects or text.
 */

/** True for something a relay's data can hold as an entry: an object, not a list. */
function isEntry(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A list from the data: its entries that are objects, or none when it is not an array. */
function entries<T>(value: unknown): T[] {
    return Array.isArray(value) ? (value.filter(isEntry) as T[]) : [];
}

/** An id as text: a string, or a finite number as written; anything else is no id. */
export function idText(value: unknown): string | null {
    if (typeof value === 'string') {
        return value;
    }

    return typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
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
 * of are left out; items keep their order within a group. Items that are
 * not objects are left out, and items that are not a list are none.
 */
export function groupHandoffItems(items: unknown): HandoffItemGroup[] {
    const groups = new Map<HandoffItemGroup['kind'], RunHandoffItem[]>();

    for (const item of entries<RunHandoffItem>(items)) {
        const kind = groupOf(item);
        const grouped = groups.get(kind);

        if (grouped) {
            grouped.push(item);
        } else {
            groups.set(kind, [item]);
        }
    }

    return [...HANDOFF_ITEM_KINDS, 'other' as const].flatMap((kind) => {
        const grouped = groups.get(kind);

        return grouped ? [{ kind, items: grouped }] : [];
    });
}

/**
 * What tells one handoff of a relay from another: #26's `handoffKey`, with
 * the handoff's taker as its receiver. Its id, or without one (none, or
 * null) its giver, its taker, its moment and its `occurrence` among
 * handoffs alike in those (from 0). Never its text: a giver that writes its
 * handoff as it goes sends a longer text in each update, and that is the
 * same handoff. The taker counts, as a fan-out hands work to each branch at
 * once.
 */
export function relayHandoffKey(handoff: RunHandoff, occurrence = 0): string {
    const id = idText(handoff.id);

    if (id !== null) {
        return handoffKey({ id });
    }

    return handoffKey({ from: handoff.from, at: handoff.at }, dataText(handoff.to), occurrence);
}

/** A handoff as the relay draws it: the handoff, its key, its ends' ids, and its items, grouped and counted once. */
export type RelayHandoff = {
    readonly handoff: RunHandoff;
    readonly key: string;
    readonly from: string | null;
    readonly to: string | null;
    readonly groups: readonly HandoffItemGroup[];
    readonly items: number;
    readonly lost: number;
};

/** A step as the relay draws it: the step, and its id as text. */
export type RelayStep = {
    readonly step: RunPart;
    readonly id: string;
};

/** A relay read once: what the view draws, where each handoff sits, and what it all counts. */
export type RelayIndex = {
    /** The run's id as text, or null for none. */
    readonly id: string | null;
    /** The steps that are objects with an id, in order, the first of each id. */
    readonly steps: readonly RelayStep[];
    /** Each step's place in `steps`, by id. */
    readonly positions: ReadonlyMap<string, number>;
    /** The handoffs that are objects, in order, the first of each id. */
    readonly handoffs: readonly RelayHandoff[];
    /** Each handoff by its key. */
    readonly byKey: ReadonlyMap<string, RelayHandoff>;
    /** The handoffs in each gap: gap 0 is before the first step, gap `n` after step `n`. */
    readonly gaps: readonly (readonly RelayHandoff[])[];
    /** The handoffs that name no step of the relay, drawn in one "Unknown step" column at the end. */
    readonly unknown: readonly RelayHandoff[];
    readonly counts: { readonly steps: number; readonly handoffs: number; readonly items: number; readonly lost: number };
    /** The ids of the steps and handoffs left out because an earlier one has the same id, in the order they came. */
    readonly duplicates: { readonly steps: readonly string[]; readonly handoffs: readonly string[] };
    /** True when the relay holds no step and no handoff. */
    readonly empty: boolean;
};

/**
 * Reads a relay once. Each handoff sits right after the step that gave it,
 * wherever it went, as the relay reads from left to right; one from
 * outside the relay sits right before the step it went to; one that names
 * no step of the relay goes in the "Unknown step" column. Within a gap,
 * handoffs keep the order they were given in.
 */
export function indexRelay(relay: RunRelay): RelayIndex {
    const data: Partial<RunRelay> = isEntry(relay) ? relay : {};
    const steps: RelayStep[] = [];
    const positions = new Map<string, number>();
    const duplicates = { steps: [] as string[], handoffs: [] as string[] };

    for (const step of entries<RunPart>(data.steps)) {
        const id = idText(step.id);

        if (id === null) {
            continue;
        }

        if (positions.has(id)) {
            duplicates.steps.push(id);
            continue;
        }

        positions.set(id, steps.length);
        steps.push({ step, id });
    }

    const handoffs: RelayHandoff[] = [];
    const byKey = new Map<string, RelayHandoff>();
    const alike = new Map<string, number>();
    const gaps: RelayHandoff[][] = Array.from({ length: steps.length + 1 }, () => []);
    const unknown: RelayHandoff[] = [];
    const counts = { steps: steps.length, handoffs: 0, items: 0, lost: 0 };

    for (const handoff of entries<RunHandoff>(data.handoffs)) {
        const id = idText(handoff.id);
        let key: string;

        if (id !== null) {
            key = relayHandoffKey(handoff);

            if (byKey.has(key)) {
                duplicates.handoffs.push(id);
                continue;
            }
        } else {
            const base = relayHandoffKey(handoff);
            const occurrence = alike.get(base) ?? 0;

            alike.set(base, occurrence + 1);
            key = relayHandoffKey(handoff, occurrence);
        }

        const groups = groupHandoffItems(handoff.items);
        const items = groups.reduce((sum, group) => sum + group.items.length, 0);
        const lost = groups.reduce((sum, group) => sum + group.items.filter((item) => item.lost).length, 0);
        const entry: RelayHandoff = { handoff, key, from: idText(handoff.from), to: idText(handoff.to), groups, items, lost };
        const giver = entry.from === null ? undefined : positions.get(entry.from);
        const taker = entry.to === null ? undefined : positions.get(entry.to);

        if (giver !== undefined) {
            gaps[giver + 1].push(entry);
        } else if (taker !== undefined) {
            gaps[taker].push(entry);
        } else {
            unknown.push(entry);
        }

        handoffs.push(entry);
        byKey.set(key, entry);
        counts.handoffs += 1;
        counts.items += items;
        counts.lost += lost;
    }

    return {
        id: idText(data.id),
        steps,
        positions,
        handoffs,
        byKey,
        gaps,
        unknown,
        counts,
        duplicates,
        empty: steps.length === 0 && handoffs.length === 0,
    };
}

/** Each gap's handoffs, and those that name no step of the relay (see `indexRelay`). */
export function placeHandoffs(relay: RunRelay): { gaps: RunHandoff[][]; unknown: RunHandoff[] } {
    const index = indexRelay(relay);

    return {
        gaps: index.gaps.map((gap) => gap.map((entry) => entry.handoff)),
        unknown: index.unknown.map((entry) => entry.handoff),
    };
}

/** How many steps and handoffs a relay has, and how many items its handoffs passed on and lost. */
export function countRelay(relay: RunRelay): { steps: number; handoffs: number; items: number; lost: number } {
    return { ...indexRelay(relay).counts };
}

/**
 * True when `now` is the run `before` was: the same id, or without ids, a
 * step in common.
 */
export function sameRun(before: RelayIndex, now: RelayIndex): boolean {
    if (before.id !== null || now.id !== null) {
        return before.id === now.id;
    }

    return now.steps.some(({ id }) => before.positions.has(id));
}

/**
 * Which run the relay is drawing, as a number that goes up each time it
 * becomes another (see `sameRun`). It is worked out as the relay draws,
 * against the last relay that held anything, so a relay drawn empty while
 * it reloads is no switch.
 */
export function useRelayRun(index: RelayIndex): number {
    const [state, setState] = useState<{ run: number; last: RelayIndex | null; drawn: RelayIndex }>(() => ({
        run: 0,
        last: index.empty ? null : index,
        drawn: index,
    }));

    if (state.drawn === index) {
        return state.run;
    }

    const switched = !index.empty && state.last !== null && !sameRun(state.last, index);
    const next = { run: switched ? state.run + 1 : state.run, last: index.empty ? state.last : index, drawn: index };

    setState(next);

    return next.run;
}

/** What arrived: the keys lit, and every key that came in the last update that brought any. */
export type RelayArrivals = {
    /** The keys lit for a while: at most `HANDOFFS_LIT`, the most recent by `at`. */
    readonly lit: ReadonlySet<string>;
    /** Every key that arrived in the last update that brought any, in the relay's order, for the announcer. */
    readonly fresh: readonly string[];
};

const NO_ARRIVALS: RelayArrivals = { lit: new Set(), fresh: [] };

/** The `limit` most recent of `arrived` by `at` (none is the oldest; a tie goes to the later), in the relay's order. */
function mostRecent(arrived: readonly RelayHandoff[], limit: number): Set<string> {
    if (arrived.length <= limit) {
        return new Set(arrived.map((entry) => entry.key));
    }

    const kept = arrived
        .map((entry, place) => ({ entry, place, at: toMs(entry.handoff.at) ?? Number.NEGATIVE_INFINITY }))
        .sort((one, other) => one.at - other.at || one.place - other.place)
        .slice(-limit)
        .sort((one, other) => one.place - other.place);

    return new Set(kept.map(({ entry }) => entry.key));
}

/**
 * The handoffs that arrived since the relay last changed, the most recent
 * `HANDOFFS_LIT` (100) of them lit for `holdMs`, as #26's tree lights its own. The first data that holds anything,
 * at first or once the relay is another run (`run`, see `useRelayRun`), is
 * history, not news: it lights nothing. Data that holds nothing in between
 * leaves what was seen. The same handoff in fresh data, its text grown or
 * not (see `relayHandoffKey`), is not new. A later arrival takes the light
 * from an earlier one, and another run puts the light out.
 */
export function useRelayArrivals(index: RelayIndex, run: number, holdMs: number = HANDOFF_LIGHT_MS): RelayArrivals {
    /* `keys` is null until the run's first data that holds anything is seen. */
    const seen = useRef<{ run: number; keys: ReadonlySet<string> | null } | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const [arrived, setArrived] = useState<RelayArrivals>(NO_ARRIVALS);

    useEffect(() => {
        const before = seen.current;
        const keys = index.empty ? null : new Set(index.byKey.keys());

        if (before === null || before.run !== run) {
            if (before !== null) {
                clearTimeout(timer.current);
                setArrived(NO_ARRIVALS);
            }

            seen.current = { run, keys };

            return;
        }

        if (keys === null) {
            return;
        }

        seen.current = { run, keys };

        if (before.keys === null) {
            return;
        }

        const known = before.keys;
        const fresh = index.handoffs.filter((entry) => !known.has(entry.key));

        if (fresh.length === 0) {
            return;
        }

        setArrived({ lit: mostRecent(fresh, HANDOFFS_LIT), fresh: fresh.map((entry) => entry.key) });
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setArrived((current) => ({ lit: NO_ARRIVALS.lit, fresh: current.fresh })), holdMs);
    }, [index, run, holdMs]);

    useEffect(() => () => clearTimeout(timer.current), []);

    return arrived;
}
