import type { LanesExtent } from './lanes';
import { isEnded } from './status';
import { spanAt, indexRun } from './tree';
import type { RunCounts, RunIndexEntry, SpanParts } from './tree';
import { spanOf } from './time';
import type { RunNode } from './types';

/*
 | The branch graph's layout: a run drawn as lanes over time, a lane for the
 | run and one for each branch of a parallel stage, forked from its parent's
 | lane and joined back to it. Like the rest of the run model, nothing here
 | recurses over the host's JSON: a run is read in `indexRun`'s one walk, and
 | its nodes are laid out in that order, depth first, so a run nested or
 | spread as far as a host sends it does not overflow the stack.
 */

/** How many rows of group brackets a lane draws over its steps: a group nested this deep or deeper is listed, not drawn. */
export const GROUP_ROWS = 3;

/**
 * How a node is drawn: a `step` (a node with no children) as a block on its
 * lane; a `fork` (a parallel stage with branches) as a block its branches
 * leave from and come back to, each branch on a lane of its own; a `group`
 * (a node whose children run one after another) as a bracket over them.
 */
export type BranchKind = 'step' | 'fork' | 'group';

/** A node as the graph draws it. */
export type BranchItem = {
    /** Its id, as text. */
    key: string;
    node: RunNode;
    kind: BranchKind;
    /** The track it is drawn on: its index in `BranchLayout.tracks`. */
    track: number;
    /** How many groups it sits in on its track: 0 for the node the track holds. */
    depth: number;
    /** A group's bracket row on its lane, 0 the top; null for a step or a fork, and for a group nested `GROUP_ROWS` deep or more. */
    row: number | null;
    /** What its time is made of, with all under it: `spanAt(parts, now)` is its span as of now. */
    parts: SpanParts;
    /** Its parent's key; null for the run. */
    parent: string | null;
    /** How many children it keeps: a fork's branches, a group's steps. */
    size: number;
};

/**
 * A stretch of a lane: the run's own, or a branch's, from the moment the
 * branch started, when it leaves its parent's lane, to the moment it joined
 * back (its end), or to now while it is live.
 */
export type BranchTrack = {
    index: number;
    /** The key of the node it holds: the run, or a branch. */
    owner: string;
    /** The track it forked from; null for the run's. */
    parent: number | null;
    /** The key of the fork it left from; null for the run's. */
    fork: string | null;
    /** Its place among its fork's branches, from 0. */
    position: number;
    /** How many branches its fork has. */
    siblings: number;
    /** Its lane, 0 the run's; null for a branch that has not started, which is listed, not drawn. */
    lane: number | null;
    /** What its owner's time is made of, with all under it. */
    parts: SpanParts;
};

/** A run laid out as lanes over time. */
export type BranchLayout = {
    /** Every node drawn, depth first, the run first. */
    items: readonly BranchItem[];
    byKey: ReadonlyMap<string, BranchItem>;
    tracks: readonly BranchTrack[];
    laneCount: number;
    /** Each lane's rows of group brackets over its steps. */
    bracketRows: readonly number[];
    /** The run's time without now, as ./lanes measures its blocks (see `windowOf`). */
    extent: LanesExtent;
    /** The nodes under the run, by status (see `countStatuses`). */
    counts: RunCounts;
    /** The ids left out because a node before them had the same id, as text, in the order they came. */
    duplicates: readonly string[];
};

/** A run's time as a share of its length that keeps a lane from a branch that has just joined, so two branches do not seem one. */
const LANE_GAP_SHARE = 0.02;

/** A stretch of a lane taken by a track, in epoch milliseconds; `hi` is infinite while it is live. */
type Taken = { lo: number; hi: number };

/** The stretch a track takes on its lane, from its start to its end, or null when it has not started. */
function takenBy(track: BranchTrack): Taken | null {
    const span = spanAt(track.parts, Number.NEGATIVE_INFINITY);

    if (span === null) {
        return null;
    }

    return { lo: span.start, hi: track.parts.live ? Number.POSITIVE_INFINITY : (span.end ?? span.start) };
}

function emptyExtent(): LanesExtent {
    return { first: Number.POSITIVE_INFINITY, lastEnded: Number.NEGATIVE_INFINITY, lastLive: Number.NEGATIVE_INFINITY, hasLive: false };
}

/** Adds a node's own time to the run's, as `lanesExtent` measures a block. */
function addToExtent(extent: LanesExtent, node: RunNode): void {
    const span = spanOf(node, Number.NEGATIVE_INFINITY);

    if (span === null) {
        return;
    }

    extent.first = Math.min(extent.first, span.start);

    if (span.live) {
        extent.hasLive = true;
        extent.lastLive = Math.max(extent.lastLive, span.start);
    } else {
        extent.lastEnded = Math.max(extent.lastEnded, span.end ?? span.start);
    }
}

/**
 * A run laid out as lanes over time. The run is the first track, on lane 0.
 * Each child of a parallel stage (`parallel: true`) with children is a
 * branch: a track of its own, which leaves its parent's lane when the
 * branch starts and joins it again when the branch ends. A node with
 * children that run one after another is a group: a bracket over them on
 * its own track. A track takes the first lane below its parent's on which
 * everything ended a fiftieth of the run's time before it starts, and holds
 * it to its end (to now while live), so a lane is taken again once its
 * branch has joined, and the graph is only as tall as the most branches at
 * once. A branch that has not started takes no lane. The first node of each id is kept, an id
 * and its number being one; a later one is left out, with what is under
 * it, and named in `duplicates`.
 */
