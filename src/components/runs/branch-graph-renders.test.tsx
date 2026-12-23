import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { BranchGraph } from './branch-graph';

/*
 | How much one tick of the clock costs. An item draws its status's icon and
 | writes its times each time it renders, so the calls to `statusIcon` and
 | `formatClockRange` count the items a tick draws again: only the live
 | ones should be.
 */
const calls = vi.hoisted(() => ({ icon: 0, range: 0, lines: 0 }));

/* A line names its own classes as it renders: the calls to `cn` with a line's classes count the lines a tick draws again. */
vi.mock('../../lib/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/utils')>();

    return {
        ...actual,
        cn: (...inputs: Parameters<typeof actual.cn>) => {
            if (inputs.some((input) => typeof input === 'string' && /^(?:h-0 border-t-2|w-0 border-l-2) /.test(input))) {
                calls.lines += 1;
            }

            return actual.cn(...inputs);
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
const node = (id: string, status: RunStatus, start: number, end?: number, extra: Partial<RunNode> = {}): RunNode => ({
    id,
    name: id,
    status,
    start: at(start),
    end: end === undefined ? undefined : at(end),
    ...extra,
});

afterEach(() => {
    vi.useRealTimers();
    calls.icon = 0;
    calls.range = 0;
    calls.lines = 0;
});

describe('BranchGraph on a tick of the clock', () => {
    it('draws again only the live items: the live step, its fork, its branch and the run', () => {
        vi.useFakeTimers({ now: T0 + 60 * SECOND });

        const run = node('run', 'running', 0, undefined, {
            children: [
                node('a', 'done', 0, 10),
                node('fork', 'running', 10, undefined, { parallel: true, children: [node('b', 'done', 10, 20), node('c', 'running', 10)] }),
            ],
        });

        render(<BranchGraph run={run} timeZone="UTC" />);

        const before = calls.icon;

        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        // The run (a bracket), the fork and the live branch: three icons drawn again; the summary's counts do not change.
        expect(calls.icon - before).toBe(3);
    });

    it('draws again only the lines that grow into now: the run’s and the live branch’s', () => {
        vi.useFakeTimers({ now: T0 + 60 * SECOND });

        const run = node('run', 'running', 0, undefined, {
            children: [
                node('a', 'done', 0, 10),
                node('fork', 'running', 10, undefined, { parallel: true, children: [node('b', 'done', 10, 20), node('c', 'running', 15)] }),
            ],
        });

        render(<BranchGraph run={run} timeZone="UTC" />);

        // The run's line; b's line, fork and join; c's lead, line and fork.
        expect(calls.lines).toBe(7);

        const before = calls.lines;

        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(calls.lines - before).toBe(2);
    });

    it('draws again none of 1,000 ended steps beside one live step', () => {
        vi.useFakeTimers({ now: T0 + 3_000 * SECOND });

        const run = node('run', 'running', 0, undefined, {
            parallel: true,
            children: [
                node('done', 'done', 0, 2_000, { children: Array.from({ length: 1_000 }, (_, index) => node(`s${index}`, 'done', index * 2, index * 2 + 1)) }),
                node('live', 'running', 2_000),
            ],
        });

        render(<BranchGraph run={run} timeZone="UTC" />);

        const before = { ...calls };

        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        // The run (a fork) and the live step.
        expect(calls.icon - before.icon).toBe(2);
        expect(calls.range - before.range).toBeLessThanOrEqual(2);
    });
});
