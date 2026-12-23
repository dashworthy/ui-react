import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunLane, RunPart, RunStatus } from '../../lib/runs/types';
import { RunLanes } from './lanes';

/*
 | How much one tick of the clock costs (code L4, sec L2). A block draws
 | its status's icon and writes its times each time it renders, so the
 | calls to `statusIcon` and `formatClockRange` count the blocks a tick
 | draws again: only the live ones should be.
 */
const calls = vi.hoisted(() => ({ icon: 0, range: 0, lanes: 0 }));

/* A lane's row names its lane as it renders: the calls to `nodeName` with a lane count the rows a tick draws again. */
vi.mock('../../lib/runs/text', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/runs/text')>();

    return {
        ...actual,
        nodeName: (node: Parameters<typeof actual.nodeName>[0]) => {
            if (typeof node === 'object' && node !== null && 'blocks' in node) {
                calls.lanes += 1;
            }

            return actual.nodeName(node);
        },
    };
});

vi.mock('../../lib/runs/status', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/runs/status')>();

    return {
        ...actual,
        statusIcon: (status: RunStatus) => {
            calls.icon += 1;

            return actual.statusIcon(status);
        },
    };
});

vi.mock('../../lib/runs/format', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/runs/format')>();

    return {
        ...actual,
        formatClockRange: (...args: Parameters<typeof actual.formatClockRange>) => {
            calls.range += 1;

            return actual.formatClockRange(...args);
        },
    };
});

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const SECOND = 1_000;
const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();
const block = (id: string, status: RunStatus, start: number, end?: number): RunPart => ({
    id,
    name: id,
    status,
    start: at(start),
    end: end === undefined ? undefined : at(end),
});

afterEach(() => {
    vi.useRealTimers();
    calls.icon = 0;
    calls.range = 0;
    calls.lanes = 0;
});

describe('RunLanes on a tick of the clock', () => {
    it('draws again only the live blocks, and writes again only their times', () => {
        vi.useFakeTimers({ now: T0 + 60 * SECOND });

        const lanes: RunLane[] = [
            { id: 'a', name: 'a', blocks: [block('x', 'done', 0, 10), block('y', 'done', 10, 20)] },
            { id: 'b', name: 'b', blocks: [block('z', 'running', 20)] },
        ];

        render(<RunLanes lanes={lanes} timeZone="UTC" />);

        const before = { ...calls };

        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        // One live block: one icon and one time written again (the summary's counts do not change).
        expect(calls.icon - before.icon).toBe(1);
        expect(calls.range - before.range).toBeLessThanOrEqual(1);
    });

    it('draws again none of 1,000 ended blocks beside one live block', () => {
        vi.useFakeTimers({ now: T0 + 3_000 * SECOND });

        const lanes: RunLane[] = [
            { id: 'a', name: 'a', blocks: Array.from({ length: 1_000 }, (_, index) => block(`b${index}`, 'done', index * 2, index * 2 + 1)) },
            { id: 'b', name: 'b', blocks: [block('live', 'running', 2_000)] },
        ];

        render(<RunLanes lanes={lanes} timeZone="UTC" />);

        const before = { ...calls };

        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(calls.icon - before.icon).toBe(1);
    });
});

describe('RunLanes lanes on a tick of the clock', () => {
    /* rv-rr L3: a tick redraws only what moves: the lane with a live block, not the 99 without. */
    it('draws again only the lane with a live block', () => {
        vi.useFakeTimers({ now: T0 + 600 * SECOND });

        const lanes: RunLane[] = Array.from({ length: 100 }, (_, index) => ({
            id: `l${index}`,
            name: `l${index}`,
            blocks: [index === 0 ? block('live', 'running', 0) : block(`b${index}`, 'done', index, index + 1)],
        }));

        render(<RunLanes lanes={lanes} timeZone="UTC" />);

        const perRow = calls.lanes / 100;
        const before = calls.lanes;

        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(perRow).toBeGreaterThan(0);
        expect((calls.lanes - before) / perRow).toBeLessThanOrEqual(1);
    });
});
