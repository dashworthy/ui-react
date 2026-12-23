import { describe, expect, it } from 'vitest';
import {
    attemptText,
    describeChanges,
    gateOf,
    opensByDefault,
    orderSteps,
    passedSteps,
    stepSpan,
    stepStates,
} from './run-timeline';
import type { RunAnswer, RunStatus, RunTimelineStep } from './types';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const step = (id: string, status: RunStatus, extra: Partial<RunTimelineStep> = {}): RunTimelineStep => ({
    id,
    name: id,
    status,
    ...extra,
});

const ids = (steps: readonly RunTimelineStep[]) => steps.map((each) => each.id);

describe('orderSteps', () => {
    it('puts steps in the order they started, whatever order they come in', () => {
        const steps = [
            step('third', 'running', { start: at(30) }),
            step('first', 'done', { start: at(0), end: at(10) }),
            step('second', 'done', { start: at(10), end: at(30) }),
        ];

        expect(ids(orderSteps(steps))).toEqual(['first', 'second', 'third']);
    });

    /* Parallel branches start together: they keep the order the app gave them. */
    it('keeps the order given for steps that started at the same moment', () => {
        const steps = [
            step('spelling', 'done', { start: at(5), end: at(9) }),
            step('links', 'failed', { start: at(5), end: at(20) }),
            step('style', 'stopped', { start: at(5), end: at(20) }),
        ];

        expect(ids(orderSteps(steps))).toEqual(['spelling', 'links', 'style']);
    });

    it('puts the steps not started after those that have, in the order given', () => {
        const steps = [
            step('deploy', 'not-started'),
            step('build', 'done', { start: at(0), end: at(10) }),
            step('announce', 'not-started', { start: at(100) }),
            step('test', 'running', { start: at(10) }),
        ];

        expect(ids(orderSteps(steps))).toEqual(['build', 'test', 'deploy', 'announce']);
    });

    /* A branch between its commands has no start of its own: it started when its first command did. */
    it('orders a step with no start of its own by the first start under it', () => {
        const steps = [
            step('review', 'done', { start: at(20), end: at(30) }),
            step('links', 'done', { children: [step('check-links', 'done', { start: at(10), end: at(15) })] }),
        ];

        expect(ids(orderSteps(steps))).toEqual(['links', 'review']);
    });

    it('does not change the list it is given', () => {
        const steps = [step('b', 'done', { start: at(5) }), step('a', 'done', { start: at(0) })];

        orderSteps(steps);

        expect(ids(steps)).toEqual(['b', 'a']);
    });
});

describe('stepSpan', () => {
    it('measures a step from its start to its end, or to now while it is live', () => {
        expect(stepSpan(step('a', 'done', { start: at(0), end: at(65) }), T0 + 999_000)).toEqual({
            start: T0,
            end: T0 + 65_000,
            live: false,
        });
        expect(stepSpan(step('a', 'running', { start: at(0) }), T0 + 7_000)).toEqual({
            start: T0,
            end: T0 + 7_000,
            live: true,
        });
    });

    it('measures a step with steps under it from the first start to the last end', () => {
        const verify = step('verify', 'done', {
            parallel: true,
            children: [
                step('unit', 'done', { start: at(0), end: at(30) }),
                step('lint', 'done', { start: at(2), end: at(95) }),
            ],
        });

        expect(stepSpan(verify, T0 + 999_000)).toEqual({ start: T0, end: T0 + 95_000, live: false });
    });

    it('has no span for a step not started', () => {
        expect(stepSpan(step('a', 'not-started', { start: at(0) }), T0)).toBeNull();
    });
});

describe('attemptText', () => {
    it('says nothing of a first attempt', () => {
        expect(attemptText(step('test', 'running'))).toBeNull();
        expect(attemptText(step('test', 'running', { attempt: 1, maxAttempts: 3 }))).toBeNull();
    });

    it('counts a later attempt, out of how many it may take when it says', () => {
        expect(attemptText(step('test', 'running', { attempt: 2 }))).toBe('Attempt 2');
        expect(attemptText(step('test', 'running', { attempt: 2, maxAttempts: 3 }))).toBe('Attempt 2 of 3');
    });

    /* Without an attempt of its own, a step is on the one after its earlier attempts. */
    it('counts the attempt from the earlier attempts when the step does not say', () => {
        const earlier = [step('test#1', 'failed'), step('test#2', 'failed')];

        expect(attemptText(step('test', 'running', { earlierAttempts: earlier, maxAttempts: 3 }))).toBe(
            'Attempt 3 of 3',
        );
    });
});

