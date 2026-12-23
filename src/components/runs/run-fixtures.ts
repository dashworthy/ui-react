import type { RunNode } from '../../lib/runs/types';

/*
 | Runs for the run views' stories and tests, built back from `now` so their
 | times read as a run under way. The names are generic: a release-notes run
 | with a group stage, a parallel stage whose links check fails and loops
 | back, and a sign-off gate waiting on a person.
 */

const SECOND = 1_000;

/** A moment `seconds` after `start`, as an ISO string, the form an app's JSON sends. */
const after = (start: number, seconds: number) => new Date(start + seconds * SECOND).toISOString();

/**
 * A run in flight, 13 minutes in: collected, drafted (a group of two
 * stages), edited, then verified in three parallel branches, where the
 * links branch's command failed and the style branch was cancelled; the
 * failure looped back to a second edit and a second verify, which passed,
 * and the sign-off gate now waits for a person.
 */
export function releaseRun(now: number): RunNode {
    const start = now - 780 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'run',
        name: 'Release notes for 4.2',
        caption: 'run',
        status: 'needs-person',
        start: at(0),
        activity: 'Waiting at sign-off',
        children: [
            {
                id: 'collect',
                name: 'Collect',
                caption: 'stage',
                status: 'done',
                start: at(0),
                end: at(72),
                activity: 'Listed 23 merged changes',
            },
            {
                id: 'draft',
                name: 'Draft',
                caption: 'group',
                status: 'done',
                start: at(72),
                end: at(410),
                handoff: { from: 'collect', text: '23 changes, grouped by area', at: at(72) },
                children: [
                    {
                        id: 'outline',
                        name: 'Outline',
                        caption: 'stage',
                        status: 'done',
                        start: at(72),
                        end: at(130),
                        activity: 'Planned 6 sections',
                    },
                    {
                        id: 'write',
                        name: 'Write',
                        caption: 'stage',
                        status: 'done',
                        start: at(130),
                        end: at(410),
                        activity: 'Wrote 6 sections',
                        handoff: { from: 'outline', text: 'An outline of 6 sections', at: at(130) },
                    },
                ],
            },
            {
                id: 'edit-1',
                name: 'Edit',
                caption: 'stage',
                status: 'done',
                start: at(410),
                end: at(520),
                activity: 'Tightened the wording',
                handoff: { from: 'draft', text: 'A first draft, ready to edit', at: at(410) },
            },
            {
                id: 'verify-1',
                name: 'Verify',
                caption: 'parallel',
                status: 'failed',
                parallel: true,
                start: at(520),
                end: at(604),
                reason: 'The links branch failed, so the stage failed.',
                handoff: { from: 'edit-1', text: 'Edited notes to check', at: at(520) },
                children: [
                    {
                        id: 'spelling-1',
                        name: 'Spelling',
                        caption: 'branch',
                        status: 'done',
                        start: at(520),
                        end: at(548),
                    },
                    {
                        id: 'links-1',
                        name: 'Links',
                        caption: 'branch',
                        status: 'failed',
                        start: at(520),
                        end: at(604),
                        reason: '3 links answered 404.',
                        children: [
                            {
                                id: 'check-links-1',
                                name: 'check-links',
                                caption: 'command',
                                status: 'failed',
                                start: at(521),
                                end: at(603),
                                activity: 'Exit code 1',
                                reason:
                                    'Exit code 1. These links answered 404: /docs/api/export, /docs/api/import, /blog/4-1.',
                            },
                        ],
                    },
                    {
                        id: 'style-1',
                        name: 'Style',
                        caption: 'branch',
                        status: 'stopped',
                        start: at(520),
                        end: at(604),
                        reason: 'Cancelled when the links branch failed.',
                    },
                ],
            },
            {
                id: 'edit-2',
                name: 'Edit',
                caption: 'stage',
                status: 'done',
                visit: 2,
                start: at(610),
                end: at(700),
                activity: 'Replaced 3 dead links',
                handoff: { from: 'verify-1', text: 'Fix the 3 dead links', at: at(610) },
            },
            {
                id: 'verify-2',
                name: 'Verify',
                caption: 'parallel',
                status: 'done',
                parallel: true,
                visit: 2,
                start: at(700),
                end: at(760),
                handoff: { from: 'edit-2', text: 'Links fixed; check again', at: at(700) },
                children: [
                    {
                        id: 'spelling-2',
                        name: 'Spelling',
                        caption: 'branch',
                        status: 'done',
                        start: at(700),
                        end: at(722),
                    },
                    {
                        id: 'links-2',
                        name: 'Links',
                        caption: 'branch',
                        status: 'done',
                        start: at(700),
                        end: at(758),
                        children: [
                            {
                                id: 'check-links-2',
                                name: 'check-links',
                                caption: 'command',
                                status: 'done',
                                start: at(701),
                                end: at(757),
                                activity: 'Exit code 0',
                            },
                        ],
                    },
                    {
                        id: 'style-2',
                        name: 'Style',
                        caption: 'branch',
                        status: 'done',
                        start: at(700),
                        end: at(731),
                    },
                ],
            },
            {
                id: 'sign-off',
                name: 'Sign-off',
                caption: 'gate',
                status: 'needs-person',
                start: at(760),
                activity: 'Waiting for an approval',
                reason: 'Publish the release notes for 4.2 to the changelog?',
                handoff: { from: 'verify-2', text: 'All three checks passed', at: at(760) },
            },
        ],
    };
}

