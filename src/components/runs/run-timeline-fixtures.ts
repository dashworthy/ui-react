import type { RunActor, RunNode, RunStatus, RunTimelineStep } from '../../lib/runs/types';
import { cancelledRun, finishedRun, releaseRun } from './run-fixtures';

/*
 | Runs for the run timeline's stories and tests. The release runs are the
 | run views' own (run-fixtures.ts), with who ran each stage and how the
 | sign-off was answered added; the others show what those do not: a step
 | tried again, a child run, every status at once, and a long run.
 */

const SECOND = 1_000;

/** A moment `seconds` after `start`, as an ISO string, the form an app's JSON sends. */
const after = (start: number, seconds: number) => new Date(start + seconds * SECOND).toISOString();

const agent = (name: string): RunActor => ({ name, kind: 'worker', caption: 'Claude Code' });
const tool = (name: string): RunActor => ({ name, kind: 'tool' });

/** Who ran each of the release runs' steps, by id: agents in the stages' roles, and the commands. */
const RELEASE_ACTORS: Record<string, RunActor> = {
    collect: agent('collector'),
    outline: agent('planner'),
    write: agent('writer'),
    'edit-1': agent('editor'),
    'edit-2': agent('editor'),
    'spelling-1': tool('spellcheck'),
    'spelling-2': tool('spellcheck'),
    'links-1': tool('check-links'),
    'links-2': tool('check-links'),
    'check-links-1': tool('check-links'),
    'check-links-2': tool('check-links'),
    'style-1': agent('stylist'),
    'style-2': agent('stylist'),
    publish: agent('publisher'),
};

/** A run tree's run as a timeline's: the same nodes, each with who ran it when the release runs say. */
function withActors(node: RunNode): RunTimelineStep {
    const by = RELEASE_ACTORS[node.id];

    return {
        ...node,
        ...(by ? { by } : {}),
        ...(node.children ? { children: node.children.map(withActors) } : {}),
    };
}

/**
 * The release run in flight, 13 minutes in (see `releaseRun`): its links
 * check failed and looped back, and the sign-off now waits for a person,
 * asking its question as a run tree's gate does, by its reason.
 */
export function releaseTimeline(now: number): RunTimelineStep {
    return withActors(releaseRun(now));
}

/** The release run signed off by a person, with a word on why, and published. */
export function finishedTimeline(now: number): RunTimelineStep {
    const run = withActors(finishedRun(now));
    const signOff = releaseRun(now - 300 * SECOND).children!.find((child) => child.id === 'sign-off')!;

    return {
        ...run,
        children: run.children!.map((child) =>
            child.id === 'sign-off'
                ? {
                      ...child,
                      by: { name: 'Release lead', kind: 'person' },
                      activity: null,
                      gate: {
                          question: signOff.reason,
                          answer: 'approve',
                          by: 'Release lead',
                          at: child.end,
                          reason: 'Reads well. The dead links are gone.',
                      },
                  }
                : child,
        ),
    };
}

/** The release run cancelled by a person while it wrote its draft (see `cancelledRun`). */
export function cancelledTimeline(now: number): RunTimelineStep {
    return withActors(cancelledRun(now));
}

/**
 * A deploy 9 minutes in: built, then tested three times, the first two
 * failing; now a child run backfills the schema, one backfill done and one
 * under way, before an approval and the deploy itself.
 */
