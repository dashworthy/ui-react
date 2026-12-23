import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clickClock, SETTLE_MS } from '../../lib/runs/settled-click';
import { STOP_HOLD_MS } from './run-tree-reason';
import type { RunAnswer, RunSequence, RunStatus, RunSteer, SequenceMessage, SequenceParticipant } from '../../lib/runs/types';
import { SequenceDiagram } from './sequence-diagram';
import type { SequenceDiagramProps } from './sequence-diagram';

/*
 | Stop, Retry, Approve and Reject send what a host acts on later, and a
 | button can appear, or move, under a pointer aimed at another. As #26's
 | run tree does, a pointer's click counts only once a button has stood half
 | a second where it is, a key press at once; a message takes one answer and
 | one steer until the host says it was not taken (`answerError`,
 | `steerError`), or the message moves on, or another run comes. The host's
 | message shows on the message it was for, or over the diagram.
 |
 | The guard's clock moves on a second each time it is read, so the clicks
 | here count; a test of the guard sets it itself.
 */
let ms = 0;

beforeEach(() => {
    ms = 0;
    vi.spyOn(clickClock, 'now').mockImplementation(() => (ms += 1_000));
});

/** Sets the guard's clock to `at` and keeps it there. */
const clockAt = (at: number) => {
    ms = at;
    vi.mocked(clickClock.now).mockImplementation(() => ms);
};

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const worker = (id: string): SequenceParticipant => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), kind: 'worker' });

const message = (id: string, status: RunStatus, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from: 'edit',
    to: 'verify',
    label: id,
    status,
    at: at(10),
    ...extra,
});

const sequence = (...messages: SequenceMessage[]): RunSequence => ({ participants: [worker('edit'), worker('verify')], messages });

const row = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;

/** The diagram, with spies that record what was sent: each answer, and each steer's type. */
function draw(props: Partial<SequenceDiagramProps> & { sequence: RunSequence }) {
    const answers: RunAnswer[] = [];
    const steers: RunSteer['type'][] = [];
    const all = (extra: Partial<SequenceDiagramProps> & { sequence: RunSequence }) => (
        <SequenceDiagram
            now={T0 + 60_000}
            onAnswer={(_message, answer) => answers.push(answer)}
            onSteer={(_message, steer) => steers.push(steer.type)}
            {...extra}
        />
    );
    const view = render(all(props));

    return { answers, steers, redraw: (next: Partial<SequenceDiagramProps> & { sequence: RunSequence }) => view.rerender(all(next)) };
}

describe('SequenceDiagram answers and steers, once', () => {
    it('sends one stop for a double click on Stop while the host waits, and none for a later click', async () => {
        const user = userEvent.setup();
        const { steers } = draw({ sequence: sequence(message('a', 'running')) });

        await user.dblClick(screen.getByRole('button', { name: 'Stop a' }));
        /* #26's Stop says "Stopping…" after a press, and takes no other for a while (see STOP_HOLD_MS). */
        await user.click(screen.getByRole('button', { name: 'Stopping a…' }));

        expect(steers).toEqual(['stop']);
    });

    it('sends one approve for a double click on Approve, and takes neither answer while it waits', async () => {
        const user = userEvent.setup();
        const { answers } = draw({ sequence: sequence(message('a', 'needs-person')) });

        await user.dblClick(screen.getByRole('button', { name: 'Approve a' }));

        const approving = within(row('a')).getByRole('button', { name: 'Approving a…' });
        const reject = within(row('a')).getByRole('button', { name: 'Reject a' });

        expect(approving).toHaveAttribute('aria-disabled', 'true');
        expect(approving).toHaveTextContent('Approving…');
        expect(reject).toHaveAttribute('aria-disabled', 'true');

        await user.click(approving);
        await user.click(reject);

        expect(answers).toEqual(['approve']);
    });

    it('sends one retry for a double click on Retry, saying "Retrying…" while it waits', async () => {
        const user = userEvent.setup();
        const { steers } = draw({ sequence: sequence(message('a', 'failed')) });

        await user.dblClick(screen.getByRole('button', { name: 'Retry a' }));

        expect(screen.getByRole('button', { name: 'Retrying a…' })).toHaveAttribute('aria-disabled', 'true');
        expect(steers).toEqual(['retry']);
    });
});