/** The same run, finished: signed off and published. */
export function finishedRun(now: number): RunNode {
    const run = releaseRun(now - 300 * SECOND);
    const signedOff = new Date(now - 240 * SECOND).toISOString();
    const children = run.children!.map((child) =>
        child.id === 'sign-off'
            ? { ...child, status: 'done' as const, end: signedOff, activity: 'Approved', reason: null }
            : child,
    );

    return {
        ...run,
        status: 'done',
        activity: 'Published',
        end: new Date(now - 230 * SECOND).toISOString(),
        children: [
            ...children,
            {
                id: 'publish',
                name: 'Publish',
                caption: 'stage',
                status: 'done',
                start: signedOff,
                end: new Date(now - 230 * SECOND).toISOString(),
                activity: 'Posted to the changelog',
                handoff: { from: 'sign-off', text: 'Approved for 4.2', at: signedOff },
            },
        ],
    };
}

/** A run cancelled by a person while it wrote its draft: what was under way is stopped. */
export function cancelledRun(now: number): RunNode {
    const start = now - 400 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'run',
        name: 'Release notes for 4.3',
        caption: 'run',
        status: 'stopped',
        start: at(0),
        end: at(240),
        reason: 'Cancelled by a person.',
        activity: 'Cancelled',
        children: [
            {
                id: 'collect',
                name: 'Collect',
                caption: 'stage',
                status: 'done',
                start: at(0),
                end: at(64),
                activity: 'Listed 9 merged changes',
            },
            {
                id: 'draft',
                name: 'Draft',
                caption: 'group',
                status: 'stopped',
                start: at(64),
                end: at(240),
                handoff: { from: 'collect', text: '9 changes, grouped by area', at: at(64) },
                children: [
                    {
                        id: 'outline',
                        name: 'Outline',
                        caption: 'stage',
                        status: 'done',
                        start: at(64),
                        end: at(110),
                    },
                    {
                        id: 'write',
                        name: 'Write',
                        caption: 'stage',
                        status: 'stopped',
                        start: at(110),
                        end: at(240),
                        activity: 'Stopped mid-section',
                    },
                ],
            },
        ],
    };
}

/** A run opened but not started: the root alone. */
export function notStartedRun(): RunNode {
    return {
        id: 'run',
        name: 'Release notes for 4.4',
        caption: 'run',
        status: 'not-started',
    };
}

/**
 * A run whose parts carry cost, tokens, context and tools, as a run of
 * model-backed workers can (a host whose events carry none of these passes
 * none).
 */
export function researchRun(now: number): RunNode {
    const start = now - 200 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'brief',
        name: 'Market brief',
        caption: 'lead',
        status: 'running',
        start: at(0),
        cost: 0.12,
        tokens: 18_400,
        context: { used: 41_000, limit: 200_000 },
        tools: ['plan'],
        activity: 'Waiting on two workers',
        children: [
            {
                id: 'search',
                name: 'Search',
                caption: 'worker',
                status: 'done',
                start: at(4),
                end: at(96),
                cost: 0.31,
                tokens: 52_000,
                context: { used: 166_000, limit: 200_000 },
                tools: ['web search', 'fetch', 'read', 'notes'],
                activity: 'Found 14 sources',
                handoff: { from: 'brief', text: 'Find recent pricing pages', at: at(4) },
            },
            {
                id: 'compare',
                name: 'Compare',
                caption: 'worker',
                status: 'running',
                start: at(96),
                cost: 0.2,
                tokens: 30_500,
                context: { used: 193_000, limit: 200_000 },
                tools: ['table', 'notes'],
                activity: 'Lining up 6 plans by price',
                handoff: { from: 'search', text: '14 sources, 6 with prices', at: at(96) },
            },
            {
                id: 'review',
                name: 'Review',
                caption: 'worker',
                status: 'needs-person',
                start: at(120),
                cost: 0.04,
                tokens: 6_000,
                activity: 'Asking which regions count',
                reason: 'Should the brief cover Europe as well as North America?',
            },
            {
                id: 'chart',
                name: 'Chart',
                caption: 'worker',
                status: 'failed',
                start: at(100),
                end: at(140),
                cost: 0.02,
                tokens: 2_100,
                activity: 'Gave up after 3 tries',
                reason: 'The plotting tool timed out three times.',
            },
        ],
    };
}