export function layoutBranches(root: RunNode): BranchLayout {
    const index = indexRun(root);
    const items: BranchItem[] = [];
    const byKey = new Map<string, BranchItem>();
    const tracks: BranchTrack[] = [];
    const duplicates = index.duplicates.map(String);
    const extent = emptyExtent();
    /* The raw ids of the nodes left out here, a number whose text came before, so what is under them is left out too. */
    const dropped = new Set<unknown>();
    const kept = new Map<unknown, BranchItem>();

    for (const entry of index.nodes.values() as Iterable<RunIndexEntry>) {
        const id: unknown = entry.node.id;
        const key = String(id);

        if (entry.parent !== null && dropped.has(entry.parent)) {
            dropped.add(id);
            continue;
        }

        if (byKey.has(key)) {
            dropped.add(id);
            duplicates.push(key);
            continue;
        }

        const parent = entry.parent === null ? null : kept.get(entry.parent)!;
        const kind: BranchKind = entry.children.length === 0 ? 'step' : entry.node.parallel === true ? 'fork' : 'group';
        let track: number;
        let depth: number;

        if (parent === null || parent.kind === 'fork') {
            track = tracks.length;
            depth = 0;
            tracks.push({
                index: track,
                owner: key,
                parent: parent === null ? null : parent.track,
                fork: parent === null ? null : parent.key,
                position: parent === null ? 0 : parent.size,
                siblings: parent === null ? 1 : 0,
                lane: null,
                parts: entry.span,
            });
        } else {
            track = parent.track;
            depth = parent.depth + 1;
        }

        const item: BranchItem = {
            key,
            node: entry.node,
            kind,
            track,
            depth,
            row: kind === 'group' && depth < GROUP_ROWS ? depth : null,
            parts: entry.span,
            parent: parent === null ? null : parent.key,
            size: 0,
        };

        if (parent !== null) {
            parent.size += 1;
        }

        items.push(item);
        byKey.set(key, item);
        kept.set(id, item);
        addToExtent(extent, entry.node);
    }

    /* A fork's branches counted as kept, now that every node is read. */
    for (const track of tracks) {
        if (track.fork !== null) {
            track.siblings = byKey.get(track.fork)!.size;
        }
    }

    const laneCount = placeTracks(tracks, extent);
    const bracketRows: number[] = Array.from({ length: laneCount }, () => 0);

    for (const item of items) {
        const lane = tracks[item.track].lane;

        if (item.row !== null && lane !== null) {
            bracketRows[lane] = Math.max(bracketRows[lane], item.row + 1);
        }
    }

    return { items, byKey, tracks, laneCount, bracketRows, extent, counts: index.counts, duplicates };
}

/**
 * Gives each track its lane (see `layoutBranches`), in order, so a parent
 * has its lane before its branches look below it, and says how many lanes
 * there are. A lane is free for a branch once everything on it ended a
 * fiftieth of the run's time before the branch starts: a min tree over the
 * lanes keeps when each is next free, so each branch finds its first free
 * lane in log time and a fork of tens of thousands of branches is laid out
 * in n log n.
 */
function placeTracks(tracks: BranchTrack[], extent: LanesExtent): number {
    const end = Math.max(extent.lastEnded, extent.lastLive);
    const gap = extent.first === Number.POSITIVE_INFINITY ? 1 : Math.max(1, (end - extent.first) * LANE_GAP_SHARE);
    /*
     | When each lane is next free for a branch (the end of the last stretch on
     | it and the gap; infinite while that is live), in a tree that keeps the
     | least of each span of lanes, so the first free lane below a parent's is
     | found in log time. A lane not used yet is free at once.
     */
    let size = 1;

    while (size < tracks.length + 1) {
        size *= 2;
    }

    const least = new Float64Array(2 * size).fill(Number.NEGATIVE_INFINITY);
    const setLane = (lane: number, ready: number) => {
        let i = lane + size;

        least[i] = Math.max(least[i], ready);

        for (i >>= 1; i >= 1; i >>= 1) {
            least[i] = Math.min(least[2 * i], least[2 * i + 1]);
        }
    };
    /* The first lane from `from` on that is free before `lo`. */
    const firstFree = (from: number, lo: number): number => {
        let i = from + size;

        if (least[i] < lo) {
            return from;
        }

        for (;;) {
            while ((i & 1) === 1) {
                i >>= 1;
            }

            if (i === 0) {
                return size;
            }

            i += 1;

            if (least[i] < lo) {
                break;
            }
        }

        while (i < size) {
            i = least[2 * i] < lo ? 2 * i : 2 * i + 1;
        }

        return i - size;
    };
    let count = 0;

    for (const track of tracks) {
        const want = takenBy(track);

        if (track.parent === null) {
            track.lane = 0;
            setLane(0, (want?.hi ?? Number.NEGATIVE_INFINITY) + gap);
            count = Math.max(count, 1);
            continue;
        }

        if (want === null) {
            continue;
        }

        const lane = firstFree((tracks[track.parent].lane ?? 0) + 1, want.lo);

        setLane(lane, want.hi + gap);
        track.lane = lane;
        count = Math.max(count, lane + 1);
    }

    return count;
}

/**
 * Whether each fork has joined, by its key: true once the parallel stage
 * has ended (done, failed or stopped), its branches all back.
 */
export function joinedForks(layout: BranchLayout): Map<string, boolean> {
    return new Map(layout.items.filter((item) => item.kind === 'fork').map((item) => [item.key, isEnded(item.node.status)]));
}
