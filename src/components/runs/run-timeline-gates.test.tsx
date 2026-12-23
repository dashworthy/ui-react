import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickClock } from '../../lib/runs/settled-click';
import type { RunStatus, RunTimelineStep } from '../../lib/runs/types';
import { RunTimeline } from './run-timeline';
import { releaseTimeline } from './run-timeline-fixtures';

/** 2 PM UTC on Tuesday, December 22nd 2026. */
const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const node = (id: string, status: RunStatus, extra: Partial<RunTimelineStep> = {}): RunTimelineStep => ({
    id,
    name: id,
    status,
    ...extra,
});

const run = (children: RunTimelineStep[], extra: Partial<RunTimelineStep> = {}) =>
    node('Run 81', 'running', { start: at(0), children, ...extra });

const step = (id: string) => document.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(id)}"]`)!;
const idsIn = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>(':scope > li')].map((item) => item.dataset.stepId);
const timeline = () => screen.getByRole('list', { name: 'Run 81' });

/*
 | The guard reads its own clock, so each test says how long a button has
 | stood: a pointer's click counts only half a second after the button
 | appeared or moved.
 */
let clockMs = 0;
const settle = () => {
    clockMs += 1_000;
};

beforeEach(() => {
    clockMs = 0;
    vi.spyOn(clickClock, 'now').mockImplementation(() => clockMs);
});

afterEach(() => {
    vi.restoreAllMocks();
});

const answered = (onAnswer: ReturnType<typeof vi.fn>) =>
    (onAnswer.mock.calls as [RunTimelineStep, string][]).map(([answeredStep, answer]) => [answeredStep.name, answer]);

describe('RunTimeline gates answer once, and only the gate shown', () => {
    /*
     | The security review's case: the same step waits at its next gate,
     | with the focus and the press left from the last one.
     */
    it('never answers a new gate with the focus left from the last, and answers a double click once', async () => {
        const gate = (visit: number, question: string) =>
            run([node('deploy', 'needs-person', { name: 'Deploy', start: at(0), visit, gate: { question } })]);
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={gate(1, 'Deploy 4.2 to staging?')} now={T0} onAnswer={onAnswer} />);

        act(() => screen.getByRole('button', { name: 'Approve Deploy' }).focus());
        rerender(<RunTimeline run={gate(2, 'Deploy 4.2 to PRODUCTION?')} now={T0} onAnswer={onAnswer} />);
        await userEvent.keyboard('{Enter}');

        expect(onAnswer).not.toHaveBeenCalled();

        settle();
        await userEvent.dblClick(screen.getByRole('button', { name: 'Approve Deploy' }));

        expect(onAnswer.mock.calls.map(([answeredStep, answer]) => [answeredStep.gate.question, answer])).toEqual([
            ['Deploy 4.2 to PRODUCTION?', 'approve'],
        ]);
    });

    it('sends one answer however often its buttons are pressed, and says what it sends', async () => {
        const onAnswer = vi.fn();

        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onAnswer={onAnswer} />);
        settle();

        const approve = screen.getByRole('button', { name: 'Approve Sign-off' });
        const reject = screen.getByRole('button', { name: 'Reject Sign-off' });

        await userEvent.click(approve);
        await userEvent.click(approve);
        await userEvent.click(reject);

        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
        expect(approve).toHaveTextContent('Approving…');
        expect(approve).toHaveAttribute('aria-disabled', 'true');
        expect(reject).toHaveAttribute('aria-disabled', 'true');
    });

    it('takes an answer again only once the app passes the gate still waiting after an error or a reload', async () => {
        const onAnswer = vi.fn();
        const onReload = vi.fn();
        const waiting = releaseTimeline(T0);
        const view = (props: { run: RunTimelineStep; error?: string }) => (
            <RunTimeline now={T0} onAnswer={onAnswer} onReload={onReload} {...props} />
        );
        const { rerender } = render(view({ run: waiting }));

        settle();
        await userEvent.click(screen.getByRole('button', { name: 'Approve Sign-off' }));
        rerender(view({ run: { ...waiting } }));

        expect(screen.getByRole('button', { name: /^Approv\w+ Sign-off/ })).toHaveAttribute('aria-disabled', 'true');

        rerender(view({ run: { ...waiting }, error: 'The answer was not sent.' }));

        expect(screen.getByRole('button', { name: /^Approv\w+ Sign-off/ })).toHaveAttribute('aria-disabled', 'true');

        rerender(view({ run: { ...waiting }, error: 'The answer was not sent.' }));

        const approve = screen.getByRole('button', { name: 'Approve Sign-off' });

        expect(approve).not.toHaveAttribute('aria-disabled');

        await userEvent.click(approve);
        await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
        rerender(view({ run: { ...waiting }, error: 'The answer was not sent.' }));

        expect(screen.getByRole('button', { name: 'Approve Sign-off' })).not.toHaveAttribute('aria-disabled');
        expect(answered(onAnswer)).toEqual([
            ['Sign-off', 'approve'],
            ['Sign-off', 'approve'],
        ]);
    });

    /*
     | Two waiting steps share an id. The first keeps it, and the second is
     | left out, so a focused button never comes to stand for the other.
     */
    it('never moves a focused Approve to another step that shares its id', async () => {
        const both = (stagingStart: number) =>
            run([
                node('g', 'needs-person', { name: 'Staging', start: at(stagingStart), gate: { question: 'Deploy 4.2 to staging?' } }),
                node('g', 'needs-person', { name: 'Production', start: at(20), gate: { question: 'Deploy 4.2 to production?' } }),
            ]);
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={both(10)} now={T0} onAnswer={onAnswer} />);

        act(() => screen.getByRole('button', { name: 'Approve Staging' }).focus());
        rerender(<RunTimeline run={both(30)} now={T0} onAnswer={onAnswer} />);
        await userEvent.keyboard('{Enter}');

        expect(answered(onAnswer).filter(([name]) => name === 'Production')).toEqual([]);
        expect(document.querySelectorAll('[data-step-id="g"]')).toHaveLength(1);
    });

    /* A key press is not delayed: focus already says which button it is on. */
    it('takes a key press on a button that has just appeared', async () => {
        const onAnswer = vi.fn();

        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onAnswer={onAnswer} />);
        act(() => screen.getByRole('button', { name: 'Approve Sign-off' }).focus());
        await userEvent.keyboard('{Enter}');

        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
    });
});

