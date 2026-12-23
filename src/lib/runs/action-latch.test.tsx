import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useActionLatch } from './action-latch';
import type { LatchKeep } from './action-latch';

type SenderProps = { failure?: string | null; scope?: unknown; target?: string; twice?: boolean; keep?: LatchKeep; onSend: (target: string) => void };

function Sender({ failure, scope = 'run 1', target = 'gate', twice = false, keep, onSend }: SenderProps) {
    const latch = useActionLatch<string>(failure, scope, keep);

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    latch.send(target, 'approve', () => onSend(target));

                    if (twice) {
                        latch.send(target, 'reject', () => onSend(target));
                    }
                }}
            >
                Send
            </button>
            <output data-testid="pending">{latch.pending(target) ?? ''}</output>
            <output data-testid="failure">{latch.failure === null ? '' : `${latch.failure.target}: ${latch.failure.text}`}</output>
        </>
    );
}

const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));
const pending = () => screen.getByTestId('pending').textContent;
const failure = () => screen.getByTestId('failure').textContent;

describe('useActionLatch', () => {
    it('sends to a target once, and says what waits', () => {
        const onSend = vi.fn();

        render(<Sender onSend={onSend} />);
        send();
        send();

        expect(onSend).toHaveBeenCalledTimes(1);
        expect(pending()).toBe('approve');
    });

    it('sends once for two sends before the next draw', () => {
        const onSend = vi.fn();

        render(<Sender twice onSend={onSend} />);
        act(() => send());

        expect(onSend).toHaveBeenCalledTimes(1);
    });

    it('sends again once a failure is set after the send, and says where it was', () => {
        const onSend = vi.fn();
        const { rerender } = render(<Sender onSend={onSend} />);

        send();
        rerender(<Sender onSend={onSend} />);
        send();

        expect(onSend).toHaveBeenCalledTimes(1);

        rerender(<Sender failure="Not taken." onSend={onSend} />);

        expect(pending()).toBe('');
        expect(failure()).toBe('gate: Not taken.');

        send();

        expect(onSend).toHaveBeenCalledTimes(2);
    });

    it('holds when a failure set before the send stays, or clears, and sends again when it changes', () => {
        const onSend = vi.fn();
        const { rerender } = render(<Sender failure="Lost the connection." onSend={onSend} />);

        send();
        rerender(<Sender failure="Lost the connection." onSend={onSend} />);
        send();
        rerender(<Sender failure={null} onSend={onSend} />);
        send();

        expect(onSend).toHaveBeenCalledTimes(1);

        rerender(<Sender failure="Not taken." onSend={onSend} />);
        send();

        expect(onSend).toHaveBeenCalledTimes(2);
    });

    it('sends to another target apart', () => {
        const onSend = vi.fn();
        const { rerender } = render(<Sender target="visit 1" onSend={onSend} />);

        send();
        rerender(<Sender target="visit 2" onSend={onSend} />);

        expect(pending()).toBe('');

        send();

        expect(onSend.mock.calls).toEqual([['visit 1'], ['visit 2']]);
    });

    it('starts afresh in another scope', () => {
        const onSend = vi.fn();
        const { rerender } = render(<Sender failure={null} onSend={onSend} />);

        send();
        rerender(<Sender failure="Not taken." scope="run 2" onSend={onSend} />);

        expect(pending()).toBe('');
        expect(failure()).toBe('');
    });
});

/** Two gates, A and B, on one latch, each with its own Send. */
function TwoSenders({ failure, onSend }: { failure?: string | null; onSend: (target: string) => void }) {
    const latch = useActionLatch<string>(failure, 'run 1');

    return (
        <>
            {['A', 'B'].map((target) => (
                <button key={target} type="button" onClick={() => latch.send(target, 'approve', () => onSend(target))}>
                    Send {target}
                </button>
            ))}
            <output data-testid="pending">{['A', 'B'].map((target) => `${target}:${latch.pending(target) ?? ''}`).join(' ')}</output>
            <output data-testid="failure">{latch.failure === null ? '' : `${latch.failure.target}: ${latch.failure.text}`}</output>
        </>
    );
}

const sendTo = (target: string) => fireEvent.click(screen.getByRole('button', { name: `Send ${target}` }));

describe('useActionLatch with several targets waiting', () => {
    /*
     | A message does not say which send it is about. It is taken to be for
     | the target sent to last when it came, and frees that one alone: the
     | others still wait.
     */
    it('takes a failure to be for the target sent to last when it came, and frees that one alone', () => {
        const onSend = vi.fn();
        const { rerender } = render(<TwoSenders onSend={onSend} />);

        sendTo('B');
        sendTo('A');
        rerender(<TwoSenders failure="Not taken." onSend={onSend} />);

        expect(failure()).toBe('A: Not taken.');
        expect(pending()).toBe('A: B:approve');

        sendTo('B');
        sendTo('A');

        expect(onSend.mock.calls).toEqual([['B'], ['A'], ['A']]);
    });

    it('keeps a failure on the target it came for when another is sent after it', () => {
        const onSend = vi.fn();
        const { rerender } = render(<TwoSenders onSend={onSend} />);

        sendTo('B');
        rerender(<TwoSenders failure="No runner for B." onSend={onSend} />);
        sendTo('A');

        expect(failure()).toBe('B: No runner for B.');
        expect(pending()).toBe('A:approve B:');
    });

    /* A host passes null as it sends, and its message when the send fails: the same message again counts. */
    it('frees a target again for the same message, once the host cleared it as it sent', () => {
        const onSend = vi.fn();
        const { rerender } = render(<TwoSenders failure={null} onSend={onSend} />);

        sendTo('A');
        rerender(<TwoSenders failure="Busy." onSend={onSend} />);
        sendTo('A');
        rerender(<TwoSenders failure={null} onSend={onSend} />);
        rerender(<TwoSenders failure="Busy." onSend={onSend} />);
        sendTo('A');

        expect(onSend.mock.calls).toEqual([['A'], ['A'], ['A']]);
    });

    describe('with a keeper', () => {
        it('holds what was sent, though the view that sent it is drawn again, and takes no other', () => {
            const onSend = vi.fn();
            const keep: LatchKeep = new Map();
            const first = render(<Sender keep={keep} onSend={onSend} />);

            send();
            first.unmount();
            render(<Sender keep={keep} onSend={onSend} />);

            expect(pending()).toBe('approve');
            send();
            expect(onSend).toHaveBeenCalledTimes(1);
        });

        it('keeps each scope apart, so another run starts afresh', () => {
            const onSend = vi.fn();
            const keep: LatchKeep = new Map();
            const first = render(<Sender keep={keep} scope="run 1" onSend={onSend} />);

            send();
            first.unmount();
            render(<Sender keep={keep} scope="run 2" onSend={onSend} />);

            expect(pending()).toBe('');
            send();
            expect(onSend).toHaveBeenCalledTimes(2);
        });

        it('keeps the host’s message and its target', () => {
            const keep: LatchKeep = new Map();
            const first = render(<Sender keep={keep} failure={null} onSend={vi.fn()} />);

            send();
            first.rerender(<Sender keep={keep} failure="Gone." onSend={vi.fn()} />);
            expect(failure()).toBe('gate: Gone.');
            first.unmount();
            render(<Sender keep={keep} failure="Gone." onSend={vi.fn()} />);

            expect(failure()).toBe('gate: Gone.');
        });
    });
});
