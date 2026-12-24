import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { STEP_BUDGET } from '../../lib/runs/run-timeline';
import type { RunStatus, RunTimelineStep } from '../../lib/runs/types';
import { cpuMs } from '../../test-timing';
import { RunTimeline } from './run-timeline';
import { CARD_BUDGET } from './run-tree';

/*
 | A run's JSON is a host's, and may nest as deep or spread as wide as the
 | host sends it. The timeline indexes it once per run, with no recursion
 | over it, opens a branch by itself only eight levels down, never draws
 | more than 64 levels under the step it is drawn from, opening a deeper
 | branch from there instead, and draws at most 2,000 steps at a time.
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

/** The ids of the steps directly in `list`, in order. */
const idsIn = (list: HTMLElement) =>
    [...list.querySelectorAll<HTMLElement>(':scope > li')].map((item) => item.dataset.stepId);

/** How many levels of steps are drawn, the deepest step's. */
function deepestLevel(): number {
    let deepest = 0;

    for (const item of document.querySelectorAll<HTMLElement>('[data-step-id]')) {
        let level = 0;

        for (let at: HTMLElement | null = item; at !== null; at = at.parentElement?.closest<HTMLElement>('[data-step-id]') ?? null) {
            level += 1;
        }

        deepest = Math.max(deepest, level);
    }

    return deepest;
}

/** `count` running steps, the run's own, none with steps under it. */
const wide = (count: number) =>
    node('run', 'running', { start: at(0), children: Array.from({ length: count }, (_, index) => node(`s${index}`, 'running', { start: at(1) })) });

/** One step with `count` earlier attempts, all failed. */
const manyAttempts = (count: number) =>
    node('run', 'running', {
        start: at(0),
        children: [
            node('build', 'running', {
                start: at(2),
                attempt: count + 1,
                earlierAttempts: Array.from({ length: count }, (_, index) =>
                    node(`build#${index + 1}`, 'failed', { start: at(0), end: at(1), attempt: index + 1 }),
                ),
            }),
        ],
    });

const drawn = () => document.querySelectorAll('[data-step-id]').length;

