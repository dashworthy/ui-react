import type { RunNode, RunStatus } from '../../lib/runs/types';
import { cancelledRun, finishedRun, releaseRun, researchRun } from './run-fixtures';

/*
 | Runs for the fleet's stories and tests: a project's runs in flight, side
 | by side, built back from `now` so their times read as runs under way.
 | The names are generic. Each run's id is its own, as the fleet keys its
 | cards by them; the steps inside two runs may share ids, as each run's
 | tree is its own.
 */

const SECOND = 1_000;

/** A moment `seconds` after `start`, as an ISO string, the form an app's JSON sends. */
const after = (start: number, seconds: number) => new Date(start + seconds * SECOND).toISOString();

/** An import that fans out over three sources, one still loading, 6 minutes in. */
export function importRun(now: number): RunNode {
    const start = now - 360 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'nightly-import',
        name: 'Nightly import',
        caption: 'import.yml v12',
        status: 'running',
        start: at(0),
        activity: 'Loading the orders source',
        children: [
            { id: 'fetch', name: 'Fetch', caption: 'stage', status: 'done', start: at(0), end: at(40), activity: 'Fetched 3 exports' },
            {
                id: 'load',
                name: 'Load',
                caption: 'parallel',
                status: 'running',
                parallel: true,
                start: at(40),
                handoff: { from: 'fetch', text: '3 exports, 41 MB', at: at(40) },
                children: [
                    { id: 'customers', name: 'customers', caption: 'item', status: 'done', start: at(40), end: at(150) },
                    { id: 'products', name: 'products', caption: 'item', status: 'done', start: at(40), end: at(95) },
                    {
                        id: 'orders',
                        name: 'orders',
                        caption: 'item',
                        status: 'running',
                        start: at(40),
                        activity: 'Row 1,204,000 of 2,900,000',
                    },
                ],
            },
            { id: 'report', name: 'Report', caption: 'stage', status: 'not-started' },
        ],
    };
}

/** A docs build whose link check failed, 4 minutes ago. */
export function docsRun(now: number): RunNode {
    const start = now - 540 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'docs-rebuild',
        name: 'Docs site rebuild',
        caption: 'docs.yml v3',
        status: 'failed',
        start: at(0),
        end: at(300),
        activity: 'The link check failed',
        reason: '2 links answered 404.',
        children: [
            { id: 'build', name: 'Build', caption: 'stage', status: 'done', start: at(0), end: at(210), activity: 'Built 312 pages' },
            {
                id: 'check',
                name: 'Check',
                caption: 'stage',
                status: 'failed',
                start: at(210),
                end: at(300),
                reason: '2 links answered 404: /guide/setup, /api/v1.',
                handoff: { from: 'build', text: '312 pages to check', at: at(210) },
                children: [
                    {
                        id: 'check-links',
                        name: 'check-links',
                        caption: 'command',
                        status: 'failed',
                        start: at(211),
                        end: at(299),
                        activity: 'Exit code 1',
                    },
                ],
            },
            { id: 'deploy', name: 'Deploy', caption: 'stage', status: 'not-started' },
        ],
    };
}

/** A check that waits on another run to finish first. */
export function waitingRun(now: number): RunNode {
    const start = now - 150 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'changelog-check',
        name: 'Changelog check',
        caption: 'changelog.yml v5',
        status: 'waiting',
        start: at(0),
        activity: 'Waiting for the nightly import',
        children: [
            {
                id: 'wait',
                name: 'Wait',
                caption: 'dependency',
                status: 'waiting',
                start: at(0),
                reason: 'Waits for the nightly import to finish.',
            },
            { id: 'compare', name: 'Compare', caption: 'stage', status: 'not-started' },
        ],
    };
}

/** A run queued, not started: the root alone. */
export function queuedRun(): RunNode {
    return { id: 'translation-sync', name: 'Translation sync', caption: 'i18n.yml v2', status: 'not-started' };
}

/**
 * A project's runs in flight, as a host shows them above its runs list:
 * release notes waiting on a person's sign-off, an import loading, a docs
 * build that failed, a check waiting on another run, a run queued, and two
 * that ended in the last hour.
 */
export function projectRuns(now: number): RunNode[] {
    return [
        { ...releaseRun(now), id: 'release-notes', caption: 'notes.yml v4' },
        importRun(now),
        docsRun(now),
        waitingRun(now),
        queuedRun(),
        { ...finishedRun(now - 1_200 * SECOND), id: 'release-notes-41', name: 'Release notes for 4.1', caption: 'notes.yml v4' },
        { ...cancelledRun(now - 900 * SECOND), id: 'release-notes-43', caption: 'notes.yml v4' },
    ];
}

/** The same runs, every one ended: nothing ticks. */
export function endedRuns(now: number): RunNode[] {
    return [
        { ...finishedRun(now), id: 'release-notes', caption: 'notes.yml v4' },
        docsRun(now),
        { ...cancelledRun(now - 900 * SECOND), id: 'release-notes-43', caption: 'notes.yml v4' },
    ];
}

/** Runs whose parts carry cost and tokens, as runs of model-backed workers can. */
export function usageRuns(now: number): RunNode[] {
    return [
        researchRun(now),
        {
            ...researchRun(now - 600 * SECOND),
            id: 'brief-2',
            name: 'Pricing brief',
            status: 'done',
            end: after(now, -300),
            children: [],
            activity: 'Sent the brief',
        },
    ];
}

const STATUSES: readonly RunStatus[] = ['running', 'done', 'done', 'needs-person', 'failed', 'waiting', 'done', 'stopped'];

/** `count` small runs, each a stage or two, in a turn of statuses: for the budget and for a long list. */
export function manyRuns(now: number, count: number): RunNode[] {
    return Array.from({ length: count }, (_, index) => {
        const status = STATUSES[index % STATUSES.length];
        const start = now - (60 + index * 7) * SECOND;
        const live = status === 'running' || status === 'needs-person' || status === 'waiting';
        const end = live ? undefined : after(start, 50);

        return {
            id: `batch-${index + 1}`,
            name: `Batch item ${index + 1}`,
            caption: 'batch.yml v1',
            status,
            start: after(start, 0),
            end,
            activity: live ? 'Working on it' : 'Ended',
            children: [{ id: `batch-${index + 1}-stage`, name: 'Process', caption: 'stage', status, start: after(start, 0), end }],
        };
    });
}

/** Runs with names, captions and activities far longer than a card. */
export function longNameRuns(now: number): RunNode[] {
    return [
        {
            ...importRun(now),
            name: 'Nightly import of every customer, product and order export from the warehouse and the shop',
            caption: 'a flow with a very long file name for its version, import-everything-nightly.yml v128',
            activity: 'Loading the orders source, row 1,204,000 of 2,900,000, at about 9,000 rows a second',
        },
        docsRun(now),
    ];
}
