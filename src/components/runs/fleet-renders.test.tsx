import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { RunFleet } from './fleet';

/*
 | How much a tick of the clock, and an update of one run, cost. A card
 | names its run each time it draws, and a time writes its length each time
 | it draws, so the calls to `nodeName` with a run count the cards drawn
 | again, and those to `formatDuration` the times written again.
 */
const calls = vi.hoisted(() => ({ cards: 0, times: 0 }));

vi.mock('../../lib/runs/text', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/runs/text')>();

    return {
        ...actual,
        nodeName: (node: Parameters<typeof actual.nodeName>[0]) => {
            if (typeof node === 'object' && node !== null && 'caption' in node && (node as { caption?: unknown }).caption === 'run') {
                calls.cards += 1;
            }

            return actual.nodeName(node);
        },
    };
});

vi.mock('../../lib/runs/format', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/runs/format')>();

    return {
        ...actual,
        formatDuration: (ms: number) => {
            calls.times += 1;

            return actual.formatDuration(ms);
        },
    };
});

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const SECOND = 1_000;
const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();
const run = (id: string, status: RunStatus, start: number, end?: number): RunNode => ({
    id,
    name: id,
    caption: 'run',
    status,
    start: at(start),
    end: end === undefined ? undefined : at(end),
    children: [{ id: `${id}-stage`, name: 'Stage', status, start: at(start), end: end === undefined ? undefined : at(end) }],
});

afterEach(() => {
    vi.useRealTimers();
    calls.cards = 0;
    calls.times = 0;
});

describe('RunFleet on a tick of the clock', () => {
    it('draws again no card of 1,000 ended runs beside a live one, and writes again only the live run’s time', () => {
        vi.useFakeTimers({ now: T0 });

        const runs = [...Array.from({ length: 1_000 }, (_, index) => run(`r${index}`, 'done', -900, -800)), run('live', 'running', -60)];

        render(<RunFleet runs={runs} />);

        const before = { ...calls };

        expect(before.cards).toBeGreaterThanOrEqual(1_001);

        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(calls.cards - before.cards).toBe(0);
        expect(calls.times - before.times).toBe(1);
    });
});

describe('RunFleet on an update of one run', () => {
    it('draws again only the card of the run that changed, when the host passes the others as they were', () => {
        const runs = Array.from({ length: 200 }, (_, index) => run(`r${index}`, 'done', -900, -800));
        const { rerender } = render(<RunFleet runs={runs} now={T0} />);
        const before = calls.cards;

        rerender(<RunFleet runs={runs.map((one, index) => (index === 7 ? { ...one, status: 'failed' as const } : one))} now={T0} />);

        expect(calls.cards - before).toBe(1);
    });
});
