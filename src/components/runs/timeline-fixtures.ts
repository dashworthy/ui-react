import type { RunPart, TimelineRow } from '../../lib/runs/types';

/*
 | Gantt rows for the timeline's stories and tests, built back from `now`.
 | A row is a stage of the run's flow, in order; its bars are the stage's
 | visits, and a gate's wait or a command's run on it; a group's stages and
 | a parallel stage's branches are rows under it.
 */

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** A moment `ms` after `start`, as an ISO string, the form an app's JSON sends. */
const after = (start: number, ms: number) => new Date(start + ms).toISOString();

/** A bar `from` and `to` seconds into a run that started at `start`; leave `to` out for a live one. */
function bar(
    start: number,
    id: string,
    name: string,
    status: RunPart['status'],
    from: number,
    to: number | null,
    extra: Partial<RunPart> = {},
): RunPart {
    return {
        id,
        name,
        status,
        start: after(start, from * SECOND),
        ...(to === null ? {} : { end: after(start, to * SECOND) }),
        ...extra,
    };
}

/**
 * The release-notes run of `releaseRun`, 13 minutes in: collected, drafted
 * in a group of two stages, edited, verified in three parallel branches (the
 * links branch's command failed, so the style branch was cancelled), edited
 * and verified again, and now waiting at the sign-off gate for a person.
 */
export function releaseTimeline(now: number): TimelineRow[] {
    const start = now - 780 * SECOND;
    const at = (id: string, name: string, status: RunPart['status'], from: number, to: number | null, extra: Partial<RunPart> = {}) =>
        bar(start, id, name, status, from, to, extra);

    return [
        { id: 'collect', name: 'Collect', bars: [at('collect/1', 'Collect', 'done', 0, 72, { caption: 'stage' })] },
        {
            id: 'draft',
            name: 'Draft',
            bars: [at('draft/1', 'Draft', 'done', 72, 410, { caption: 'group' })],
            children: [
                { id: 'outline', name: 'Outline', bars: [at('outline/1', 'Outline', 'done', 72, 130, { caption: 'stage' })] },
                { id: 'write', name: 'Write', bars: [at('write/1', 'Write', 'done', 130, 410, { caption: 'stage' })] },
            ],
        },
        {
            id: 'edit',
            name: 'Edit',
            bars: [
                at('edit/1', 'Edit', 'done', 410, 520, { caption: 'stage', visit: 1 }),
                at('edit/2', 'Edit', 'done', 610, 700, { caption: 'stage', visit: 2 }),
            ],
        },
        {
            id: 'verify',
            name: 'Verify',
            bars: [
                at('verify/1', 'Verify', 'failed', 520, 604, {
                    caption: 'parallel',
                    visit: 1,
                    reason: 'The links branch failed, so the stage failed.',
                }),
                at('verify/2', 'Verify', 'done', 700, 760, { caption: 'parallel', visit: 2 }),
            ],
            children: [
                {
                    id: 'spelling',
                    name: 'Spelling',
                    bars: [
                        at('spelling/1', 'Spelling', 'done', 520, 548, { caption: 'branch', visit: 1 }),
                        at('spelling/2', 'Spelling', 'done', 700, 722, { caption: 'branch', visit: 2 }),
                    ],
                },
                {
                    id: 'links',
                    name: 'Links',
                    bars: [
                        at('links/1', 'Links', 'failed', 520, 604, { caption: 'branch', visit: 1, reason: '3 links answered 404.' }),
                        at('check-links/1', 'check-links', 'failed', 521, 603, {
                            caption: 'command',
                            reason: 'Exit code 1. These links answered 404: /docs/api/export, /docs/api/import, /blog/4-1.',
                        }),
                        at('links/2', 'Links', 'done', 700, 758, { caption: 'branch', visit: 2 }),
                        at('check-links/2', 'check-links', 'done', 701, 757, { caption: 'command' }),
                    ],
                },
                {
                    id: 'style',
                    name: 'Style',
                    bars: [
                        at('style/1', 'Style', 'stopped', 520, 604, {
                            caption: 'branch',
                            visit: 1,
                            reason: 'Cancelled when the links branch failed.',
                        }),
                        at('style/2', 'Style', 'done', 700, 731, { caption: 'branch', visit: 2 }),
                    ],
                },
            ],
        },
        {
            id: 'sign-off',
            name: 'Sign-off',
            bars: [
                at('sign-off/1', 'Sign-off', 'needs-person', 760, null, { caption: 'stage' }),
                at('sign-off/1/gate', 'Waiting for an approval', 'needs-person', 762, null, {
                    caption: 'gate',
                    reason: 'Publish the release notes for 4.2 to the changelog?',
                }),
            ],
        },
    ];
}

/** The same run signed off and published, five minutes ago. Nothing is live. */
export function finishedTimeline(now: number): TimelineRow[] {
    const start = now - 1_080 * SECOND;
    const rows = releaseTimeline(now - 300 * SECOND);

    return [
        ...rows.filter((row) => row.id !== 'sign-off'),
        {
            id: 'sign-off',
            name: 'Sign-off',
            bars: [
                bar(start, 'sign-off/1', 'Sign-off', 'done', 760, 840, { caption: 'stage' }),
                bar(start, 'sign-off/1/gate', 'Approved', 'done', 762, 840, { caption: 'gate' }),
            ],
        },
        {
            id: 'publish',
            name: 'Publish',
            bars: [bar(start, 'publish/1', 'Publish', 'done', 840, 850, { caption: 'stage' })],
        },
    ];
}

