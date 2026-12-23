import { isKnownStatus, RUN_STATUSES } from './status';
import { dataText } from './text';
import { indexRun } from './tree';
import type { RunIndex } from './tree';
import type { RunNode, RunStatus } from './types';

/*
 | The fleet's model: several runs side by side, each summed up from its
 | tree. A host's JSON may hold anything where a run goes, and ids are meant
 | to be unique, so the runs are cleaned as the lanes clean theirs: the
 | first run of each id is kept, and anything that is not an object with a
 | string or number id is left out.
 */

/** A run as the fleet draws it: its id as text (`key`), the run, and the run's index, which its card reads its counts, time and totals from. */
export type FleetRun = {
    readonly key: string;
    readonly run: RunNode;
    readonly index: RunIndex;
};

/** What the fleet was given, cleaned: the runs to draw, in order, and the ids left out because they came before. */
export type CleanFleet = {
    runs: FleetRun[];
    duplicates: string[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string | number => typeof value === 'string' || typeof value === 'number';

/*
 | Each run as the fleet draws it, kept by the object the host passed: a
 | host that passes the same run again, unchanged, as a page does that
 | reloads one run of several, has it read from here rather than walked
 | again, and its card, given the same entry, is not drawn again. A run with
 | a number id is drawn as a copy with its id as text, kept here too. An
 | object keeps its id, as a host's data is not changed in place.
 */
const kept = new WeakMap<object, FleetRun>();

function fleetRunOf(given: Record<string, unknown>, key: string): FleetRun {
    const known = kept.get(given);

    if (known !== undefined && known.key === key) {
        return known;
    }

    const run = (given.id === key ? given : { ...given, id: key }) as RunNode;
    const made: FleetRun = { key, run, index: indexRun(run) };

    kept.set(given, made);

    return made;
}

/**
 * The runs as the fleet draws them, in the order given. An entry that is
 * not an object with a string or number id is left out, and anything but
 * a list is no runs. The first run of each id is kept, and a later one is
 * named in `duplicates`. A number id is read as its text.
 */
export function cleanFleet(given: unknown): CleanFleet {
    const runs: FleetRun[] = [];
    const duplicates: string[] = [];
    const keys = new Set<string>();

    if (!Array.isArray(given)) {
        return { runs, duplicates };
    }

    for (const entry of given as readonly unknown[]) {
        if (!isRecord(entry) || !isId(entry.id)) {
            continue;
        }

        const key = String(entry.id);

        if (keys.has(key)) {
            duplicates.push(key);
            continue;
        }

        keys.add(key);
        runs.push(fleetRunOf(entry, key));
    }

    return { runs, duplicates };
}

/** How many runs the fleet holds, how many of them are in each status, by each run's own, and their costs and tokens, each run's whole tree. */
export type FleetCounts = Record<RunStatus, number> & {
    runs: number;
    cost: number | null;
    tokens: number | null;
};

const add = (sum: number | null, value: number | null): number | null => (value === null ? sum : (sum ?? 0) + value);

/**
 * The fleet's counts: the runs, and how many are in each status by the
 * run's own status (a run that needs a person is one, however many of its
 * steps wait), with its cost and tokens summed over every run's tree, or
 * null where no run has any. A status the library does not know counts in
 * the runs only.
 */
export function countFleet(runs: readonly FleetRun[]): FleetCounts {
    const counts = { runs: runs.length, cost: null, tokens: null } as FleetCounts;

    for (const status of RUN_STATUSES) {
        counts[status] = 0;
    }

    for (const { run, index } of runs) {
        const status = run.status;

        if (typeof status === 'string' && isKnownStatus(status)) {
            counts[status] += 1;
        }

        const { totals } = index.nodes.get(run.id)!;

        counts.cost = add(counts.cost, totals.cost);
        counts.tokens = add(counts.tokens, totals.tokens);
    }

    return counts;
}

/** True while a run of the fleet has started and something in it runs to now: the fleet's clock ticks only then. */
export function fleetLive(runs: readonly FleetRun[]): boolean {
    return runs.some(({ run, index }) => {
        const { span } = index.nodes.get(run.id)!;

        return span.start !== null && span.live;
    });
}

/**
 * The runs whose cards are drawn: the first `shown`, and the open run's
 * after them when it is not one of those, so a run the app opens is always
 * drawn with its tree.
 */
export function drawnRuns(runs: readonly FleetRun[], shown: number, openKey: string | null): FleetRun[] {
    const drawn = runs.slice(0, shown);

    if (openKey !== null && !drawn.some(({ key }) => key === openKey)) {
        const open = runs.find(({ key }) => key === openKey);

        if (open !== undefined) {
            drawn.push(open);
        }
    }

    return drawn;
}

/** Each run's status, by its key, as text: a status that is not text is none, so a new object each time is no change. */
export type FleetStatuses = ReadonlyMap<string, string>;

/**
 * The runs whose status changed since `before`, and the runs new since,
 * in order, with each run's status now, for the next call. With no runs
 * before (the first data, or the first after none), nothing has changed:
 * a screen reader is told of changes, not of what was there.
 */
export function statusChanges(before: FleetStatuses | null, runs: readonly FleetRun[]): { statuses: Map<string, string>; changed: string[] } {
    const statuses = new Map(runs.map(({ key, run }) => [key, dataText(run.status)] as const));

    if (before === null || before.size === 0) {
        return { statuses, changed: [] };
    }

    const changed = runs.filter(({ key }) => before.get(key) !== statuses.get(key)).map(({ key }) => key);

    return { statuses, changed };
}
