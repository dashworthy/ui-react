import type { RunNode, RunStatus } from '../../lib/runs/types';

/*
 | Sample runs for the branch graph's stories and tests: invented stages
 | and branches, with times counted back from `now`, so a live run grows on
 | from the moment it is drawn.
 */

const SECOND = 1_000;

const moment = (now: number, seconds: number) => new Date(now + seconds * SECOND).toISOString();

type Spec = Omit<RunNode, 'start' | 'end' | 'children'> & { from?: number; to?: number; children?: Spec[] };

/** A node from its spec, its `from` and `to` in seconds from `now` (negative for the past). */
function build(now: number, spec: Spec): RunNode {
    const { from, to, children, ...rest } = spec;

    return {
        ...rest,
        ...(from === undefined ? {} : { start: moment(now, from) }),
        ...(to === undefined ? {} : { end: moment(now, to) }),
        ...(children === undefined ? {} : { children: children.map((child) => build(now, child)) }),
    };
}

const step = (id: string, name: string, status: RunStatus, from?: number, to?: number, extra: Partial<Spec> = {}): Spec => ({
    id,
    name,
    status,
    from,
    to,
    ...extra,
});

/**
 * A release seven minutes in: a plan and a draft, then a check that forks
 * three ways (spelling, links, and a style group of two steps) and joins
 * back with the links failed, a fix, and a second fork still going, one of
 * its branches waiting on a person.
 */
export function releaseRun(now: number): RunNode {
    return build(now, {
        id: 'run-81',
        name: 'Release notes for 4.2',
        status: 'running',
        from: -420,
        children: [
            step('plan', 'Plan', 'done', -420, -360, { caption: 'stage' }),
            step('draft', 'Draft', 'done', -360, -240, { caption: 'stage', activity: 'Wrote 14 sections' }),
            {
                id: 'verify',
                name: 'Verify',
                caption: 'parallel',
                status: 'failed',
                parallel: true,
                from: -240,
                to: -160,
                children: [
                    step('spelling', 'Spelling', 'done', -240, -200),
                    step('links', 'Links', 'failed', -240, -160, { reason: '3 links answered 404.' }),
                    {
                        id: 'style',
                        name: 'Style',
                        caption: 'group',
                        status: 'done',
                        from: -238,
                        to: -175,
                        children: [step('tone', 'Tone', 'done', -238, -205), step('length', 'Length', 'done', -205, -175)],
                    },
                ],
            },
            step('fix', 'Fix links', 'done', -160, -100, { caption: 'stage', visit: 2 }),
            {
                id: 'checks',
                name: 'Checks',
                caption: 'parallel',
                status: 'running',
                parallel: true,
                from: -100,
                children: [
                    step('unit', 'Unit tests', 'running', -100, undefined, { activity: 'Running 412 tests' }),
                    step('build', 'Docs build', 'done', -100, -40),
                    step('preview', 'Preview', 'needs-person', -95, undefined, { reason: 'Is the preview right?' }),
                ],
            },
            step('sign-off', 'Sign-off', 'not-started', undefined, undefined, { caption: 'gate' }),
        ],
    });
}

/** The same release, ended: the second fork joined and the sign-off done. */
export function finishedRun(now: number): RunNode {
    return build(now, {
        id: 'run-80',
        name: 'Release notes for 4.1',
        status: 'done',
        from: -600,
        to: -60,
        children: [
            step('plan', 'Plan', 'done', -600, -540),
            {
                id: 'verify',
                name: 'Verify',
                status: 'done',
                parallel: true,
                from: -540,
                to: -380,
                children: [step('spelling', 'Spelling', 'done', -540, -480), step('links', 'Links', 'done', -540, -380), step('style', 'Style', 'done', -530, -420)],
            },
            step('fix', 'Edit', 'done', -380, -300),
            {
                id: 'checks',
                name: 'Checks',
                status: 'done',
                parallel: true,
                from: -300,
                to: -120,
                children: [step('unit', 'Unit tests', 'done', -300, -150), step('build', 'Docs build', 'done', -300, -120)],
            },
            step('sign-off', 'Sign-off', 'done', -120, -60, { caption: 'gate' }),
        ],
    });
}

/** A fan-out over `count` items, run five at a time, so lanes are taken back as items finish. */
export function fanOutRun(now: number, count: number): RunNode {
    const items: Spec[] = Array.from({ length: count }, (_, i) => {
        const from = -count * 12 + Math.floor(i / 5) * 60;
        const length = 30 + ((i * 7) % 25);

        return step(`item-${i + 1}`, `Item ${i + 1}`, i % 11 === 6 ? 'failed' : 'done', from, from + length);
    });

    return build(now, {
        id: 'run-90',
        name: 'Translate the help pages',
        status: 'done',
        from: -count * 12 - 30,
        to: 0,
        children: [
            step('split', 'Split', 'done', -count * 12 - 30, -count * 12),
            { id: 'fan-out', name: 'Each page', caption: 'fan-out', status: 'done', parallel: true, from: -count * 12, to: 0, children: items },
        ],
    });
}

/** A fork inside a branch: the code branch splits again into its two checks. */
export function nestedRun(now: number): RunNode {
    return build(now, {
        id: 'run-70',
        name: 'Ship the importer',
        status: 'done',
        from: -300,
        to: 0,
        children: [
            {
                id: 'work',
                name: 'Work',
                status: 'done',
                parallel: true,
                from: -300,
                to: -40,
                children: [
                    {
                        id: 'code',
                        name: 'Code',
                        status: 'done',
                        from: -300,
                        to: -60,
                        children: [
                            step('write', 'Write', 'done', -300, -200),
                            {
                                id: 'verify-code',
                                name: 'Verify',
                                status: 'done',
                                parallel: true,
                                from: -200,
                                to: -60,
                                children: [step('types', 'Types', 'done', -200, -150), step('tests', 'Tests', 'done', -200, -60)],
                            },
                        ],
                    },
                    step('docs', 'Docs', 'done', -300, -40),
                ],
            },
            step('merge', 'Merge', 'done', -40, 0),
        ],
    });
}

/** Names far longer than their blocks, cut and given whole in a tooltip. */
export function longNameRun(now: number): RunNode {
    return build(now, {
        id: 'run-60',
        name: 'Rebuild every search index for the archived help centre articles in all eleven languages',
        status: 'done',
        from: -200,
        to: 0,
        children: [
            {
                id: 'rebuild',
                name: 'Rebuild the search index for each language in turn, then check it',
                status: 'done',
                parallel: true,
                from: -200,
                to: 0,
                children: [
                    step('index-a', 'Index the articles written before the move to the new help centre', 'done', -200, -20),
                    step('index-b', 'Index the articles moved from the old forum with their replies', 'done', -190, 0),
                ],
            },
        ],
    });
}