/* By selector, then by role within: a role query over 2,000 steps takes jsdom many seconds. */
const moreSteps = () => document.querySelector<HTMLElement>('[data-part="more-steps"]');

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
     | Past 64 levels a branch the app asks to open never opens in place: it
     | offers to open from there, as the run tree does, and the timeline is
     | then drawn from that step, under the levels above it.
     */
    it('opens what is past 64 levels from there, under the levels above it, and goes back up', async () => {
        const run = chain(100, 'done');
        const ids = Array.from({ length: 100 }, (_, index) => `n${index + 1}`);

        render(<RunTimeline run={run} now={T0 + 20_000_000} defaultExpanded={ids} />);

        expect(queryStep('n64')).not.toBeNull();
        expect(queryStep('n65')).toBeNull();

        const deep = within(queryStep('n64')!).getByRole('button', { name: 'Open from n64, 36 more nested' });

        expect(deep).not.toHaveAttribute('aria-expanded');
        expect(deep).toHaveAttribute('data-opens-from', 'true');
        expect(deep).toHaveTextContent('Open from here · 36 more');
        expect(deep).toHaveAttribute('title', 'Open from \u2068n64\u2069, 36 more nested');

        await userEvent.click(deep);

        expect(idsIn(screen.getByRole('list', { name: 'run' }))).toEqual(['n64']);
        expect(queryStep('n64')).toHaveFocus();
        expect(queryStep('n65')).not.toBeNull();
        expect(queryStep('n63')).toBeNull();

        const levels = screen.getByRole('navigation', { name: 'Levels above n64' });

        expect(levels).toHaveTextContent('Back to the top60 more levelsn61n62n63');

        await userEvent.click(within(levels).getByRole('button', { name: 'n62' }));

        expect(idsIn(screen.getByRole('list', { name: 'run' }))).toEqual(['n62']);
        expect(queryStep('n62')).toHaveFocus();
        expect(screen.getByRole('navigation', { name: 'Levels above n62' })).toHaveTextContent('Back to the top58 more levelsn59n60n61');

        await userEvent.click(screen.getByRole('button', { name: 'Back to the top' }));

        expect(idsIn(screen.getByRole('list', { name: 'run' }))).toEqual(['n1']);
        expect(queryStep('n1')).toHaveFocus();
        expect(screen.queryByRole('navigation')).toBeNull();
        expect(queryStep('n64')).not.toBeNull();
        expect(queryStep('n65')).toBeNull();
    });

    it('opens from there a step past 64 levels whose earlier attempts are all it holds', async () => {
        const run = chain(70, 'done');
        let n64 = run.children![0];

        for (let level = 1; level < 64; level += 1) {
            n64 = n64.children![0];
        }

        Object.assign(n64, { children: undefined, attempt: 2, earlierAttempts: [node('n64#1', 'failed', { start: at(0), end: at(1), attempt: 1 })] });

        const ids = Array.from({ length: 63 }, (_, index) => `n${index + 1}`);

        render(<RunTimeline run={run} now={T0 + 20_000_000} defaultExpanded={ids} />);

        expect(within(queryStep('n64')!).queryByRole('button', { name: /earlier attempt/ })).toBeNull();

        await userEvent.click(within(queryStep('n64')!).getByRole('button', { name: 'Open from n64, 1 more nested' }));

        expect(queryStep('n64#1')).not.toBeNull();
        expect(within(queryStep('n64')!).getByRole('button', { name: '1 earlier attempt of n64' })).toHaveAttribute('aria-expanded', 'true');
    });

    it('never draws more than 64 levels, however far a deep branch is opened, in place and from there', () => {
        const ids = Array.from({ length: 300 }, (_, index) => `n${index + 1}`);
        const firstClosed = () => document.querySelector<HTMLElement>('[data-part="disclosure"][aria-expanded="false"]');

        const deep = () => document.querySelector<HTMLElement>('[data-opens-from]')!;

        render(<RunTimeline run={chain(300, 'done')} now={T0 + 20_000_000} defaultExpanded={ids} />);

        // Each press in place draws the next closed level, so the presses are what this test costs.
        // They are made from n64 only; from n127, the timeline is opened from there with no presses.
        fireEvent.click(deep());

        expect(idsIn(screen.getByRole('list', { name: 'run' }))).toEqual(['n64']);

        // Each press draws the next level, and at most 64 are drawn, so 64 presses are more than enough:
        // a closed level left after them is one that pressing does not open, which would loop forever.
        for (let press = 0; press < 64 && firstClosed() !== null; press += 1) {
            fireEvent.click(firstClosed()!);
            expect(deepestLevel()).toBeLessThanOrEqual(64);
        }

        expect(firstClosed()).toBeNull();
        expect(deepestLevel()).toBe(64);

        fireEvent.click(deep());

        expect(idsIn(screen.getByRole('list', { name: 'run' }))).toEqual(['n127']);
        expect(deepestLevel()).toBeLessThanOrEqual(64);
    });

    /*
     | The security review's case: steps that each opened by themselves come
     | back nested as one chain, in an update to the same run. Only 64
     | levels are drawn, and a step that opened by itself and is now past
     | 64 levels is closed, opened from there or not.
     */
    it('draws at most 64 levels when an update nests steps that opened by themselves as one chain', async () => {
        const count = 1_500;
        const ids = Array.from({ length: count }, (_, index) => `s${index}`);
        const flat = node('R', 'running', {
            start: at(0),
            children: ids.map((id) => node(id, 'running', { start: at(1), children: [node(`${id}/leaf`, 'running', { start: at(1) })] })),
        });
        let nested = node(`s${count - 1}/leaf`, 'running', { start: at(1) });

        for (let position = count - 1; position >= 0; position -= 1) {
            nested = node(ids[position], 'running', { start: at(1), children: [nested] });
        }

        const { rerender } = render(<RunTimeline run={flat} now={T0 + 5_000} />);

        expect(() => rerender(<RunTimeline run={node('R', 'running', { start: at(0), children: [nested] })} now={T0 + 5_000} />)).not.toThrow();
        expect(queryStep('s63')).not.toBeNull();
        expect(queryStep('s64')).toBeNull();
        expect(deepestLevel()).toBe(64);

        await userEvent.click(within(queryStep('s63')!).getByRole('button', { name: /^Open from s63, / }));

        expect(queryStep('s64')).not.toBeNull();
        expect(queryStep('s65')).toBeNull();
    });

    /*
     | A tick writes again only the times shown, whatever is nested out of
     | sight: one at depth 2,000 takes about what one at depth 500 does. A
     | ratio cannot see a cost both depths share, such as drawing every shown
     | step again on each tick (about 10 ms, against 0.5 to 0.7 ms measured
     | on a busy machine), so a tick also takes under 5 ms of CPU time.
     */
    it('takes about as long to tick a live chain 2,000 deep as one 500 deep, and under 5 ms of CPU time', () => {
        const tick = (depth: number) => {
            const run = chain(depth, 'running');
            const { rerender, unmount } = render(<RunTimeline run={run} now={T0 + 10_000_000} />);
            let best = Number.POSITIVE_INFINITY;

            for (let second = 1; second <= 5; second += 1) {
                best = Math.min(
                    best,
                    cpuMs(() => {
                        act(() => rerender(<RunTimeline run={run} now={T0 + 10_000_000 + second * 1_000} />));
                    }),
                );
            }

            unmount();

            return best;
        };
        const [t500, t2000] = [tick(500), tick(2_000)];

        console.info(`timeline tick, in CPU time: chain 500 ${t500.toFixed(2)} ms, 2000 ${t2000.toFixed(2)} ms`);
        expect(t2000).toBeLessThan(Math.max(t500, 2) * 5);
        expect(t2000).toBeLessThan(5);
        expect(screen.queryByRole('list')).toBeNull();
    });
});