describe('SequenceDiagram’s buttons take a pointer’s click once they have stood half a second', () => {
    it('takes none within half a second of the buttons appearing, then one', async () => {
        const user = userEvent.setup();

        clockAt(0);

        const { answers, steers } = draw({ sequence: sequence(message('a', 'running'), message('b', 'needs-person', { at: at(11) })) });

        await user.click(screen.getByRole('button', { name: 'Stop a' }));
        await user.click(screen.getByRole('button', { name: 'Approve b' }));

        expect(steers).toEqual([]);
        expect(answers).toEqual([]);

        ms += SETTLE_MS;
        await user.click(screen.getByRole('button', { name: 'Stop a' }));
        await user.click(screen.getByRole('button', { name: 'Approve b' }));

        expect(steers).toEqual(['stop']);
        expect(answers).toEqual(['approve']);
    });

    /* A message sent earlier comes in above: the row below moves down under the pointer, and waits again. */
    it('takes none within half a second of its row moving', async () => {
        const user = userEvent.setup();

        clockAt(0);

        const { steers, redraw } = draw({ sequence: sequence(message('a', 'running')) });

        ms += SETTLE_MS;
        redraw({ sequence: sequence(message('early', 'done', { at: at(1) }), message('a', 'running')) });
        await user.click(screen.getByRole('button', { name: 'Stop a' }));

        expect(steers).toEqual([]);

        ms += SETTLE_MS;
        await user.click(screen.getByRole('button', { name: 'Stop a' }));

        expect(steers).toEqual(['stop']);
    });

    it('takes a key press at once, however new the button', async () => {
        const user = userEvent.setup();

        clockAt(0);

        const { answers, steers } = draw({ sequence: sequence(message('a', 'running'), message('b', 'needs-person', { at: at(11) })) });

        act(() => screen.getByRole('button', { name: 'Stop a' }).focus());
        await user.keyboard('{Enter}');
        act(() => screen.getByRole('button', { name: 'Approve b' }).focus());
        await user.keyboard('{Enter}');

        expect(steers).toEqual(['stop']);
        expect(answers).toEqual(['approve']);
    });
});

describe('SequenceDiagram and the host’s message on what it sent', () => {
    it('shows why an answer was not taken on its message, and takes an answer again', async () => {
        const user = userEvent.setup();
        const data = sequence(message('a', 'needs-person'), message('b', 'done', { at: at(11) }));
        const { answers, redraw } = draw({ sequence: data });

        await user.click(screen.getByRole('button', { name: 'Approve a' }));
        redraw({ sequence: data, answerError: 'The gate has closed' });

        const alert = within(row('a')).getByRole('alert');

        expect(alert).toHaveTextContent('The answer was not taken');
        expect(alert).toHaveTextContent('The gate has closed');
        expect(within(row('b')).queryByRole('alert')).toBeNull();
        expect(screen.getByRole('button', { name: 'Approve a' })).not.toHaveAttribute('aria-disabled');

        await user.click(screen.getByRole('button', { name: 'Reject a' }));

        expect(answers).toEqual(['approve', 'reject']);
    });

    it('shows why a steer was not taken on its message, and takes a steer again', async () => {
        const user = userEvent.setup();
        const data = sequence(message('a', 'failed'));
        const { steers, redraw } = draw({ sequence: data });

        await user.click(screen.getByRole('button', { name: 'Retry a' }));
        redraw({ sequence: data, steerError: 'No runner is free' });

        expect(within(row('a')).getByRole('alert')).toHaveTextContent('The message was not steered');
        expect(within(row('a')).getByRole('alert')).toHaveTextContent('No runner is free');

        await user.click(screen.getByRole('button', { name: 'Retry a' }));

        expect(steers).toEqual(['retry', 'retry']);
    });

    it('shows a message on nothing it sent over the diagram', () => {
        draw({ sequence: sequence(message('a', 'needs-person')), answerError: 'Answers are closed', steerError: 'Steering is off' });

        const alerts = screen.getAllByRole('alert');

        expect(alerts.map((alert) => alert.textContent)).toEqual([
            expect.stringContaining('Answers are closed'),
            expect.stringContaining('Steering is off'),
        ]);
        expect(alerts.every((alert) => alert.closest('[data-message-id]') === null)).toBe(true);
    });

    it('takes a steer again once the message moves on, and comes back where it was', async () => {
        const user = userEvent.setup();
        const { steers, redraw } = draw({ sequence: sequence(message('a', 'failed')) });

        await user.click(screen.getByRole('button', { name: 'Retry a' }));
        redraw({ sequence: sequence(message('a', 'running')) });
        redraw({ sequence: sequence(message('a', 'failed')) });
        await user.click(screen.getByRole('button', { name: 'Retry a' }));

        expect(steers).toEqual(['retry', 'retry']);
    });

    it('starts afresh for another run', async () => {
        const user = userEvent.setup();
        const data = sequence(message('a', 'needs-person'));
        const { answers, redraw } = draw({ sequence: data, id: 'run-1' });

        await user.click(screen.getByRole('button', { name: 'Approve a' }));
        redraw({ sequence: data, id: 'run-2' });
        await user.click(screen.getByRole('button', { name: 'Approve a' }));

        expect(answers).toEqual(['approve', 'approve']);
    });
});

