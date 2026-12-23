import { cutText, dataText, nodeName, plainText } from './text';
import { spanOf } from './time';
import type { RunNode, RunStatus, RunStep } from './types';

/*
 | The inbox's runs are a host's JSON, and may hold anything: a null run, a
 | run with no id, steps that are not a list, two runs with one id. They are
 | read once (see `cleanInbox`): an entry that is not an object with a
 | string or number id is left out, and each id keeps its first run. Keys
 | are ids, never the host's text.
 */

/** A column of the inbox. */
export type InboxColumnId = 'running' | 'needs-person' | 'ended';

/**
 * The inbox's columns, in order: work under way (queued, running or
 * waiting on something else), work waiting on a person, and work that has
 * ended, done, failed or stopped (D22).
 */
export const INBOX_COLUMNS: readonly { id: InboxColumnId; title: string }[] = [
    { id: 'running', title: 'Running' },
    { id: 'needs-person', title: 'Needs you' },
    { id: 'ended', title: 'Ended' },
];

/**
 * The column a run's status puts it in: Needs you while it waits on a
 * person, Ended once done, failed or stopped, and Running otherwise, a
 * status the library does not know (a newer server's) included.
 */
export function inboxColumn(status: unknown): InboxColumnId {
    if (status === 'needs-person') {
        return 'needs-person';
    }

    return status === 'done' || status === 'failed' || status === 'stopped' ? 'ended' : 'running';
}

/** A run as the inbox holds it: its id as text, the host's own object, and its column. */
export type InboxEntry = {
    key: string;
    run: RunNode;
    column: InboxColumnId;
};

/** The runs as the inbox draws them: in the order given, by column, and the ids left out because they came before. */
export type CleanInbox = {
    entries: InboxEntry[];
    columns: Record<InboxColumnId, InboxEntry[]>;
    duplicates: string[];
};

/** True for an entry of the data: an object, not a list. */
function isEntry(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** An id as text: a string, or a finite number as written; anything else is no id. */
function idText(value: unknown): string | null {
    if (typeof value === 'string') {
        return value;
    }

    return typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
}

/**
 * Reads the runs once. An entry that is not an object with a string or
 * finite number id is left out, and runs that are not a list are none.
 * Each id keeps its first run, a numeric id read as its text, and the
 * later ones are named in `duplicates`. A run kept is the host's own
 * object, so a callback is called with what the host passed.
 */
export function cleanInbox(runs: unknown): CleanInbox {
    const entries: InboxEntry[] = [];
    const columns: CleanInbox['columns'] = { running: [], 'needs-person': [], ended: [] };
    const duplicates: string[] = [];
    const seen = new Set<string>();

    if (!Array.isArray(runs)) {
        return { entries, columns, duplicates };
    }

    for (const run of runs as readonly unknown[]) {
        if (!isEntry(run)) {
            continue;
        }

        const key = idText(run.id);

        if (key === null) {
            continue;
        }

        if (seen.has(key)) {
            duplicates.push(key);
            continue;
        }

        seen.add(key);

        const entry: InboxEntry = { key, run: run as unknown as RunNode, column: inboxColumn(run.status) };

        entries.push(entry);
        columns[entry.column].push(entry);
    }

    return { entries, columns, duplicates };
}

/** How many of a run's latest steps its card unfolds to: the last of them, the earlier ones counted. */
export const STEPS_SHOWN = 20;

/**
 * The steps a run's card unfolds to: its last `STEPS_SHOWN`, oldest first,
 * and how many earlier ones are not shown. A step that is not an object, or
 * whose label is no text (see `dataText`), is left out, and steps that are
 * not a list are none.
 */
export function inboxSteps(run: RunNode): { steps: RunStep[]; earlier: number } {
    const given: readonly unknown[] = Array.isArray(run.steps) ? run.steps : [];
    const steps = given.filter((step): step is RunStep => isEntry(step) && plainText(step.label) !== '');
    const earlier = Math.max(0, steps.length - STEPS_SHOWN);

    return { steps: earlier > 0 ? steps.slice(earlier) : steps, earlier };
}

/** True while a run has started and runs to now: the inbox's clock ticks only then. */
export function inboxLive(entries: readonly InboxEntry[]): boolean {
    return entries.some(({ run }) => spanOf(run, 0)?.live === true);
}

/**
 * How many cards each column draws of `counts`, within `budget` in all:
 * every card when they fit; otherwise an even share each, a column that
 * holds fewer than its share giving what it leaves to the others, and
 * what does not divide evenly going one each to the first columns.
 */
export function shareBudget(counts: readonly number[], budget: number): number[] {
    const shares = counts.map(() => 0);
    let left = Math.max(0, Math.floor(budget));
    let open = counts.flatMap((count, column) => (count > 0 ? [column] : []));

    while (left > 0 && open.length > 0) {
        const share = Math.floor(left / open.length);

        if (share === 0) {
            for (const column of open.slice(0, left)) {
                shares[column] += 1;
            }

            break;
        }

        for (const column of open) {
            const taken = Math.min(share, counts[column] - shares[column]);

            shares[column] += taken;
            left -= taken;
        }

        open = open.filter((column) => shares[column] < counts[column]);
    }

    return shares;
}

/** The statuses that a screen reader is told a run came to: a person's turn, and each way of ending. */
const TOLD: ReadonlyMap<string, string> = new Map([
    ['needs-person', 'needs you'],
    ['done', 'is done'],
    ['failed', 'failed'],
    ['stopped', 'stopped'],
]);

/**
 * The runs that came to need a person, or ended, since `before` (each
 * run's status by key, as the inbox last drew it): a run new to the inbox
 * in one of those statuses, or one whose status changed to one. A run that
 * keeps its status, or comes to another, is not named.
 */
export function inboxArrivals(before: ReadonlyMap<string, unknown>, entries: readonly InboxEntry[]): InboxEntry[] {
    return entries.filter(({ key, run }) => TOLD.has(run.status) && (!before.has(key) || before.get(key) !== run.status));
}

/** How long a run's telling may be, as the other run views cut theirs. */
const TOLD_LENGTH = 200;

/** What a screen reader is told of a run that arrived (see `inboxArrivals`): `Nightly build failed.`, cut to 200 characters. */
export function arrivalText(run: RunNode): string {
    const status: RunStatus = run.status;

    return cutText(plainText(`${nodeName(run)} ${TOLD.get(status) ?? dataText(status)}.`), TOLD_LENGTH);
}
