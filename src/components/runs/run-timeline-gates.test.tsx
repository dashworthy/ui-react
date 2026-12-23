import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickClock } from '../../lib/runs/settled-click';
import type { RunStatus, RunTimelineStep } from '../../lib/runs/types';
import { RunTimeline } from './run-timeline';
import { releaseTimeline } from './run-timeline-fixtures';
import { STOP_HOLD_MS } from './run-tree-reason';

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

/*
 | A pointer's press and click on a button, with no pointer moving over or
 | out before it, as #26's tree tests press: user-event's own click comes
 | in from outside the page each time, which takes every button's place
 | afresh (see `useSettleLayout`).
 */
const press = (element: HTMLElement) => {
    fireEvent.pointerDown(element);
    fireEvent.pointerUp(element);
    fireEvent.click(element, { detail: 1 });
};

/** The pointer comes over the timeline, as it does before it rests on a button. */
const pointerOver = (element: HTMLElement) => fireEvent.pointerOver(element);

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

    /*
     | Neither an error nor a reload says an answer was not taken: only a new
     | `answerError` does (see "RunTimeline answers that come back").
     */
    it('takes no answer again after an error or a reload, and the run passed again', async () => {
        const onAnswer = vi.fn();
        const onReload = vi.fn();
        const waiting = releaseTimeline(T0);
        const view = (props: { run: RunTimelineStep; error?: string }) => (
            <RunTimeline now={T0} onAnswer={onAnswer} onReload={onReload} {...props} />
        );
        const { rerender } = render(view({ run: waiting }));

        settle();
        await userEvent.click(screen.getByRole('button', { name: 'Approve Sign-off' }));
        rerender(view({ run: { ...waiting }, error: 'Lost the connection.' }));
        await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
        rerender(view({ run: { ...waiting } }));
        settle();
        await userEvent.click(screen.getByRole('button', { name: /^Approv\w+ Sign-off/ }));

        expect(screen.getByRole('button', { name: /^Approv\w+ Sign-off/ })).toHaveAttribute('aria-disabled', 'true');
        expect(onReload).toHaveBeenCalledTimes(1);
        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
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

/*
 | Round 2. Where a button stands, for a test of a move on the screen: jsdom
 | lays nothing out, so each element reports the top `top` gives it.
 */
const placeOnScreen = (top: (element: Element) => number) =>
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const y = top(this);

        return { x: 0, y, top: y, left: 0, right: 120, bottom: y + 28, width: 120, height: 28, toJSON: () => ({}) } as DOMRect;
    });

describe('RunTimeline buttons and a press with no pointer', () => {
    /*
     | The code review's M1: Firefox carries out a screen reader's press
     | (NVDA or JAWS) as a click with detail 1 and no pointer events before
     | it. With no pointerdown on the button, the click is a key press.
     */
    it('takes a screen reader’s press in Firefox on Approve, a click with no pointerdown, at once', () => {
        const onAnswer = vi.fn();

        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onAnswer={onAnswer} />);
        fireEvent.click(screen.getByRole('button', { name: 'Approve Sign-off' }), { detail: 1 });

        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
    });

    it('takes a screen reader’s press in Firefox on Retry, once the button has stood', () => {
        const onSteer = vi.fn();

        render(
            <RunTimeline
                run={run([node('build', 'failed', { start: at(0), end: at(5) })])}
                now={T0 + 10_000}
                onSteer={(steered, steer) => onSteer(steered.id, steer.type)}
            />,
        );
        settle();
        fireEvent.click(screen.getByRole('button', { name: 'Retry build' }), { detail: 1 });

        expect(onSteer.mock.calls).toEqual([['build', 'retry']]);
    });
});

