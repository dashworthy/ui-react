import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useActionLatch } from './action-latch';

type SenderProps = { failure?: string | null; scope?: unknown; target?: string; twice?: boolean; onSend: (target: string) => void };

function Sender({ failure, scope = 'run 1', target = 'gate', twice = false, onSend }: SenderProps) {
    const latch = useActionLatch<string>(failure, scope);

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