describe('RunTimeline buttons that just appeared or moved', () => {
    /* The security review's optimistic host: a Retry sets its step running at once, so a Stop takes its place. */
    it('does not stop what a double click on Retry just retried', async () => {
        const onSteer = vi.fn();

        function Host() {
            const [status, setStatus] = useState<RunStatus>('failed');

            return (
                <RunTimeline
                    run={run([node('build', status, { start: at(0), end: status === 'failed' ? at(5) : null })])}
                    now={T0 + 10_000}
                    onSteer={(steered, steer) => {
                        onSteer(steered.id, steer.type);

                        if (steer.type === 'retry') {
                            setStatus('running');
                        }
                    }}
                />
            );
        }

        render(<Host />);
        settle();
        await userEvent.click(screen.getByRole('button', { name: 'Retry build' }));
        await userEvent.click(step('build').querySelector<HTMLElement>('[data-part="steer"] button')!);

        expect(onSteer.mock.calls).toEqual([['build', 'retry']]);
    });

    const gates = (extra: RunTimelineStep[] = []) =>
        run([
            node('staging', 'needs-person', { name: 'Staging', start: at(10), gate: { question: 'Deploy 4.2 to staging?' } }),
            node('prod', 'needs-person', { name: 'Production', start: at(20), gate: { question: 'Deploy 4.2 to production?' } }),
            ...extra,
        ]);
    const late = node('late', 'needs-person', { name: 'Late', start: at(5), gate: { question: 'Run the late check?' } });

    /*
     | A step that arrives late with an earlier start goes where its start
     | puts it, above the others, under a pointer aimed at one of them.
     */
    it('places a late step by its start, and lets no click land on it, or on a step it moved, for half a second', async () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={gates()} now={T0} onAnswer={onAnswer} />);

        settle();
        rerender(<RunTimeline run={gates([late])} now={T0} onAnswer={onAnswer} />);

        expect(idsIn(timeline())).toEqual(['late', 'staging', 'prod']);

        await userEvent.click(within(step('late')).getByRole('button', { name: 'Approve Late' }));
        await userEvent.click(within(step('staging')).getByRole('button', { name: 'Approve Staging' }));

        expect(onAnswer).not.toHaveBeenCalled();

        settle();
        await userEvent.click(within(step('late')).getByRole('button', { name: 'Approve Late' }));

        expect(answered(onAnswer)).toEqual([['Late', 'approve']]);
    });

    it('never counts a press that began before its step moved', () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={gates()} now={T0} onAnswer={onAnswer} />);

        settle();
        fireEvent.pointerDown(screen.getByRole('button', { name: 'Approve Staging' }));
        rerender(<RunTimeline run={gates([late])} now={T0} onAnswer={onAnswer} />);
        settle();
        fireEvent.click(screen.getByRole('button', { name: 'Approve Staging' }), { detail: 1 });

        expect(onAnswer).not.toHaveBeenCalled();
    });
});