describe('RunTimeline buttons that moved on the screen', () => {
    const gates = (extra: RunTimelineStep[] = []) =>
        run([
            node('staging', 'needs-person', { name: 'Staging', start: at(10), gate: { question: 'Deploy 4.2 to staging?' } }),
            node('prod', 'needs-person', { name: 'Production', start: at(20), gate: { question: 'Deploy 4.2 to production?' } }),
            ...extra,
        ]);
    const late = node('late', 'needs-person', { name: 'Late', start: at(5), gate: { question: 'Run the late check?' } });

    /* The code review's N1: a press that begins inside the wait, and ends after it, does not count. */
    it('does not count a press that began inside the wait, down at 422 ms and up at 587 ms', () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={gates()} now={T0} onAnswer={onAnswer} />);

        settle();
        rerender(<RunTimeline run={gates([late])} now={T0} onAnswer={onAnswer} />);
        clockMs += 422;
        fireEvent.pointerDown(screen.getByRole('button', { name: 'Approve Staging' }));
        clockMs += 165;
        fireEvent.click(screen.getByRole('button', { name: 'Approve Staging' }), { detail: 1 });

        expect(onAnswer).not.toHaveBeenCalled();
    });

    /*
     | The code review's L1: a failed step's long reason goes when the host
     | retries it, and the gate under it moves up, keeping its place in the
     | list.
     */
    it('waits again when a retried step above a gate shrinks, and the gate moves up', async () => {
        const reason = Array.from({ length: 12 }, (_, line) => `Line ${line + 1} of what went wrong.`).join('\n');
        const steps = (build: RunStatus) =>
            run([
                node('build', build, { name: 'Build', start: at(0), end: build === 'failed' ? at(5) : null, reason: build === 'failed' ? reason : undefined }),
                node('ship', 'needs-person', { name: 'Ship', start: at(10), gate: { question: 'Ship 4.2?' } }),
            ]);
        const onAnswer = vi.fn();

        placeOnScreen((element) =>
            element.closest('[data-step-id="ship"]') === null ? 0 : step('build').dataset.status === 'failed' ? 300 : 120,
        );

        const { rerender } = render(<RunTimeline run={steps('failed')} now={T0 + 20_000} onAnswer={onAnswer} />);

        settle();
        pointerOver(step('ship'));
        rerender(<RunTimeline run={steps('running')} now={T0 + 20_000} onAnswer={onAnswer} />);
        press(screen.getByRole('button', { name: 'Approve Ship' }));

        expect(onAnswer).not.toHaveBeenCalled();

        settle();
        press(screen.getByRole('button', { name: 'Approve Ship' }));

        expect(answered(onAnswer)).toEqual([['Ship', 'approve']]);
    });

    /*
     | The security review's L1: sub-steps go in under a running step above
     | two waiting gates, and move them 220 px down, so Staging's Approve
     | comes to stand where Production's was.
     */
    it('waits again when sub-steps go in above two gates and move them down', async () => {
        const steps = (subSteps: number) =>
            run([
                node('build', 'running', {
                    name: 'Build',
                    start: at(0),
                    children: Array.from({ length: subSteps }, (_, index) =>
                        node(`build/${index}`, 'running', { name: `part ${index}`, start: at(1 + index) }),
                    ),
                }),
                node('staging', 'needs-person', { name: 'Staging', start: at(10), gate: { question: 'Deploy 4.2 to staging?' } }),
                node('prod', 'needs-person', { name: 'Production', start: at(20), gate: { question: 'Deploy 4.2 to production?' } }),
            ]);
        const onAnswer = vi.fn();
        const drawnParts = () => document.querySelectorAll('[data-step-id^="build/"]').length;

        placeOnScreen((element) => {
            const gate = element.closest('[data-step-id="staging"], [data-step-id="prod"]');

            return gate === null ? 0 : (gate.getAttribute('data-step-id') === 'prod' ? 208 : 0) + 110 * drawnParts();
        });

        const { rerender } = render(<RunTimeline run={steps(1)} now={T0 + 30_000} onAnswer={onAnswer} />);

        settle();
        pointerOver(step('prod'));
        rerender(<RunTimeline run={steps(3)} now={T0 + 30_000} onAnswer={onAnswer} />);

        expect(drawnParts()).toBe(3);

        press(screen.getByRole('button', { name: 'Approve Staging' }));
        press(screen.getByRole('button', { name: 'Approve Production' }));

        expect(onAnswer).not.toHaveBeenCalled();
    });

    /* A move the timeline did not draw, such as a host's banner above it closing: its size changes. */
    it('waits again when its list changes size and a gate moves without the run changing', async () => {
        const resized: Array<() => void> = [];

        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(callback: () => void) {
                    resized.push(() => callback());
                }

                observe() {}

                unobserve() {}

                disconnect() {}
            },
        );

        try {
            let shift = 0;
            const onAnswer = vi.fn();

            placeOnScreen((element) => (element.closest('[data-step-id="staging"]') === null ? 0 : 100 + shift));
            render(<RunTimeline run={gates()} now={T0} onAnswer={onAnswer} />);
            settle();
            pointerOver(step('staging'));
            shift = 180;
            act(() => resized.forEach((resize) => resize()));
            press(screen.getByRole('button', { name: 'Approve Staging' }));

            expect(onAnswer).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('RunTimeline buttons that a scroll moved', () => {
    /*
     | As the run tree's (#26): a scroll never makes a button wait. Each
     | guard takes where its button stands afresh, so a gate a scroll of the
     | steps brings under the pointer takes a press at once, while a shift
     | of the layout still makes it wait. Inside the scroller, the list and
     | its buttons go up together.
     */
    const gates = () =>
        run([
            node('staging', 'needs-person', { name: 'Staging', start: at(10), gate: { question: 'Deploy 4.2 to staging?' } }),
            node('prod', 'needs-person', { name: 'Production', start: at(20), gate: { question: 'Deploy 4.2 to production?' } }),
        ]);
    const scroller = () => document.querySelector<HTMLElement>('[data-slot="run-timeline-scroller"]')!;
    let scrolled = 0;

    beforeEach(() => {
        scrolled = 0;
        placeOnScreen((element) => {
            const inScroller = element.closest('[data-slot="run-timeline-scroller"] > ol') !== null;

            return (element.closest('[data-step-id="staging"]') === null ? 0 : 100) - (inScroller ? scrolled : 0);
        });
    });

    it('takes a scroll of its steps as no move, so a gate the scroll brings under the pointer takes a press at once', () => {
        const onAnswer = vi.fn();

        render(<RunTimeline run={gates()} now={T0} onAnswer={onAnswer} />);
        settle();
        pointerOver(step('prod'));
        scrolled = 80;
        fireEvent.scroll(scroller());
        press(screen.getByRole('button', { name: 'Approve Staging' }));

        expect(answered(onAnswer)).toEqual([['Staging', 'approve']]);
    });
});

describe('RunTimeline across a switch of run', () => {
    const gateRun = (id: string, name = 'Deploy') =>
        node(id, 'running', {
            start: at(0),
            children: [node('deploy', 'needs-person', { name, caption: id, start: at(1), gate: { question: 'Deploy to production?' } })],
        });

    /* The security review's M1: runs 81 and 82 both wait at deploy, asking the same. */
    it('draws the other run’s gate with buttons of its own, so Enter on the last run’s does not answer it', async () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={gateRun('Run 81')} now={T0} onAnswer={onAnswer} />);
        const before = screen.getByRole('button', { name: 'Approve Deploy' });

        act(() => before.focus());
        rerender(<RunTimeline run={gateRun('Run 82')} now={T0} onAnswer={onAnswer} />);

        expect(screen.getByRole('button', { name: 'Approve Deploy' })).not.toBe(before);

        await userEvent.keyboard('{Enter}');

        expect(onAnswer).not.toHaveBeenCalled();

        settle();
        rerender(<RunTimeline run={gateRun('Run 83')} now={T0} onAnswer={onAnswer} />);
        await userEvent.click(screen.getByRole('button', { name: 'Approve Deploy' }));

        expect(onAnswer).not.toHaveBeenCalled();
    });

    it('never moves a focused Approve to another step that shares its id and its question', async () => {
        const staging = node('g', 'needs-person', { name: 'Staging', start: at(10), gate: { question: 'Deploy 4.2?' } });
        const production = node('g', 'needs-person', { name: 'Production', start: at(20), gate: { question: 'Deploy 4.2?' } });
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={run([staging, production])} now={T0} onAnswer={onAnswer} />);

        act(() => screen.getByRole('button', { name: 'Approve Staging' }).focus());
        rerender(<RunTimeline run={run([production, staging])} now={T0} onAnswer={onAnswer} />);
        await userEvent.keyboard('{Enter}');

        expect(onAnswer).not.toHaveBeenCalled();
    });

    it('draws a renamed step’s gate with buttons of its own', async () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={gateRun('Run 81')} now={T0} onAnswer={onAnswer} />);

        act(() => screen.getByRole('button', { name: 'Approve Deploy' }).focus());
        rerender(<RunTimeline run={gateRun('Run 81', 'Deploy production')} now={T0} onAnswer={onAnswer} />);
        await userEvent.keyboard('{Enter}');

        expect(onAnswer).not.toHaveBeenCalled();
    });
});