/** A check run of 40 seconds: checkout, install, lint and test side by side, and a build. */
export function checksTimeline(now: number): TimelineRow[] {
    const start = now - 40 * SECOND;

    return [
        { id: 'checkout', name: 'Checkout', bars: [bar(start, 'checkout/1', 'Checkout', 'done', 0, 3)] },
        { id: 'install', name: 'Install', bars: [bar(start, 'install/1', 'Install', 'done', 3, 15)] },
        {
            id: 'checks',
            name: 'Checks',
            bars: [bar(start, 'checks/1', 'Checks', 'done', 15, 38, { caption: 'parallel' })],
            children: [
                { id: 'lint', name: 'Lint', bars: [bar(start, 'lint/1', 'npm run lint', 'done', 15, 21, { caption: 'command' })] },
                { id: 'test', name: 'Test', bars: [bar(start, 'test/1', 'npm test', 'done', 15, 38, { caption: 'command' })] },
            ],
        },
        { id: 'build', name: 'Build', bars: [bar(start, 'build/1', 'Build', 'done', 38, 40)] },
    ];
}

/** A nightly load of five hours: extract, a transform group of two stages, load and a report. */
export function nightlyTimeline(now: number): TimelineRow[] {
    const start = now - 5 * HOUR;
    const minutes = (count: number) => count * 60;

    return [
        { id: 'extract', name: 'Extract', bars: [bar(start, 'extract/1', 'Extract', 'done', 0, minutes(40))] },
        {
            id: 'transform',
            name: 'Transform',
            bars: [bar(start, 'transform/1', 'Transform', 'done', minutes(40), minutes(190), { caption: 'group' })],
            children: [
                { id: 'clean', name: 'Clean', bars: [bar(start, 'clean/1', 'Clean', 'done', minutes(40), minutes(90))] },
                { id: 'join', name: 'Join', bars: [bar(start, 'join/1', 'Join', 'done', minutes(90), minutes(190))] },
            ],
        },
        { id: 'load', name: 'Load', bars: [bar(start, 'load/1', 'Load', 'done', minutes(190), minutes(285))] },
        { id: 'report', name: 'Report', bars: [bar(start, 'report/1', 'Report', 'done', minutes(285), minutes(292))] },
    ];
}

/**
 * A release over three days: built, deployed to staging, a day waiting at
 * the QA gate for a person, deployed to production and watched for two days.
 */
export function releaseDaysTimeline(now: number): TimelineRow[] {
    const start = now - 70 * HOUR;
    const hours = (count: number) => count * 3_600;

    return [
        { id: 'build', name: 'Build', bars: [bar(start, 'build/1', 'Build', 'done', 0, hours(2))] },
        { id: 'staging', name: 'Deploy to staging', bars: [bar(start, 'staging/1', 'Deploy to staging', 'done', hours(2), hours(2.4))] },
        {
            id: 'qa',
            name: 'QA sign-off',
            bars: [
                bar(start, 'qa/1', 'QA sign-off', 'done', hours(2.4), hours(27), { caption: 'stage' }),
                bar(start, 'qa/1/gate', 'Waiting for QA', 'done', hours(2.5), hours(27), { caption: 'gate' }),
            ],
        },
        { id: 'production', name: 'Deploy to production', bars: [bar(start, 'production/1', 'Deploy to production', 'done', hours(27), hours(27.5))] },
        { id: 'watch', name: 'Watch', bars: [bar(start, 'watch/1', 'Watch', 'running', hours(27.5), null)] },
    ];
}

/** A parallel stage fanned out to 40 items, a few at a time, the last still running. */
export function fanOutTimeline(now: number): TimelineRow[] {
    const start = now - 600 * SECOND;
    const items: TimelineRow[] = Array.from({ length: 40 }, (_, index) => {
        const from = Math.floor(index / 4) * 58 + (index % 4) * 3;
        const last = index === 39;

        return {
            id: `item-${index + 1}`,
            name: `Item ${index + 1}`,
            bars: [
                bar(start, `item-${index + 1}/1`, `Translate page ${index + 1}`, last ? 'running' : index === 17 ? 'failed' : 'done', from, last ? null : from + 40 + (index % 5) * 3, {
                    caption: 'item',
                }),
            ],
        };
    });

    return [
        {
            id: 'translate',
            name: 'Translate',
            bars: [bar(start, 'translate/1', 'Translate', 'running', 0, null, { caption: 'parallel' })],
            children: items,
        },
    ];
}

/** Rows and bars whose names are far too long for their space. */
export function longNamesTimeline(now: number): TimelineRow[] {
    const start = now - 300 * SECOND;

    return [
        {
            id: 'gather',
            name: 'Gather every customer comment from the last quarter, across every channel',
            bars: [
                bar(start, 'gather/1', 'Gather every customer comment from the last quarter, across every channel', 'done', 0, 140),
            ],
            children: [
                {
                    id: 'support',
                    name: 'Support tickets tagged with a product area and a severity',
                    bars: [bar(start, 'support/1', 'Support tickets tagged with a product area and a severity', 'done', 0, 6)],
                },
            ],
        },
        {
            id: 'summarise',
            name: 'Summarise the comments into themes, with the quotes that show each theme best',
            bars: [
                bar(start, 'summarise/1', 'Summarise the comments into themes, with the quotes that show each theme best', 'running', 140, null),
            ],
        },
    ];
}

/** A run opened, not started: its first stage has no start yet. */
export function notStartedTimeline(): TimelineRow[] {
    return [
        { id: 'collect', name: 'Collect', bars: [{ id: 'collect/1', name: 'Collect', status: 'not-started' }] },
        { id: 'draft', name: 'Draft', bars: [] },
    ];
}