describe('gateOf', () => {
    it('finds no gate on a step that has none and needs nobody', () => {
        expect(gateOf(step('build', 'done'))).toBeNull();
    });

    /* A run tree's gate is a node that needs a person, with its question as the reason. */
    it('takes a step that needs a person as a gate waiting, asking its reason', () => {
        expect(gateOf(step('sign-off', 'needs-person', { reason: 'Publish 4.2?' }))).toEqual({
            question: 'Publish 4.2?',
            answer: null,
            otherAnswer: null,
            by: null,
            at: null,
            reason: null,
            waiting: true,
        });
    });

    it('gives an answered gate’s question, answer, who answered, when and why', () => {
        const gate = gateOf(
            step('sign-off', 'done', {
                gate: { question: 'Publish 4.2?', answer: 'approve', by: 'Release lead', at: at(90), reason: 'Reads well.' },
            }),
        );

        expect(gate).toEqual({
            question: 'Publish 4.2?',
            answer: 'approve',
            otherAnswer: null,
            by: 'Release lead',
            at: T0 + 90_000,
            reason: 'Reads well.',
            waiting: false,
        });
    });

    it('prefers the gate’s own question to the step’s reason', () => {
        expect(gateOf(step('sign-off', 'needs-person', { reason: 'Why', gate: { question: 'What' } }))?.question).toBe(
            'What',
        );
    });

    /* A gate on a run that was cancelled no longer waits, though nobody answered it. */
    it('waits only while its step needs a person and nobody has answered', () => {
        expect(gateOf(step('sign-off', 'stopped', { gate: { question: 'Publish?' } }))?.waiting).toBe(false);
        expect(gateOf(step('sign-off', 'needs-person', { gate: { answer: 'reject' } }))?.waiting).toBe(false);
    });
});

describe('opensByDefault', () => {
    it('opens a branch with something running, waiting or failed in it', () => {
        const branch = (inner: RunStatus) => step('group', 'done', { children: [step('a', 'done'), step('b', inner)] });

        expect(opensByDefault(branch('running'))).toBe(true);
        expect(opensByDefault(branch('needs-person'))).toBe(true);
        expect(opensByDefault(branch('waiting'))).toBe(true);
        expect(opensByDefault(branch('failed'))).toBe(true);
        expect(opensByDefault(branch('done'))).toBe(false);
        expect(opensByDefault(branch('stopped'))).toBe(false);
        expect(opensByDefault(branch('not-started'))).toBe(false);
    });

    it('opens a branch that failed or runs itself', () => {
        expect(opensByDefault(step('verify', 'failed', { children: [step('a', 'done')] }))).toBe(true);
        expect(opensByDefault(step('verify', 'running', { children: [step('a', 'not-started')] }))).toBe(true);
    });

    it('looks deeper than the branch’s own steps', () => {
        const deep = step('verify', 'done', {
            children: [step('links', 'done', { children: [step('check-links', 'failed')] })],
        });

        expect(opensByDefault(deep)).toBe(true);
    });

    it('opens nothing without steps under it', () => {
        expect(opensByDefault(step('test', 'failed'))).toBe(false);
    });
});

describe('passedSteps', () => {
    /*
     | The run has passed a step once a step after it has started; the last
     | step is passed only once the list it is in has ended.
     */
    it('marks each step the run has gone on from', () => {
        const steps = [
            step('build', 'done', { start: at(0), end: at(10) }),
            step('test', 'failed', { start: at(10), end: at(20) }),
            step('fix', 'running', { start: at(20) }),
            step('deploy', 'not-started'),
            step('announce', 'not-started'),
        ];

        expect(passedSteps(steps, false)).toEqual([true, true, false, false, false]);
    });

    it('passes the last step once the run has ended', () => {
        const steps = [step('build', 'done', { start: at(0), end: at(10) }), step('test', 'done', { start: at(10) })];

        expect(passedSteps(steps, true)).toEqual([true, true]);
        expect(passedSteps(steps, false)).toEqual([true, false]);
    });
});