describe('RunTimeline answers that come back', () => {
    const waiting = (reason?: string) =>
        run([
            node('sign-off', 'needs-person', {
                name: 'Sign-off',
                start: at(0),
                ...(reason === undefined ? { gate: { question: 'Publish the notes?' } } : { reason }),
            }),
        ]);
    const approve = () => screen.getByRole('button', { name: /^Approv\w+ Sign-off/ });

    /* The security review's L2, E1: an error shows as the person presses, and the next run comes with it still. */
    it('stays pending when the next run comes while an error shows', async () => {
        const onAnswer = vi.fn();
        const shown = waiting();
        const { rerender } = render(<RunTimeline run={shown} now={T0} onAnswer={onAnswer} error="Lost the connection." />);

        settle();
        await userEvent.click(approve());
        rerender(<RunTimeline run={{ ...shown }} now={T0} onAnswer={onAnswer} error="Lost the connection." />);
        settle();
        await userEvent.click(approve());

        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
        expect(approve()).toHaveAttribute('aria-disabled', 'true');
    });

    /* E2: an error came and went before the press. */
    it('stays pending when the next run comes after an error that went before the press', async () => {
        const onAnswer = vi.fn();
        const shown = waiting();
        const { rerender } = render(<RunTimeline run={shown} now={T0} onAnswer={onAnswer} error="Lost the connection." />);

        rerender(<RunTimeline run={shown} now={T0} onAnswer={onAnswer} />);
        settle();
        await userEvent.click(approve());
        rerender(<RunTimeline run={{ ...shown }} now={T0} onAnswer={onAnswer} />);
        settle();
        await userEvent.click(approve());

        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
    });

    /* E3: the run stays, and the error's text counts down. */
    it('stays pending when only the error’s text changes', async () => {
        const onAnswer = vi.fn();
        const shown = waiting();
        const { rerender } = render(<RunTimeline run={shown} now={T0} onAnswer={onAnswer} error="Reconnecting in 5 s" />);

        settle();
        await userEvent.click(approve());
        rerender(<RunTimeline run={shown} now={T0} onAnswer={onAnswer} error="Reconnecting in 4 s" />);
        settle();
        await userEvent.click(approve());

        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
    });

    /* O: a gate that asks its step's reason, which changes while the answer is sent. */
    it('stays pending when the question of a gate that asks its step’s reason changes', async () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={waiting('Waiting for a person for 1m.')} now={T0} onAnswer={onAnswer} />);

        settle();
        await userEvent.click(approve());
        rerender(<RunTimeline run={waiting('Waiting for a person for 2m.')} now={T0} onAnswer={onAnswer} />);
        settle();
        await userEvent.click(approve());

        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
    });

    /*
     | As the run tree's gates (#26): a gate takes another answer only on
     | another visit or attempt, so one whose step goes on and comes back to
     | wait where it was still waits on what was sent.
     */
    it('stays pending when its step moves on and comes back to wait, with no new visit or attempt', async () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunTimeline run={waiting()} now={T0} onAnswer={onAnswer} />);

        settle();
        await userEvent.click(approve());
        rerender(<RunTimeline run={run([node('sign-off', 'running', { name: 'Sign-off', start: at(0) })])} now={T0} onAnswer={onAnswer} />);
        rerender(<RunTimeline run={waiting()} now={T0} onAnswer={onAnswer} />);

        expect(approve()).toHaveAttribute('aria-disabled', 'true');

        settle();
        await userEvent.click(approve());

        expect(answered(onAnswer)).toEqual([['Sign-off', 'approve']]);
    });

    /* As the run tree's (#26): a message is text, and an Error passed as one is no message. */
    it('takes an Error passed as answerError as no message, and draws on', async () => {
        const onAnswer = vi.fn();
        const shown = waiting();
        const view = (answerError?: unknown) => <RunTimeline run={shown} now={T0} onAnswer={onAnswer} {...({ answerError } as object)} />;
        const { rerender } = render(view());

        settle();
        await userEvent.click(approve());
        rerender(view(new Error('The server did not take the answer.')));

        expect(approve()).toHaveAttribute('aria-disabled', 'true');
        expect(document.querySelector('[data-part="not-taken"]')).toBeNull();
    });

    /* As the run tree's (#26): a message for a step not drawn, as its branch is closed, shows over the timeline. */
    it('shows a message over the timeline when the step it is for is not drawn', async () => {
        const onAnswer = vi.fn();
        const nested = run([
            node('release', 'running', {
                name: 'Release',
                start: at(0),
                children: [node('sign-off', 'needs-person', { name: 'Sign-off', start: at(1), gate: { question: 'Publish the notes?' } })],
            }),
        ]);
        const view = (answerError?: string) => <RunTimeline run={nested} now={T0} onAnswer={onAnswer} {...({ answerError } as object)} />;
        const { rerender } = render(view());

        settle();
        await userEvent.click(approve());
        await userEvent.click(screen.getByRole('button', { name: '1 sub-step of Release' }));
        rerender(view('The server did not take the answer.'));

        const alert = document.querySelector<HTMLElement>('[data-part="not-taken"]')!;

        expect(alert).toHaveTextContent('The server did not take the answer.');
        expect(alert.closest('[data-step-id]')).toBeNull();
    });

    /* As the run tree's (#26): the host's message stands beside the step it was for, though the step has moved on since. */
    it('shows an answer not taken beside its step, once the step has moved on', async () => {
        const onAnswer = vi.fn();
        const moved = run([node('sign-off', 'running', { name: 'Sign-off', start: at(0) })]);
        const { rerender } = render(<RunTimeline run={waiting()} now={T0} onAnswer={onAnswer} />);

        settle();
        await userEvent.click(approve());
        rerender(<RunTimeline run={moved} now={T0} onAnswer={onAnswer} />);
        rerender(<RunTimeline run={moved} now={T0} onAnswer={onAnswer} {...({ answerError: 'Too late: it moved on.' } as object)} />);

        expect(within(step('sign-off')).getByRole('alert')).toHaveTextContent('Too late: it moved on.');
        expect(screen.getAllByRole('alert')).toHaveLength(1);
    });

    it('takes an answer again once the app passes a new answerError, and shows it beside the gate', async () => {
        const onAnswer = vi.fn();
        const shown = waiting();
        const view = (answerError?: string) => (
            <RunTimeline run={shown} now={T0} onAnswer={onAnswer} {...({ answerError } as object)} />
        );
        const { rerender } = render(view());

        settle();
        await userEvent.click(approve());
        rerender(view('The server did not take the answer.'));

        expect(approve()).not.toHaveAttribute('aria-disabled');
        expect(within(step('sign-off')).getByRole('alert')).toHaveTextContent('The server did not take the answer.');

        settle();
        await userEvent.click(approve());

        expect(answered(onAnswer)).toEqual([
            ['Sign-off', 'approve'],
            ['Sign-off', 'approve'],
        ]);
    });
});

