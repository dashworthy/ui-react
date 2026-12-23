import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { RunStatus, RunTimelineStep } from '../../lib/runs/types';
import { RunTimeline } from './run-timeline';

/*
 | A run's JSON is a host's, and may nest as deep as the host sends it. The
 | timeline indexes it once per run, with no recursion over it, opens a
 | branch by itself only eight levels down, and past 64 levels draws a
 | branch folded, one level at a time.
 */

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const node = (id: string, status: RunStatus, extra: Partial<RunTimelineStep> = {}): RunTimelineStep => ({
    id,
    name: id,
    status,
    ...extra,
});

/** A run whose one step holds a chain `depth` deep: n1 holds n2, and so on, every level started; running ones run to now. */
function chain(depth: number, status: 'done' | 'running'): RunTimelineStep {
    let current = node(`n${depth}`, status, { start: at(depth), end: status === 'done' ? at(depth + 1) : null });

    for (let level = depth - 1; level >= 1; level -= 1) {
        current = node(`n${level}`, status, {
            start: at(level),
            end: status === 'done' ? at(depth + 1) : null,
            children: [current],
        });
    }

    return node('run', status, { start: at(0), end: status === 'done' ? at(depth + 1) : null, children: [current] });
}

/** A step whose earlier attempts nest `depth` deep: in each attempt itself, or in a sub-step of each. */
function attemptsNested(depth: number, through: 'attempt' | 'sub-step'): RunTimelineStep {
    let current = node(`a${depth}`, 'failed', { start: at(0), end: at(1), attempt: 1 });

    for (let level = depth - 1; level >= 1; level -= 1) {
        const held = { earlierAttempts: [current] };

        current =
            through === 'attempt'
                ? node(`a${level}`, 'failed', { start: at(0), end: at(1), attempt: 1, ...held })
                : node(`a${level}`, 'failed', {
                      start: at(0),
                      end: at(1),
                      attempt: 1,
                      children: [node(`a${level}/part`, 'failed', { start: at(0), end: at(1), ...held })],
                  });
    }

    return node('run', 'running', {
        start: at(0),
        children: [node('build', 'running', { start: at(2), attempt: 2, earlierAttempts: [current] })],
    });
}

const queryStep = (id: string) => document.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(id)}"]`);

describe('RunTimeline on deep runs', () => {
    it.each(['done', 'running'] as const)('draws a %s chain 10,000 deep', (status) => {
        expect(() => render(<RunTimeline run={chain(10_000, status)} now={T0 + 20_000_000} />)).not.toThrow();
        expect(queryStep('n1')).not.toBeNull();
    });

    /* A live chain opens by itself, but only eight levels down: the ninth step shows, and nothing under it. */
    it('opens a live chain by itself only eight levels down', () => {
        render(<RunTimeline run={chain(200, 'running')} now={T0 + 20_000_000} />);

        expect(queryStep('n9')).not.toBeNull();
        expect(queryStep('n10')).toBeNull();
    });

    it.each(['attempt', 'sub-step'] as const)('draws a step whose earlier attempts nest 10,000 deep, each in the %s before', (through) => {
        expect(() => render(<RunTimeline run={attemptsNested(10_000, through)} now={T0 + 20_000} />)).not.toThrow();
        expect(queryStep('build')).not.toBeNull();
    });

    /*
     | Past 64 levels a branch the app asks to open still starts folded: a
     | stub says how much is nested in it, and opens one level at a time.
     */
    it('folds what is past 64 levels into a stub that opens one level at a time', async () => {
        const run = chain(100, 'done');
        const ids = Array.from({ length: 100 }, (_, index) => `n${index + 1}`);

        render(<RunTimeline run={run} now={T0 + 20_000_000} defaultExpanded={ids} />);

        expect(queryStep('n64')).not.toBeNull();
        expect(queryStep('n65')).toBeNull();

        const stub = within(queryStep('n64')!).getByRole('button', { name: '36 more nested under n64' });

        expect(stub).toHaveAttribute('aria-expanded', 'false');

        await userEvent.click(stub);

        expect(queryStep('n65')).not.toBeNull();
        expect(queryStep('n66')).toBeNull();
        expect(within(queryStep('n65')!).getByRole('button', { name: '35 more nested under n65' })).toHaveAttribute(
            'aria-expanded',
            'false',
        );
    });

    /*
     | A tick writes again only the times shown, whatever is nested out of
     | sight: one at depth 2,000 takes about what one at depth 500 does.
     */
    it('takes about as long to tick a live chain 2,000 deep as one 500 deep', () => {
        const tick = (depth: number) => {
            const run = chain(depth, 'running');
            const { rerender, unmount } = render(<RunTimeline run={run} now={T0 + 10_000_000} />);
            let best = Number.POSITIVE_INFINITY;

            for (let second = 1; second <= 5; second += 1) {
                const started = performance.now();

                act(() => rerender(<RunTimeline run={run} now={T0 + 10_000_000 + second * 1_000} />));
                best = Math.min(best, performance.now() - started);
            }

            unmount();

            return best;
        };
        const [t500, t2000] = [tick(500), tick(2_000)];

        console.info(`timeline tick: chain 500 ${t500.toFixed(2)} ms, 2000 ${t2000.toFixed(2)} ms`);
        expect(t2000).toBeLessThan(Math.max(t500, 2) * 5);
        expect(screen.queryByRole('list')).toBeNull();
    });
});