/*
 | #26's exported buttons and rules, in place of the diagram's own copies:
 | its Approve and Reject (named "Approve a", "Approving a…"), its Stop,
 | which says "Stopping…" for STOP_HOLD_MS and then takes a press again,
 | its Retry, which says "Retrying…" whenever the diagram still holds the
 | retry sent, and a host's message read as text, as the run tree reads it.
 */
describe('SequenceDiagram with #26’s buttons and rules', () => {
    it('names Approve and Reject as #26’s answer buttons name them', async () => {
        const user = userEvent.setup();

        draw({ sequence: sequence(message('a', 'needs-person')) });

        await user.click(screen.getByRole('button', { name: 'Approve a' }));

        expect(screen.getByRole('button', { name: 'Approving a…' })).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByRole('button', { name: 'Reject a' })).toHaveAttribute('aria-disabled', 'true');
    });

    it('takes a Stop again once STOP_HOLD_MS has passed, whatever the host said', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });

        try {
            const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
            const { steers } = draw({ sequence: sequence(message('a', 'running')) });

            await user.click(screen.getByRole('button', { name: 'Stop a' }));
            act(() => vi.advanceTimersByTime(STOP_HOLD_MS));
            await user.click(screen.getByRole('button', { name: 'Stop a' }));

            expect(steers).toEqual(['stop', 'stop']);
        } finally {
            vi.useRealTimers();
        }
    });

    /*
     | A failed message that the host marks stopped while its retry waits has
     | not moved on, as the run tree counts a move (from Stop to Retry and
     | back): its Retry is drawn anew for the new status, and still waits.
     */
    it('says "Retrying…" on a Retry drawn again while the retry it sent waits', async () => {
        const user = userEvent.setup();
        const { steers, redraw } = draw({ sequence: sequence(message('a', 'failed')) });

        await user.click(screen.getByRole('button', { name: 'Retry a' }));
        redraw({ sequence: sequence(message('a', 'stopped')) });

        const retrying = screen.getByRole('button', { name: 'Retrying a…' });

        expect(retrying).toHaveAttribute('aria-disabled', 'true');

        await user.click(retrying);

        expect(steers).toEqual(['retry']);
    });

    it('reads the host’s message as text: an object is no message', () => {
        draw({ sequence: sequence(message('a', 'needs-person')), answerError: new Error('Gone') as unknown as string });

        expect(screen.queryByRole('alert')).toBeNull();
    });
});