describe('RunTimeline Retry while the host waits', () => {
    /* The security review's L5: the host sends the retry to its server and passes the run on later. */
    it('sends one retry for a double click, and stays pending until the host passes an error', async () => {
        const onSteer = vi.fn();
        const failed = run([node('build', 'failed', { start: at(0), end: at(5) })]);
        const view = (steerError?: string) => (
            <RunTimeline
                run={failed}
                now={T0 + 10_000}
                onSteer={(steered, steer) => onSteer(steered.id, steer.type)}
                {...({ steerError } as object)}
            />
        );
        const { rerender } = render(view());

        settle();
        await userEvent.dblClick(screen.getByRole('button', { name: 'Retry build' }));

        expect(onSteer.mock.calls).toEqual([['build', 'retry']]);

        settle();
        await userEvent.click(screen.getByRole('button', { name: /^Retr\w+ build/ }));

        expect(onSteer.mock.calls).toEqual([['build', 'retry']]);

        rerender(view('The server did not take the retry.'));
        settle();
        await userEvent.click(screen.getByRole('button', { name: 'Retry build' }));

        expect(onSteer.mock.calls).toEqual([
            ['build', 'retry'],
            ['build', 'retry'],
        ]);
        expect(within(step('build')).getByRole('alert')).toHaveTextContent('The server did not take the retry.');
    });

    /*
     | As the run tree's (#26): Stop is out of the latch. After a press it
     | says "Stopping…" and takes no other for STOP_HOLD_MS, then takes a
     | press again, though the host has said nothing. A message on it
     | stands beside its step.
     */
    it('says Stopping… and takes no other Stop for 3 s, then takes one again though the host said nothing', () => {
        const onSteer = vi.fn();
        const live = run([node('build', 'running', { start: at(0) })]);
        const view = (steerError?: string) => (
            <RunTimeline run={live} now={T0 + 10_000} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} {...({ steerError } as object)} />
        );

        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        try {
            const { rerender } = render(view());

            settle();
            press(screen.getByRole('button', { name: 'Stop build' }));
            settle();
            press(screen.getByRole('button', { name: 'Stopping build…' }));

            expect(onSteer.mock.calls).toEqual([['build', 'stop']]);

            act(() => vi.advanceTimersByTime(STOP_HOLD_MS));
            settle();
            press(screen.getByRole('button', { name: 'Stop build' }));

            expect(onSteer.mock.calls).toEqual([
                ['build', 'stop'],
                ['build', 'stop'],
            ]);

            rerender(view('The server did not stop it.'));

            expect(within(step('build')).getByRole('alert')).toHaveTextContent('The server did not stop it.');
        } finally {
            vi.useRealTimers();
        }
    });

    /* As the run tree's (#26): Retry's turn follows its button, so a failed step turned stopped still waits on its retry. */
    it('stays Retrying… when a failed step turns stopped, and takes a Retry again once it ran and failed again', () => {
        const onSteer = vi.fn();
        const shown = (status: RunStatus) => run([node('build', status, { start: at(0), end: status === 'running' ? null : at(5) })]);
        const view = (status: RunStatus) => <RunTimeline run={shown(status)} now={T0 + 10_000} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />;
        const { rerender } = render(view('failed'));

        settle();
        press(screen.getByRole('button', { name: 'Retry build' }));
        rerender(view('stopped'));

        expect(screen.getByRole('button', { name: 'Retrying build…' })).toHaveAttribute('aria-disabled', 'true');

        rerender(view('running'));
        rerender(view('failed'));
        settle();
        press(screen.getByRole('button', { name: 'Retry build' }));

        expect(onSteer.mock.calls).toEqual([
            ['build', 'retry'],
            ['build', 'retry'],
        ]);
    });
});