/*
 | An answer comes from a host's data: only approve and reject are
 | answers, an empty one is none, and anything else was answered in words
 | the view does not know, which it shows as they are.
 */
describe('gateOf with answers it does not know', () => {
    it('reads anything but approve or reject as answered, in its own words', () => {
        expect(gateOf(step('sign-off', 'needs-person', { gate: { answer: 'approved' as RunAnswer } }))).toMatchObject({
            answer: null,
            otherAnswer: 'approved',
            waiting: false,
        });
    });

    it('takes an empty answer as none, so the gate still waits', () => {
        expect(gateOf(step('sign-off', 'needs-person', { gate: { question: 'Go?', answer: '' as RunAnswer } }))).toMatchObject({
            answer: null,
            otherAnswer: null,
            waiting: true,
        });
    });

    it.each([['__proto__'], ['constructor'], ['toString']])('reads %s as an answer it does not know', (answer) => {
        expect(gateOf(step('sign-off', 'done', { gate: { answer: answer as RunAnswer } }))).toMatchObject({
            answer: null,
            otherAnswer: answer,
        });
    });
});

describe('describeChanges at length', () => {
    const run = (children: RunTimelineStep[]) => step('Run 81', 'running', { start: at(0), children });

    it('reads out the first three changes, then how many more', () => {
        const fan = (status: RunStatus) => run(Array.from({ length: 200 }, (_, index) => step(`b${index}`, status)));

        expect(describeChanges(stepStates(fan('not-started')), stepStates(fan('running')))).toBe(
            'b0: Running. b1: Running. b2: Running. And 197 more.',
        );
    });

    it('cuts each change to 200 characters, without bidirectional controls', () => {
        const name = `${'x'.repeat(300)}\u202E`;
        const said = describeChanges(stepStates(run([step('long', 'not-started', { name })])), stepStates(run([step('long', 'running', { name })])));

        expect(Array.from(said)).toHaveLength(200);
        expect(said.endsWith('…')).toBe(true);
        expect(said).not.toContain('\u202E');
    });
});

describe('describeChanges', () => {
    const run = (children: RunTimelineStep[], status: RunStatus = 'running') =>
        step('Run 81', status, { start: at(0), children });

    it('says nothing when nothing changed', () => {
        const before = run([step('build', 'running', { start: at(0) })]);

        expect(describeChanges(stepStates(before), stepStates(before))).toBe('');
    });

    it('names each step whose status changed, and its new status', () => {
        const before = run([step('build', 'running'), step('test', 'not-started')]);
        const after = run([step('build', 'done'), step('test', 'running')]);

        expect(describeChanges(stepStates(before), stepStates(after))).toBe('build: Done. test: Running.');
    });

    it('names a step that arrives already under way, but not one only queued', () => {
        const before = run([step('build', 'done')]);
        const after = run([step('build', 'done'), step('test', 'running'), step('deploy', 'not-started')]);

        expect(describeChanges(stepStates(before), stepStates(after))).toBe('test: Running.');
    });

    it('names steps under others, and the run itself', () => {
        const before = run([step('verify', 'running', { children: [step('links', 'running')] })]);
        const after = run([step('verify', 'failed', { children: [step('links', 'failed')] })], 'failed');

        expect(describeChanges(stepStates(before), stepStates(after))).toBe(
            'Run 81: Failed. verify: Failed. links: Failed.',
        );
    });

    it('says who answered a gate, and how', () => {
        const before = run([step('sign-off', 'needs-person', { reason: 'Publish?' })]);
        const after = run([step('sign-off', 'done', { gate: { answer: 'approve', by: 'Release lead' } })]);
        const rejected = run([step('sign-off', 'failed', { gate: { answer: 'reject' } })]);

        expect(describeChanges(stepStates(before), stepStates(after))).toBe('sign-off: Approved by Release lead.');
        expect(describeChanges(stepStates(before), stepStates(rejected))).toBe('sign-off: Rejected.');
    });

    it('says which attempt a step tried again is on', () => {
        const before = run([step('test', 'failed', { attempt: 1, maxAttempts: 3 })]);
        const after = run([
            step('test', 'running', {
                attempt: 2,
                maxAttempts: 3,
                earlierAttempts: [step('test#1', 'failed')],
            }),
        ]);

        expect(describeChanges(stepStates(before), stepStates(after))).toBe('test: Running, attempt 2 of 3.');
    });
});

