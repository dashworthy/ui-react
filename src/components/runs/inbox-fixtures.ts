import type { RunNode, RunStep } from '../../lib/runs/types';

/*
 | Sample runs for the inbox's stories and tests: invented projects and
 | flows, no people. Each takes now, in epoch milliseconds, and runs back
 | from it, so a live run's time grows on from there.
 */

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const iso = (ms: number) => new Date(ms).toISOString();

/** A run's latest events as steps, `ago` in seconds before now, oldest first. */
const steps = (now: number, ...given: [label: string, ago: number, status?: RunStep['status']][]): RunStep[] =>
    given.map(([label, ago, status], index) => ({ id: `step-${index}`, label, at: iso(now - ago * SECOND), status }));

/**
 * Seven runs across three projects: two in flight and one queued, one
 * waiting on a person, and three ended (done, failed and stopped).
 */
export function inboxRuns(now: number): RunNode[] {
    return [
        {
            id: 'run-212',
            name: 'Release notes for 4.2',
            caption: 'acme-api · release-notes',
            status: 'running',
            start: iso(now - 4 * MINUTE - 12 * SECOND),
            activity: 'Drafting the changelog section',
            steps: steps(
                now,
                ['Run started', 252, 'done'],
                ['Collected 14 merged pull requests', 230, 'done'],
                ['Grouped the changes by area', 180, 'done'],
                ['Drafting the changelog section', 60, 'running'],
            ),
        },
        {
            id: 'run-214',
            name: 'Nightly dependency audit',
            caption: 'acme-web · audit',
            status: 'waiting',
            start: iso(now - 9 * MINUTE),
            activity: 'Waiting on run-212',
            reason: 'Waits for run-212 to publish its notes.',
        },
        {
            id: 'run-215',
            name: 'Translate the onboarding guide',
            caption: 'acme-docs · translate',
            status: 'not-started',
            activity: 'Queued behind run-214',
        },
        {
            id: 'run-209',
            name: 'Ship 4.2 to staging',
            caption: 'acme-api · deploy',
            status: 'needs-person',
            start: iso(now - 18 * MINUTE),
            activity: 'Gate: staging sign-off',
            reason: 'Deploy build 4.2.0-rc.3 to staging? The smoke tests passed.',
            steps: steps(
                now,
                ['Run started', 1_080, 'done'],
                ['Built 4.2.0-rc.3', 900, 'done'],
                ['Smoke tests passed: 212 of 212', 420, 'done'],
                ['Waiting for staging sign-off', 300, 'needs-person'],
            ),
        },
        {
            id: 'run-207',
            name: 'Weekly metrics digest',
            caption: 'acme-web · digest',
            status: 'done',
            start: iso(now - 2 * HOUR),
            end: iso(now - 2 * HOUR + 8 * MINUTE + 5 * SECOND),
            activity: 'Sent the digest to the metrics channel',
        },
        {
            id: 'run-205',
            name: 'Migrate the billing tables',
            caption: 'acme-api · migrate',
            status: 'failed',
            start: iso(now - 47 * MINUTE),
            end: iso(now - 41 * MINUTE),
            reason: 'Migration 0042 timed out after 300 s on the orders table.',
            steps: steps(
                now,
                ['Run started', 2_820, 'done'],
                ['Backed up the billing schema', 2_700, 'done'],
                ['Migration 0041 applied', 2_640, 'done'],
                ['Migration 0042 timed out', 2_460, 'failed'],
            ),
        },
        {
            id: 'run-201',
            name: 'Rebuild the search index',
            caption: 'acme-docs · index',
            status: 'stopped',
            start: iso(now - 3 * HOUR),
            end: iso(now - 3 * HOUR + 2 * MINUTE),
            reason: 'Cancelled: a newer run started.',
        },
    ];
}

/** Every run ended, as an inbox looks at the end of a quiet day. */
export function quietRuns(now: number): RunNode[] {
    return inboxRuns(now).filter((run) => run.status === 'done' || run.status === 'failed' || run.status === 'stopped');
}

/** A run with a long name, caption, activity and question, and words with no break in them, for narrow screens. */
export function longTextRuns(now: number): RunNode[] {
    return [
        {
            id: 'run-long',
            name: 'Regenerate every localized screenshot for the onboarding guide in all thirty-two languages',
            caption: 'acme-docs-international · regenerate-localized-screenshots-for-every-language',
            status: 'needs-person',
            start: iso(now - 26 * MINUTE),
            activity: 'Gate: publish thirty-two sets of screenshots to the documentation bucket',
            reason: 'Publish screenshots to s3://acme-docs-international-screenshots/onboarding/2026-12-22/all-languages/? 1,408 files, 2.3 GB.',
            steps: steps(now, ['Rendered https://docs.example.com/onboarding/getting-started/installing-the-command-line-tool', 600, 'done']),
        },
    ];
}

/** `count` runs, a third each in flight, waiting on a person and ended, for a busy inbox. */
export function manyRuns(now: number, count: number): RunNode[] {
    const statuses = ['running', 'needs-person', 'done'] as const;

    return Array.from({ length: count }, (_, index): RunNode => {
        const status = statuses[index % statuses.length];

        return {
            id: `run-${1_000 + index}`,
            name: `Nightly build ${1_000 + index}`,
            caption: `acme-${['api', 'web', 'docs'][index % 3]} · nightly`,
            status,
            start: iso(now - (index + 1) * MINUTE),
            end: status === 'done' ? iso(now - index * MINUTE) : undefined,
            reason: status === 'needs-person' ? 'Promote this build to the beta channel?' : undefined,
        };
    });
}