describe('RunTimeline a gate that moves on', () => {
    const deploy = (extra: Partial<RunTimelineStep>) =>
        run([node('deploy', 'needs-person', { name: 'Deploy', start: at(1), gate: { question: 'Deploy 4.2 to staging?' }, ...extra })]);

    it('names Approve and Reject with the attempt, from the second', () => {
        render(<RunTimeline run={deploy({ attempt: 2, maxAttempts: 3 })} now={T0} onAnswer={vi.fn()} />);

        expect(screen.getByRole('button', { name: 'Approve Deploy, attempt 2' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reject Deploy, attempt 2' })).toBeInTheDocument();
    });

    it.each([
        ['visit', { visit: 2, gate: { question: 'Deploy 4.2 to PRODUCTION?' } }, 'Deploy asks again (visit 2): Deploy 4.2 to PRODUCTION?'],
        ['attempt', { attempt: 2 }, 'Deploy asks again (attempt 2): Deploy 4.2 to staging?'],
    ] as const)('says so when a waiting gate moves on to its next %s', (_kind, extra, said) => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });

        try {
            const { rerender } = render(<RunTimeline run={deploy({})} now={T0} onAnswer={vi.fn()} />);

            rerender(<RunTimeline run={deploy(extra as Partial<RunTimelineStep>)} now={T0} onAnswer={vi.fn()} />);
            act(() => vi.advanceTimersByTime(1_000));

            expect(document.querySelector('[data-slot="run-timeline-announcer"]')).toHaveTextContent(said);
        } finally {
            vi.useRealTimers();
        }
    });
});