/*
 | Each test here draws 2,000 steps, which jsdom takes several seconds to
 | do. The browser's timings are in the PR.
 */
describe('RunTimeline on wide runs', () => {
    it('draws as many steps at a time as the run tree draws cards', () => {
        expect(STEP_BUDGET).toBe(CARD_BUDGET);
    });

    it.each([2_001, 30_000])('draws at most 2,000 of %i steps, and offers the rest', (count) => {
        render(<RunTimeline run={wide(count)} now={T0 + 5_000} />);

        expect(drawn()).toBe(2_000);

        const more = moreSteps()!;

        expect(more).toHaveTextContent(`${count - 2_000} more ${count - 2_000 === 1 ? 'step' : 'steps'} not drawn`);
        expect(within(more).getByRole('button', { name: `Show ${Math.min(count - 2_000, 2_000)} more of the run’s steps` })).toBeInTheDocument();
    });

    it('draws the next steps on a press, up to 2,000 more', async () => {
        render(<RunTimeline run={wide(2_001)} now={T0 + 5_000} />);

        await userEvent.click(within(moreSteps()!).getByRole('button', { name: 'Show 1 more of the run’s steps' }));

        expect(drawn()).toBe(2_001);
        expect(moreSteps()).toBeNull();
    });

    it.each([2_001, 50_000])('draws at most 2,000 steps when %i earlier attempts are opened', async (count) => {
        render(<RunTimeline run={manyAttempts(count)} now={T0 + 5_000} />);

        await userEvent.click(screen.getByRole('button', { name: `${count} earlier attempts of build` }));

        expect(drawn()).toBe(2_000);
        expect(moreSteps()!.closest('[data-step-id]')).toBe(queryStep('build'));
        expect(within(moreSteps()!).getByRole('button', { name: /^Show \d+ more of the earlier attempts of build$/ })).toBeInTheDocument();
    });

    /* Once 2,000 are drawn, a branch that would open by itself is drawn folded, with its count. */
    it('folds a branch past the 2,000th step, with its count, and draws it on a press', async () => {
        const late = node('late', 'running', { start: at(2), children: [node('late/a', 'running', { start: at(2) }), node('late/b', 'running', { start: at(2) })] });
        const run = { ...wide(1_999), children: [...wide(1_999).children!, late] };

        render(<RunTimeline run={run} now={T0 + 5_000} />);

        const folded = within(queryStep('late')!).getByRole('button', { name: '2 sub-steps of late, most urgent: Running' });

        expect(drawn()).toBe(2_000);
        expect(folded).toHaveAttribute('aria-expanded', 'false');

        await userEvent.click(folded);

        expect(queryStep('late/a')).not.toBeNull();
        expect(queryStep('late/b')).not.toBeNull();
        expect(within(queryStep('late')!).getByRole('button', { name: '2 sub-steps of late' })).toHaveAttribute('aria-expanded', 'true');
    });
});
