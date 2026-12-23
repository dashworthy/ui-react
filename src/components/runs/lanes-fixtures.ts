import type { RunLane, RunPart } from '../../lib/runs/types';

/*
 | Lanes for ./lanes' stories and tests, built back from `now` so their times
 | read as work under way. The names are generic: a crew of workers sharing
 | a release, and several runs of a project side by side.
 */

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

/** A moment `seconds` after `start`, as an ISO string, the form an app's JSON sends. */
const after = (start: number, seconds: number) => new Date(start + seconds * SECOND).toISOString();

/**
 * A crew of four workers, 12 minutes into a release: the planner hands the
 * outline to the writer, who hands the draft to the checker; the checker's
 * links command failed, the writer fixed the draft, and the reviewer now
 * waits on a person to publish it.
 */
export function crewLanes(now: number): RunLane[] {
    const start = now - 720 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return [
        {
            id: 'planner',
            name: 'Planner',
            caption: 'opus',
            blocks: [
                {
                    id: 'plan',
                    name: 'Plan the notes',
                    status: 'done',
                    start: at(0),
                    end: at(90),
                    activity: 'Listed 23 merged changes',
                },
            ],
        },
        {
            id: 'writer',
            name: 'Writer',
            caption: 'sonnet',
            blocks: [
                {
                    id: 'draft',
                    name: 'Draft',
                    status: 'done',
                    start: at(90),
                    end: at(400),
                    activity: 'Wrote 6 sections',
                    handoff: { from: 'plan', text: 'An outline of 6 sections', at: at(90) },
                },
                {
                    id: 'fix',
                    name: 'Fix the links',
                    status: 'done',
                    start: at(520),
                    end: at(610),
                    visit: 2,
                    handoff: { from: 'check-links', text: '3 links answered 404', at: at(520) },
                },
            ],
        },
        {
            id: 'checker',
            name: 'Checker',
            caption: 'haiku',
            blocks: [
                {
                    id: 'check-links',
                    name: 'check-links',
                    caption: 'command',
                    status: 'failed',
                    start: at(400),
                    end: at(520),
                    reason: '3 links answered 404: /docs/api/export, /docs/cli/run, /blog/4-1.',
                    handoff: { from: 'draft', text: 'A first draft', at: at(400) },
                },
                {
                    id: 'recheck',
                    name: 'check-links',
                    caption: 'command',
                    status: 'done',
                    start: at(610),
                    end: at(650),
                    visit: 2,
                    handoff: { from: 'fix', text: 'The draft with fixed links', at: at(610) },
                },
            ],
        },
        {
            id: 'reviewer',
            name: 'Reviewer',
            caption: 'gate',
            blocks: [
                {
                    id: 'sign-off',
                    name: 'Sign-off',
                    status: 'needs-person',
                    start: at(650),
                    reason: 'Publish the release notes for 4.2?',
                    handoff: { from: 'recheck', text: 'Notes that pass every check', at: at(650) },
                },
            ],
        },
    ];
}

/** The crew's release published: the sign-off approved and every block ended. Nothing ticks. */
export function finishedCrewLanes(now: number): RunLane[] {
    const lanes = crewLanes(now - 120 * SECOND);
    const end = after(now, -60);

    return lanes.map((lane) =>
        lane.id === 'reviewer'
            ? { ...lane, blocks: lane.blocks.map((block) => ({ ...block, status: 'done' as const, end })) }
            : lane,
    );
}

/** A run's stage visits as blocks, back to back, each handing on to the next. */
function stages(
    runId: string,
    start: number,
    visits: readonly (Pick<RunPart, 'name' | 'status' | 'reason' | 'activity'> & { seconds: number | null })[],
): RunPart[] {
    let offset = 0;

    return visits.map((visit, index) => {
        const id = `${runId}/${index + 1}`;
        const begins = offset;

        offset += visit.seconds ?? 0;

        return {
            id,
            name: visit.name,
            status: visit.status,
            caption: 'stage',
            start: after(start, begins),
            end: visit.seconds === null ? null : after(start, offset),
            reason: visit.reason ?? null,
            activity: visit.activity ?? null,
            handoff: index === 0 ? null : { from: `${runId}/${index}`, text: `Handed on from ${visits[index - 1].name}` },
        };
    });
}

/**
 * Four runs of a project over the last half hour, a lane each, as a host
 * shows its runs in flight: one waits at a gate, one waits on another run,
 * one is running its tests, and one failed and ended. The oldest run began
 * 40 minutes ago, so its first stage ended before the half hour and its
 * second crosses into it.
 */
export function projectLanes(now: number): RunLane[] {
    const ago = (minutes: number) => now - minutes * MINUTE;

    return [
        {
            id: 'run-81',
            name: 'Release notes for 4.2',
            caption: '#81',
            blocks: stages('run-81', ago(40), [
                { name: 'Collect', status: 'done', seconds: 6 * 60 },
                { name: 'Draft', status: 'done', seconds: 16 * 60 },
                { name: 'Verify', status: 'done', seconds: 9 * 60 },
                {
                    name: 'Sign-off',
                    status: 'needs-person',
                    seconds: null,
                    reason: 'Publish the release notes for 4.2?',
                },
            ]),
        },
        {
            id: 'run-82',
            name: 'Changelog',
            caption: '#82',
            blocks: stages('run-82', ago(22), [
                { name: 'Collect', status: 'done', seconds: 4 * 60 },
                {
                    name: 'Wait for #81',
                    status: 'waiting',
                    seconds: null,
                    activity: 'Waiting on Release notes for 4.2',
                },
            ]),
        },
        {
            id: 'run-83',
            name: 'Nightly build',
            caption: '#83',
            blocks: stages('run-83', ago(14), [
                { name: 'Build', status: 'done', seconds: 5 * 60 },
                { name: 'Test', status: 'running', seconds: null, activity: 'vitest: 412 of 990 passed' },
            ]),
        },
        {
            id: 'run-84',
            name: 'Docs site',
            caption: '#84',
            blocks: stages('run-84', ago(26), [
                { name: 'Build', status: 'done', seconds: 3 * 60 },
                {
                    name: 'Deploy',
                    status: 'failed',
                    seconds: 2 * 60,
                    reason: 'The host refused the upload: quota exceeded.',
                },
            ]),
        },
    ];
}

/** `count` lanes of runs, each a stage done and one running, staggered a minute apart. */
export function manyLanes(now: number, count: number): RunLane[] {
    return Array.from({ length: count }, (_, index) => ({
        id: `run-${index + 1}`,
        name: `Run ${index + 1}`,
        caption: index % 3 === 0 ? 'nightly' : null,
        blocks: stages(`run-${index + 1}`, now - (count - index + 2) * MINUTE, [
            { name: 'Build', status: 'done', seconds: 60 },
            { name: 'Test', status: index % 5 === 4 ? 'failed' : 'running', seconds: index % 5 === 4 ? 30 : null },
        ]),
    }));
}

/** Lanes and blocks whose names run long, to show how they are cut and titled. */
export function longNameLanes(now: number): RunLane[] {
    return [
        {
            id: 'long',
            name: 'A worker with a very long name that does not fit its column',
            caption: 'a caption that is long as well',
            blocks: stages('long', now - 10 * MINUTE, [
                { name: 'A stage whose name is much longer than its block is wide', status: 'done', seconds: 60 },
                { name: 'Another long-named stage, still running into now', status: 'running', seconds: null },
            ]),
        },
    ];
}
