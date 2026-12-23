import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Isolated } from '../../lib/runs/isolated';
import { statusAccentClass } from '../../lib/runs/status';
import type { RunPart, RunRelay } from '../../lib/runs/types';
import { HandoffRelay } from './handoff-relay';

/*
 | Every card draws its host text through `Isolated`, and every step card
 | takes its edge from `statusAccentClass`: counting their calls counts the
 | cards drawn. A tick must draw only the live steps' times (#30 code L5,
 | sec L3).
 */
vi.mock('../../lib/runs/isolated', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../lib/runs/isolated')>();

    return { Isolated: vi.fn(real.Isolated) };
});

vi.mock('../../lib/runs/status', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../lib/runs/status')>();

    return { ...real, statusAccentClass: vi.fn(real.statusAccentClass) };
});

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

afterEach(() => {
    vi.useRealTimers();
});

/** Collect and Draft done, Edit live, with a handoff between each. */
const relay = (): RunRelay => ({
    id: 'run',
    steps: [
        { id: 'collect', name: 'Collect', status: 'done', start: at(0), end: at(72) } satisfies RunPart,
        { id: 'draft', name: 'Draft', status: 'done', start: at(72), end: at(410) },
        { id: 'edit', name: 'Edit', status: 'running', start: at(410) },
    ],
    handoffs: [
        { id: 'h1', from: 'collect', to: 'draft', text: 'Grouped', items: [{ label: 'changes.json', kind: 'file' }] },
        { id: 'h2', from: 'draft', to: 'edit', text: 'A first draft' },
    ],
});

describe('HandoffRelay on a tick', () => {
    it('draws only the live step’s time, not a card', () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
        vi.setSystemTime(T0 + 470_000);

        const data = relay();
        const { container } = render(<HandoffRelay relay={data} />);
        const time = () => container.querySelector('[data-slot="handoff-relay-step"][data-status="running"] [data-part="time"]');
        const drawn = () => vi.mocked(Isolated).mock.calls.length + vi.mocked(statusAccentClass).mock.calls.length;

        expect(time()).toHaveTextContent('1m 00s');

        const before = drawn();

        act(() => vi.advanceTimersByTime(1_000));
        act(() => vi.advanceTimersByTime(1_000));

        expect(time()).toHaveTextContent('1m 02s');
        expect(drawn()).toBe(before);
    });

    it('draws no step card again when the host passes the same steps in a new relay', () => {
        const data = relay();
        const { rerender } = render(<HandoffRelay relay={data} now={T0 + 470_000} />);
        const before = vi.mocked(statusAccentClass).mock.calls.length;

        rerender(<HandoffRelay relay={{ ...data, steps: [...data.steps] }} now={T0 + 470_000} />);

        expect(vi.mocked(statusAccentClass).mock.calls.length).toBe(before);
    });
});