describe('RunTimeline earlier attempts are history', () => {
    /* The code review's run: an earlier attempt whose own sub-steps wait at a gate and failed. */
    const deployRun = () =>
        run([
            node('deploy', 'running', {
                name: 'Deploy',
                start: at(60),
                attempt: 2,
                earlierAttempts: [
                    node('deploy#1', 'failed', {
                        name: 'Deploy',
                        start: at(0),
                        end: at(50),
                        attempt: 1,
                        children: [
                            node('deploy#1/approve', 'needs-person', { name: 'approve', start: at(1), gate: { question: 'Go on?' } }),
                            node('deploy#1/push', 'failed', { name: 'push', start: at(2), end: at(3) }),
                        ],
                    }),
                ],
            }),
        ]);
    /* The security review's run: the attempt's sub-steps share their ids with the live attempt's. */
    const testRun = () =>
        run([
            node('test', 'running', {
                name: 'Test',
                start: at(60),
                attempt: 2,
                children: [node('test/build', 'running', { name: 'build', start: at(61) })],
                earlierAttempts: [
                    node('test#1', 'needs-person', {
                        name: 'Test',
                        start: at(0),
                        attempt: 1,
                        children: [
                            node('test/build', 'running', { name: 'build', start: at(1) }),
                            node('test/lint', 'failed', { name: 'lint', start: at(2), end: at(3) }),
                        ],
                    }),
                ],
            }),
        ]);

    it.each([
        ['deploy', 'Deploy', deployRun],
        ['test', 'Test', testRun],
    ])('offers no answer or steering anywhere inside %s’s earlier attempt', async (id, name, made) => {
        render(<RunTimeline run={made()} now={T0 + 70_000} onAnswer={vi.fn()} onSteer={vi.fn()} />);

        await userEvent.click(screen.getByRole('button', { name: `1 earlier attempt of ${name}` }));
        await userEvent.click(within(step(`${id}#1`)).getByRole('button', { name: new RegExp(`^2 sub-steps of ${name}`) }));

        const attempts = screen.getByRole('list', { name: `Earlier attempts of ${name}` });

        expect(within(attempts).getAllByRole('listitem').length).toBeGreaterThan(1);
        expect(within(attempts).queryAllByRole('button', { name: /^(Approve|Reject|Stop|Retry) / })).toEqual([]);
    });

    it('has one Stop build on the page, the live attempt’s, and shows the old gate as text', async () => {
        render(<RunTimeline run={testRun()} now={T0 + 70_000} onAnswer={vi.fn()} onSteer={vi.fn()} />);

        await userEvent.click(screen.getByRole('button', { name: '1 earlier attempt of Test' }));
        await userEvent.click(within(step('test#1')).getByRole('button', { name: /^2 sub-steps of Test/ }));

        expect(screen.getAllByRole('button', { name: 'Stop build' })).toHaveLength(1);

        const oldGate = [...step('test#1').querySelectorAll<HTMLElement>('[data-part="gate"]')].find(
            (gate) => gate.closest('[data-step-id]') === step('test#1'),
        )!;

        expect(oldGate).not.toHaveAttribute('data-waiting');
        expect(oldGate).toHaveTextContent('Not answered');
    });
});

describe('RunTimeline focus after an answer', () => {
    it('gives focus back to the step’s name, where the arrow keys go on', async () => {
        const gate = (status: RunStatus) =>
            run([
                node('gate', status, {
                    name: 'Gate',
                    start: at(0),
                    gate: status === 'needs-person' ? { question: 'Go?' } : { question: 'Go?', answer: 'approve' },
                }),
                node('next', 'not-started', { name: 'Next' }),
            ]);
        const { rerender } = render(<RunTimeline run={gate('needs-person')} now={T0} onAnswer={() => {}} onSelect={() => {}} />);

        settle();
        await userEvent.click(screen.getByRole('button', { name: 'Approve Gate' }));
        rerender(<RunTimeline run={gate('done')} now={T0} onAnswer={() => {}} onSelect={() => {}} />);

        expect(within(step('gate')).getByRole('button', { name: 'Gate' })).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}');

        expect(within(step('next')).getByRole('button', { name: 'Next' })).toHaveFocus();
    });
});