export function deployTimeline(now: number): RunTimelineStep {
    const start = now - 540 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'deploy-run',
        name: 'Deploy 4.2 to staging',
        caption: 'run',
        status: 'running',
        start: at(0),
        children: [
            {
                id: 'build',
                name: 'Build',
                caption: 'command',
                status: 'done',
                by: tool('npm run build'),
                start: at(0),
                end: at(95),
                activity: 'Built 214 files',
            },
            {
                id: 'test',
                name: 'Test',
                caption: 'command',
                status: 'done',
                by: tool('npm test'),
                attempt: 3,
                maxAttempts: 3,
                start: at(250),
                end: at(330),
                activity: '412 tests passed',
                earlierAttempts: [
                    {
                        id: 'test#1',
                        name: 'Test',
                        caption: 'command',
                        status: 'failed',
                        by: tool('npm test'),
                        attempt: 1,
                        start: at(95),
                        end: at(170),
                        reason: '2 tests failed: export.spec.ts, import.spec.ts.',
                    },
                    {
                        id: 'test#2',
                        name: 'Test',
                        caption: 'command',
                        status: 'failed',
                        by: tool('npm test'),
                        attempt: 2,
                        start: at(172),
                        end: at(248),
                        reason: 'import.spec.ts timed out after 60s.',
                    },
                ],
            },
            {
                id: 'backfill',
                name: 'Run 82: backfill the schema',
                caption: 'child run',
                status: 'running',
                by: { name: 'Run 82', kind: 'external' },
                start: at(332),
                activity: 'Backfilling invoices',
                children: [
                    {
                        id: 'backfill-orders',
                        name: 'Backfill orders',
                        caption: 'command',
                        status: 'done',
                        by: tool('backfill orders'),
                        start: at(333),
                        end: at(410),
                        activity: '18,204 rows',
                    },
                    {
                        id: 'backfill-invoices',
                        name: 'Backfill invoices',
                        caption: 'command',
                        status: 'running',
                        by: tool('backfill invoices'),
                        start: at(411),
                        activity: '7,900 of 12,000 rows',
                    },
                    {
                        id: 'count-rows',
                        name: 'Count rows',
                        caption: 'command',
                        status: 'not-started',
                    },
                ],
            },
            {
                id: 'approve-deploy',
                name: 'Approve the deploy',
                caption: 'gate',
                status: 'not-started',
                gate: { question: 'Deploy 4.2 to staging now?' },
            },
            {
                id: 'deploy',
                name: 'Deploy',
                caption: 'stage',
                status: 'not-started',
            },
        ],
    };
}

/** A run with a step in each status, most of it under way. */
export function everyStatusTimeline(now: number): RunTimelineStep {
    const start = now - 600 * SECOND;
    const at = (seconds: number) => after(start, seconds);
    const steps: [RunStatus, Partial<RunTimelineStep>][] = [
        ['done', { name: 'Collect', start: at(0), end: at(60), activity: 'Listed 23 merged changes', by: agent('collector') }],
        [
            'failed',
            {
                name: 'Draft',
                start: at(60),
                end: at(200),
                reason: 'The model gave up: the changes list was empty.',
                by: agent('writer'),
            },
        ],
        ['stopped', { name: 'Edit', start: at(200), end: at(210), reason: 'Cancelled when Draft failed.', by: agent('editor') }],
        ['running', { name: 'Verify', start: at(210), activity: 'Checking 41 links', by: tool('check-links') }],
        ['waiting', { name: 'Wait for run 80', start: at(300), activity: 'Waiting for run 80 to finish', by: { name: 'Run 80', kind: 'external' } }],
        ['needs-person', { name: 'Sign-off', start: at(400), reason: 'Publish the release notes for 4.3?' }],
        ['not-started', { name: 'Publish' }],
    ];

    return {
        id: 'every-status',
        name: 'Release notes for 4.3',
        caption: 'run',
        status: 'running',
        start: at(0),
        children: steps.map(([status, extra]) => ({
            id: status,
            name: status,
            caption: 'stage',
            status,
            ...extra,
        })),
    };
}

/**
 * A long run, `count` steps of four seconds each, the last still running:
 * every tenth step holds three sub-steps, and every 25th was tried again
 * after a failure.
 */
export function longTimeline(now: number, count: number): RunTimelineStep {
    const start = now - count * 4 * SECOND;
    const at = (seconds: number) => after(start, seconds);
    const children = Array.from({ length: count }, (_, index): RunTimelineStep => {
        const number = index + 1;
        const live = number === count;
        const from = index * 4;
        const step: RunTimelineStep = {
            id: `step-${number}`,
            name: `Step ${number}`,
            caption: number % 10 === 0 ? 'group' : 'stage',
            status: live ? 'running' : 'done',
            by: number % 2 === 0 ? tool(`task-${number}`) : agent(`worker-${number % 7}`),
            start: at(from),
            ...(live ? {} : { end: at(from + 4) }),
            activity: live ? 'Working' : `Finished part ${number}`,
        };

        if (number % 10 === 0) {
            step.children = [1, 2, 3].map((part) => ({
                id: `step-${number}-${part}`,
                name: `Part ${part}`,
                caption: 'command',
                status: 'done',
                start: at(from + part - 1),
                end: at(from + part),
            }));
        }

        if (number % 25 === 0) {
            step.attempt = 2;
            step.maxAttempts = 3;
            step.earlierAttempts = [
                {
                    id: `step-${number}#1`,
                    name: `Step ${number}`,
                    status: 'failed',
                    attempt: 1,
                    start: at(from),
                    end: at(from + 1),
                    reason: 'Timed out.',
                },
            ];
        }

        return step;
    });

    return {
        id: 'long-run',
        name: `A run of ${count} steps`,
        caption: 'run',
        status: 'running',
        start: at(0),
        children,
    };
}
