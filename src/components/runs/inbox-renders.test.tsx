import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { statusAccentClass } from '../../lib/runs/status';
import { RunInbox } from './inbox';
import { inboxRuns } from './inbox-fixtures';

/*
 | Every card takes its edge from `statusAccentClass`: counting its calls
 | counts the cards drawn. A tick must draw only the live runs' times, and
 | runs passed again in a new list must draw no card again.
 */
vi.mock('../../lib/runs/status', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../lib/runs/status')>();

    return { ...real, statusAccentClass: vi.fn(real.statusAccentClass) };
});

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

afterEach(() => {
    vi.useRealTimers();
});

describe('RunInbox on a tick', () => {
    it('draws only the live runs’ times, not a card', () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
        vi.setSystemTime(T0);

        const { container } = render(<RunInbox runs={inboxRuns(T0)} />);
        const time = () => container.querySelector('[data-run-key="run-212"] [data-part="time"]');
        const drawn = () => vi.mocked(statusAccentClass).mock.calls.length;

        expect(time()).toHaveTextContent('4m 12s');

        const before = drawn();

        act(() => vi.advanceTimersByTime(1_000));
        act(() => vi.advanceTimersByTime(1_000));

        expect(time()).toHaveTextContent('4m 14s');
        expect(drawn()).toBe(before);
    });

    it('draws no card again when the host passes the same runs in a new list', () => {
        const runs = inboxRuns(T0);
        const { rerender } = render(<RunInbox runs={runs} now={T0} onOpen={() => undefined} />);
        const before = vi.mocked(statusAccentClass).mock.calls.length;

        rerender(<RunInbox runs={[...runs]} now={T0} onOpen={() => undefined} />);

        expect(vi.mocked(statusAccentClass).mock.calls.length).toBe(before);
    });

    it('draws again only the card whose run changed', () => {
        const runs = inboxRuns(T0);
        const { rerender } = render(<RunInbox runs={runs} now={T0} />);
        const before = vi.mocked(statusAccentClass).mock.calls.length;

        rerender(<RunInbox runs={runs.map((run) => (run.id === 'run-212' ? { ...run, activity: 'Proofreading' } : run))} now={T0} />);

        expect(vi.mocked(statusAccentClass).mock.calls.length).toBe(before + 1);
    });
});