/*
 | A run of 500 steps, checked here in the model: the view draws one in the
 | browser (the ManySteps story, timed in Chromium), as jsdom takes too long
 | over that many elements on a busy machine.
 */
describe('a run of 500 steps', () => {
    const COUNT = 500;
    /** Step n started 4 s after the one before; the last runs; every tenth holds three parts. */
    const steps = Array.from({ length: COUNT }, (_, index): RunTimelineStep => {
        const number = index + 1;

        return step(`step-${number}`, number === COUNT ? 'running' : 'done', {
            start: at(index * 4),
            ...(number === COUNT ? {} : { end: at(index * 4 + 4) }),
            ...(number % 10 === 0
                ? { children: [1, 2, 3].map((part) => step(`step-${number}-${part}`, 'done', { start: at(index * 4) })) }
                : {}),
        });
    });
    const inOrder = steps.map((each) => each.id);
    const run = (children: RunTimelineStep[]) => step('Run 81', 'running', { start: at(0), children });

    it('orders them by start, whatever order they come in, the steps not started last', () => {
        // 7 has no factor in common with 500, so stepping by it visits each step once, out of order.
        const shuffled = steps.map((_, index) => steps[(index * 7) % COUNT]);
        const queued = [step('report', 'not-started'), step('archive', 'not-started')];

        expect(ids(orderSteps([...queued, ...shuffled]))).toEqual([...inOrder, 'report', 'archive']);
    });

    it('marks every step but the last as passed while the run goes on, and all once it ends', () => {
        expect(passedSteps(steps, false)).toEqual([...Array<boolean>(COUNT - 1).fill(true), false]);
        expect(passedSteps(steps, true)).toEqual(Array<boolean>(COUNT).fill(true));
    });

    it('holds a state for the run, each step and each part', () => {
        expect(stepStates(run(steps)).size).toBe(1 + COUNT + (COUNT / 10) * 3);
    });

    it('says only what changed when a step ends and the next arrives', () => {
        const after = run([
            ...steps.slice(0, -1),
            { ...steps[COUNT - 1], status: 'done', end: at(COUNT * 4) },
            step('step-501', 'running', { start: at(COUNT * 4) }),
        ]);

        expect(describeChanges(stepStates(run(steps)), stepStates(after))).toBe('step-500: Done. step-501: Running.');
    });
});

describe('describeChanges for a gate that moves on', () => {
    const run = (deploy: Partial<RunTimelineStep>) =>
        step('Run 81', 'running', {
            start: at(0),
            children: [step('deploy', 'needs-person', { name: 'Deploy', start: at(1), gate: { question: 'Deploy 4.2 to staging?' }, ...deploy })],
        });

    it('says a waiting gate asks again on its next visit, with its question', () => {
        expect(describeChanges(stepStates(run({})), stepStates(run({ visit: 2, gate: { question: 'Deploy 4.2 to PRODUCTION?' } })))).toBe(
            'Deploy asks again (visit 2): Deploy 4.2 to PRODUCTION?',
        );
    });

    it('says a waiting gate asks again on its next attempt', () => {
        expect(describeChanges(stepStates(run({})), stepStates(run({ attempt: 2 })))).toBe(
            'Deploy asks again (attempt 2): Deploy 4.2 to staging?',
        );
    });

    it('cuts what it says of a gate that asks again to 200 characters', () => {
        const said = describeChanges(stepStates(run({})), stepStates(run({ visit: 2, gate: { question: 'q'.repeat(400) } })));

        expect(Array.from(said)).toHaveLength(200);
        expect(said.startsWith('Deploy asks again (visit 2): qqq')).toBe(true);
    });
});
