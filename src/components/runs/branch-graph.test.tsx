import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { inShadow } from '../../test-shadow';
import { BranchGraph } from './branch-graph';
import { fanOutRun, releaseRun } from './branch-graph-fixtures';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const SECOND = 1_000;
const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();

const node = (id: string, status: RunStatus, start?: number, end?: number, extra: Partial<RunNode> = {}): RunNode => ({
    id,
    name: id,
    status,
    start: start === undefined ? undefined : at(start),
    end: end === undefined ? undefined : at(end),
    ...extra,
});

const fork = (id: string, status: RunStatus, start: number, end: number | undefined, ...children: RunNode[]): RunNode =>
    node(id, status, start, end, { parallel: true, children });

const group = (id: string, status: RunStatus, start: number, end: number | undefined, ...children: RunNode[]): RunNode =>
    node(id, status, start, end, { children });

/** The release run, seven minutes in, its now fixed at T0. */
const release = () => releaseRun(T0);

/** The item whose id is `id`. */
const itemOf = (id: string) => document.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`)!;

/** The list of the track named `name`. */
const trackOf = (name: string) => screen.getByRole('list', { name });

/** The ids of a track's items, in order. */
const itemIds = (name: string) =>
    within(trackOf(name))
        .getAllByRole('listitem')
        .map((item) => item.dataset.itemId);

/*
 | Where an item or a line sits, in percent of the window, from its own
 | variables and the body's: the graph places them by time through CSS
 | variables, so a tick changes only the body's.
 */
const read = (from: HTMLElement, name: string) => Number(from.style.getPropertyValue(name));
const bodyOf = () => document.querySelector<HTMLElement>('[data-slot="branch-graph-body"]')!;
const placeOf = (element: HTMLElement) => {
    const body = bodyOf();
    const [from, span] = [read(body, '--graph-from'), read(body, '--graph-span')];
    const [start, end] = [Math.max(read(element, '--at-start'), from), Math.min(read(element, '--at-end'), from + span)];

    return { left: ((start - from) / span) * 100, width: ((end - start) / span) * 100 };
};

/** The lines of the track whose owner is `owner`, by part. */
const linesOf = (owner: string, part: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-part="${part}"][data-track="${CSS.escape(owner)}"]`)];

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('BranchGraph layout', () => {
    it('lists each track’s items in order: the run’s, and each branch named with its place in its fork', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        expect(itemIds('Release notes for 4.2')).toEqual(['run-81', 'plan', 'draft', 'verify', 'fix', 'checks', 'sign-off']);
        expect(itemIds('Spelling, branch 1 of 3 of Verify')).toEqual(['spelling']);
        expect(itemIds('Style, branch 3 of 3 of Verify')).toEqual(['style', 'tone', 'length']);
        expect(itemIds('Preview, branch 3 of 3 of Checks')).toEqual(['preview']);
    });

    it('draws a step as a block, a parallel stage as a fork, and a group as a bracket', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        expect(['plan', 'verify', 'style', 'run-81'].map((id) => itemOf(id).dataset.kind)).toEqual(['step', 'fork', 'group', 'group']);
    });

    it('places each item by its time across the whole run', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        // The run is 420 s long, from -420 to now.
        const plan = placeOf(itemOf('plan'));
        const verify = placeOf(itemOf('verify'));

        expect(plan.left).toBeCloseTo(0, 5);
        expect(plan.width).toBeCloseTo((60 / 420) * 100, 5);
        expect(verify.left).toBeCloseTo((180 / 420) * 100, 5);
        expect(verify.width).toBeCloseTo((80 / 420) * 100, 5);
    });

    it('puts each branch on a lane below its fork’s, and takes a lane back once its branch has joined', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        const lane = (id: string) => Number(itemOf(id).dataset.lane);

        expect(['plan', 'verify', 'spelling', 'links', 'style', 'tone', 'unit', 'build', 'preview'].map(lane)).toEqual([0, 0, 1, 2, 3, 3, 1, 2, 3]);
        expect(document.querySelectorAll('[data-part="lane"]')).toHaveLength(4);
    });

    it('draws a lane lower than the one above it, with room for its brackets', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        const top = (id: string) => Number.parseFloat(itemOf(id).style.top);

        expect(top('spelling')).toBeGreaterThan(top('plan'));
        expect(top('links')).toBeGreaterThan(top('spelling'));
        // The style branch's bracket sits over its steps, on their lane.
        expect(top('style')).toBeLessThan(top('tone'));
        expect(top('style')).toBeGreaterThan(top('links'));
    });

    it('draws a fork line from the parent’s lane to each branch, and a join line back once the branch has ended', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        const [forkLine] = linesOf('links', 'fork-line');
        const [joinLine] = linesOf('links', 'join-line');

        expect(placeOf(forkLine).left).toBeCloseTo((180 / 420) * 100, 5);
        expect(placeOf(joinLine).left).toBeCloseTo((260 / 420) * 100, 5);
        expect(linesOf('unit', 'fork-line')).toHaveLength(1);
        expect(linesOf('unit', 'join-line')).toHaveLength(0);
    });

    it('forks a branch off its parent’s lane where the branch starts, inside its fork’s time', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        // The checks fork at -100 s; the preview starts 5 s into it.
        expect(placeOf(linesOf('unit', 'fork-line')[0]).left).toBeCloseTo((320 / 420) * 100, 5);
        expect(placeOf(linesOf('preview', 'fork-line')[0]).left).toBeCloseTo((325 / 420) * 100, 5);
    });

    it('draws a line along each track, from its start to its end, or to now while it is live', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        const [trunk] = linesOf('run-81', 'track-line');
        const [unit] = linesOf('unit', 'track-line');

        expect(placeOf(trunk)).toEqual({ left: 0, width: 100 });
        expect(placeOf(unit).left).toBeCloseTo((320 / 420) * 100, 5);
        expect(placeOf(unit).left + placeOf(unit).width).toBeCloseTo(100, 5);
    });

    it('draws a step’s tint over the page’s colour, so the lines under it do not show through', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        for (const id of ['links', 'unit', 'preview', 'plan']) {
            expect(itemOf(id)).toHaveClass('bg-background');
            expect(itemOf(id).querySelector('[data-part="fill"]')!.className).toMatch(/\bbg-(?:destructive\/10|info\/10|warning\/20|card)\b/);
        }
    });

    it('writes no axis time where its label would be cut at either edge', () => {
        // Two minutes on the minute: the axis has ticks at both ends.
        render(<BranchGraph run={group('run', 'done', 0, 120, node('a', 'done', 0, 120))} now={T0 + 300 * SECOND} timeZone="UTC" />);

        const lefts = [...document.querySelectorAll<HTMLElement>('[data-part="tick"]')].map((tick) => Number.parseFloat(tick.style.left));

        expect(lefts.length).toBeGreaterThan(0);
        // Before the graph is measured, a label keeps 6% of the width from each edge.
        expect(lefts.every((left) => left >= 6 && left <= 94)).toBe(true);
    });

    it('lists a step not yet started for a screen reader, and does not draw it', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        expect(itemOf('sign-off').dataset.drawn).toBe('false');
        expect(itemOf('sign-off')).toHaveClass('sr-only');
        expect(itemOf('sign-off')).toHaveTextContent('Sign-off. Not started.');
    });

    it(`lists a group nested past the bracket rows, and draws its steps`, () => {
        const run = group('run', 'done', 0, 40, group('g1', 'done', 0, 40, group('g2', 'done', 0, 40, group('g3', 'done', 0, 40, node('leaf', 'done', 0, 40)))));

        render(<BranchGraph run={run} now={T0} timeZone="UTC" />);

        expect(itemOf('g2').dataset.drawn).toBe('true');
        expect(itemOf('g3').dataset.drawn).toBe('false');
        expect(itemOf('leaf').dataset.drawn).toBe('true');
    });

    it('sums the run up over the graph: its forks and branches, and what is running, needs a person and failed, as the run model counts them', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        const summary = document.querySelector<HTMLElement>('[data-slot="branch-graph-summary"]')!;

        // A fork failed because a branch failed is one failure, and a fork running because a branch runs is one thing running.
        expect(summary).toHaveTextContent('2 forks, 6 branches');
        expect(within(summary).getByText('1 running')).toBeInTheDocument();
        expect(within(summary).getByText('1 needs you')).toBeInTheDocument();
        expect(within(summary).getByText('1 failed')).toBeInTheDocument();
        expect(within(summary).getByRole('status')).toBeInTheDocument();
    });

    it('says when there is nothing to draw', () => {
        const { rerender } = render(<BranchGraph run={null as unknown as RunNode} now={T0} />);

        expect(screen.getByText('Nothing to draw yet.')).toBeInTheDocument();

        rerender(<BranchGraph run={node('run', 'not-started')} now={T0} />);

        expect(screen.getByText('Nothing has started yet.')).toBeInTheDocument();
    });

    it('scrolls sideways in its own box, so a phone’s page does not', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        const scroller = document.querySelector<HTMLElement>('[data-slot="branch-graph-scroller"]')!;

        expect(scroller).toHaveClass('overflow-x-auto');
        expect(scroller.firstElementChild).toHaveClass('min-w-[36rem]');
        expect(document.querySelector('[data-slot="branch-graph"]')).toHaveClass('min-w-0');
    });

    it('draws in an open shadow root', () => {
        const { host, mount } = inShadow();

        try {
            render(<BranchGraph run={release()} now={T0} timeZone="UTC" />, { container: mount });

            expect(mount.querySelector('[data-item-id="links"]')).not.toBeNull();
            expect(mount.querySelectorAll('[data-part="fork-line"]')).toHaveLength(6);
        } finally {
            host.remove();
        }
    });
});

describe('BranchGraph words', () => {
    const words = (id: string) => itemOf(id).querySelector('.sr-only')?.textContent ?? itemOf(id).textContent;

    it('says each step’s status, its times and its length', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        expect(words('plan')).toBe('. Done. From 1:53:00 PM to 1:54:00 PM, 1m 00s.');
    });

    it('says a fork’s branches and a group’s steps', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        expect(words('verify')).toContain('Parallel, 3 branches. Failed.');
        expect(words('style')).toContain('Group of 2 steps. Done.');
    });

    it('says which branch of which fork a branch is, and when it joined back', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        expect(words('links')).toContain('Branch 2 of 3 of Verify, joined back at 1:57:20 PM.');
        expect(words('unit')).toContain('Branch 1 of 3 of Checks, not back yet.');
    });

    it('says a live step is still going, its visit, its activity, and what it asks or why it failed', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        expect(words('unit')).toContain('Running. From 1:58:20 PM, still going, 1m 40s. Running 412 tests.');
        expect(words('fix')).toContain('Visit 2.');
        expect(words('preview')).toContain('Needs you.');
        expect(words('preview')).toContain('Asks: Is the preview right?');
        expect(words('links')).toContain('Why: 3 links answered 404.');
    });

    it('gives a name the whole of it in a tooltip, the host’s text set apart', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        const title = itemOf('links').querySelector('[title]')!.getAttribute('title')!;

        expect(title.startsWith('\u2068Links\u2069. Failed.')).toBe(true);
        expect(title).toContain('Why: \u20683 links answered 404.\u2069');
    });

    it('keeps the bidirectional controls out of labels and words, and isolates the names it shows', () => {
        const run = fork('run', 'done', 0, 10, node('a', 'done', 0, 10, { name: 'evil\u202Eeman' }));

        render(<BranchGraph run={run} now={T0} timeZone="UTC" />);

        expect(screen.getByRole('list', { name: 'evileman, branch 1 of 1 of run' })).toBeInTheDocument();
        expect(words('a')).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
        expect(itemOf('a').querySelector('[data-part="name"] [dir="auto"]')).toHaveTextContent('evil\u202Eeman');
    });

    it('draws a name that is not text as the run model does: a number as itself, anything else by the node’s id', () => {
        const run = group('run', 'done', 0, 10, node('a', 'done', 0, 5, { name: 42 as unknown as string }), node('b', 'done', 5, 10, { name: { x: 1 } as unknown as string, activity: 7 as unknown as string }));

        render(<BranchGraph run={run} now={T0} timeZone="UTC" />);

        expect(itemOf('a').querySelector('[data-part="name"]')).toHaveTextContent('42');
        expect(itemOf('b').querySelector('[data-part="name"]')).toHaveTextContent('b');
        expect(words('b')).toContain('7.');
    });
});

describe('BranchGraph live times', () => {
    it('grows a live step into now as the clock ticks, and draws the now line', () => {
        vi.useFakeTimers({ now: T0 });

        render(<BranchGraph run={release()} timeZone="UTC" />);

        const before = placeOf(itemOf('unit'));

        act(() => {
            vi.advanceTimersByTime(60 * SECOND);
        });

        const after = placeOf(itemOf('unit'));

        expect(after.left + after.width).toBeCloseTo(100, 5);
        expect(after.left).toBeLessThan(before.left);
        expect(document.querySelector('[data-part="now"]')).not.toBeNull();
        expect(itemOf('unit').querySelector('.sr-only')).toHaveTextContent('still going, 2m 40s');
    });

    it('sets no clock for a run that has ended, and draws no now line', () => {
        vi.useFakeTimers({ now: T0 });

        const run = group('run', 'done', 0, 10, node('a', 'done', 0, 10));

        render(<BranchGraph run={run} timeZone="UTC" />);

        expect(vi.getTimerCount()).toBe(0);
        expect(document.querySelector('[data-part="now"]')).toBeNull();
    });
});

describe('BranchGraph selection and keys', () => {
    it('calls onSelect with the node clicked, and marks it', async () => {
        const onSelect = vi.fn();

        render(<BranchGraph run={release()} now={T0} timeZone="UTC" onSelect={onSelect} />);

        await userEvent.click(itemOf('links'));

        expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'links' }));
        expect(itemOf('links')).toHaveAttribute('aria-current', 'true');
    });

    it('selects with Enter or Space, and never scrolls the page with Space', () => {
        const onSelect = vi.fn();

        render(<BranchGraph run={release()} now={T0} timeZone="UTC" onSelect={onSelect} />);

        fireEvent.keyDown(itemOf('plan'), { key: 'Enter' });
        expect(fireEvent.keyDown(itemOf('draft'), { key: ' ' })).toBe(false);
        expect(onSelect.mock.calls.map(([selected]) => (selected as RunNode).id)).toEqual(['plan', 'draft']);
    });

    it('prevents Space on an item that is not selectable', () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        expect(fireEvent.keyDown(itemOf('plan'), { key: ' ' })).toBe(false);
        expect(itemOf('plan')).not.toHaveAttribute('aria-current');
    });

    it('marks the selected id the app holds, with or without onSelect', () => {
        const { rerender } = render(<BranchGraph run={release()} now={T0} timeZone="UTC" selectedId="tone" />);

        expect(itemOf('tone')).toHaveAttribute('aria-current', 'true');

        rerender(<BranchGraph run={release()} now={T0} timeZone="UTC" selectedId={null} />);

        expect(itemOf('tone')).not.toHaveAttribute('aria-current');
    });

    it('draws the selected item’s branch strong, its lines in the foreground colour', async () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" selectedId="links" />);

        expect(linesOf('links', 'fork-line')[0].dataset.strong).toBe('true');
        expect(linesOf('spelling', 'fork-line')[0].dataset.strong).toBeUndefined();
    });

    it('is one Tab stop: Right and Left move along a row, Home and End to its ends', async () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        await userEvent.tab();
        expect(itemOf('plan')).toHaveFocus();
        expect(document.querySelectorAll('[data-item-id][tabindex="0"]')).toHaveLength(1);

        await userEvent.keyboard('{ArrowRight}');
        expect(itemOf('draft')).toHaveFocus();

        await userEvent.keyboard('{End}');
        expect(itemOf('checks')).toHaveFocus();

        await userEvent.keyboard('{ArrowLeft}');
        expect(itemOf('fix')).toHaveFocus();

        await userEvent.keyboard('{Home}');
        expect(itemOf('plan')).toHaveFocus();
    });

    it('moves Up and Down to the row above or below, to the item there sharing the most time', async () => {
        render(<BranchGraph run={release()} now={T0} timeZone="UTC" />);

        await userEvent.tab();
        await userEvent.keyboard('{ArrowUp}');
        expect(itemOf('run-81')).toHaveFocus();

        // The run shares the most time with the draft, and the fork after it with its spelling branch.
        await userEvent.keyboard('{ArrowDown}');
        expect(itemOf('draft')).toHaveFocus();

        await userEvent.keyboard('{ArrowRight}{ArrowDown}');
        expect(itemOf('spelling')).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}{ArrowDown}');
        // The style branch's lane holds its bracket's row over its steps' row.
        expect(itemOf('style')).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}');
        expect(itemOf('tone')).toHaveFocus();
    });
});

describe('BranchGraph announcements', () => {
    const announcer = () => document.querySelector('[data-slot="branch-graph-announcer"]')!;

    const live = (verify: RunStatus, ...branches: RunStatus[]) =>
        group(
            'run',
            'running',
            0,
            undefined,
            fork('verify', verify, 0, verify === 'running' ? undefined : 30, ...branches.map((status, i) => node(`b${i}`, status, 0, status === 'running' ? undefined : 30))),
        );

    it('says nothing of the first data, and tells of a fork once all its branches are back, gathered for a second', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<BranchGraph run={live('done', 'done', 'done')} now={T0} />);

        rerender(<BranchGraph run={live('running', 'running', 'done', 'running')} now={T0} />);
        rerender(<BranchGraph run={live('failed', 'done', 'done', 'failed')} now={T0} />);

        expect(announcer()).toHaveTextContent('');

        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        // Only the fork that came back: the first data, with its fork already back, is history.
        expect(announcer().textContent).toBe('verify: 3 branches back, 2 done and 1 failed.');
    });

    it('tells of the run ending', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<BranchGraph run={group('run', 'running', 0, undefined, node('a', 'running', 0))} now={T0} />);

        rerender(<BranchGraph run={group('run', 'failed', 0, 10, node('a', 'failed', 0, 10))} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(announcer()).toHaveTextContent('run ended: Failed.');
    });

    it('says nothing of another run’s forks, nor of the first data after a run drawn empty', () => {
        vi.useFakeTimers({ now: T0 });

        const other = { ...live('done', 'done'), id: 'other' };
        const { rerender } = render(<BranchGraph run={live('running', 'running')} now={T0} />);

        rerender(<BranchGraph run={other} now={T0} />);
        rerender(<BranchGraph run={node('third', 'not-started')} now={T0} />);
        rerender(<BranchGraph run={{ ...live('done', 'done'), id: 'third' }} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(announcer()).toHaveTextContent('');
    });

    it('tells the first three together, each cut to 200 characters, and counts the rest', () => {
        vi.useFakeTimers({ now: T0 });

        const forks = (status: RunStatus) =>
            group(
                'run',
                'running',
                0,
                undefined,
                ...Array.from({ length: 5 }, (_, i) =>
                    fork(`f${i}`, status, 0, status === 'running' ? undefined : 10, node(`b${i}`, status === 'running' ? 'running' : 'done', 0, status === 'running' ? undefined : 10)),
                ).map((one, i) => (i === 0 ? { ...one, name: 'x'.repeat(300) } : one)),
            );
        const { rerender } = render(<BranchGraph run={forks('running')} now={T0} />);

        rerender(<BranchGraph run={forks('done')} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        const said = announcer().textContent!;

        expect(said).toContain(`${'x'.repeat(199)}…`);
        expect(said).toContain('f1: 1 branch back, 1 done.');
        expect(said).toContain('f2: 1 branch back, 1 done.');
        expect(said).not.toContain('f3:');
        expect(said.endsWith('And 2 more.')).toBe(true);
    });

    /* A run with two forks: verify joined back, checks still out. */
    const two = (checks: RunStatus) =>
        group(
            'run',
            'running',
            0,
            undefined,
            fork('verify', 'done', 0, 30, node('v1', 'done', 0, 30), node('v2', 'failed', 0, 20)),
            fork('checks', checks, 40, checks === 'running' ? undefined : 60, node('c1', checks, 40, checks === 'running' ? undefined : 60)),
        );

    it('says nothing again of a fork already back when the host passes the run with no children for a moment (a reload)', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<BranchGraph run={two('running')} now={T0} />);

        // The reload: the same run, its own start kept, its children not loaded yet.
        rerender(<BranchGraph run={{ ...two('running'), children: [] }} now={T0} />);
        rerender(<BranchGraph run={two('running')} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(announcer().textContent).toBe('');
    });

    it('tells of a run that ended while the host reloaded it with nothing started', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<BranchGraph run={two('running')} now={T0} />);

        // The reload: the run's node with no times yet, then the data with the run ended.
        rerender(<BranchGraph run={{ id: 'run', name: 'run', status: 'running' }} now={T0} />);
        rerender(<BranchGraph run={{ ...two('done'), status: 'done', end: at(60) }} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(announcer().textContent).toContain('run ended: Done.');
    });

    it('says nothing of the same data passed again as new objects', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<BranchGraph run={two('running')} now={T0} />);

        rerender(<BranchGraph run={two('running')} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(announcer().textContent).toBe('');
    });

    it('tells once that the run ended when a reload passes it ended with nothing started, then the full data', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<BranchGraph run={two('running')} now={T0} />);

        rerender(<BranchGraph run={{ id: 'run', name: 'run', status: 'done' }} now={T0} />);
        rerender(<BranchGraph run={{ ...two('done'), status: 'done', end: at(60) }} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(announcer().textContent?.match(/run ended/g) ?? []).toHaveLength(1);
    });

    it('tells the same words again when a second visit of a parallel stage comes back as the first did', () => {
        vi.useFakeTimers({ now: T0 });

        const visit = (id: string, status: RunStatus, start: number, extra: Partial<RunNode> = {}) => ({
            ...fork(id, status, start, status === 'running' ? undefined : start + 10, node(`${id}-a`, status, start, status === 'running' ? undefined : start + 10)),
            name: 'Verify',
            ...extra,
        });
        const run = (...forks: RunNode[]) => group('run', 'running', 0, undefined, ...forks);
        const { rerender } = render(<BranchGraph run={run(visit('verify-1', 'running', 0))} now={T0} />);

        rerender(<BranchGraph run={run(visit('verify-1', 'done', 0))} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(announcer().textContent).toBe('Verify: 1 branch back, 1 done.');

        const changes: MutationRecord[] = [];
        const observer = new MutationObserver((records) => changes.push(...records));

        observer.observe(announcer(), { childList: true, characterData: true, subtree: true });
        rerender(<BranchGraph run={run(visit('verify-1', 'done', 0), visit('verify-2', 'running', 20, { visit: 2 }))} now={T0} />);
        rerender(<BranchGraph run={run(visit('verify-1', 'done', 0), visit('verify-2', 'done', 20, { visit: 2 }))} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });
        // Records not yet delivered (a microtask away) are taken here, before disconnect drops them.
        changes.push(...observer.takeRecords());
        observer.disconnect();

        // The second visit came back: a screen reader hears of it only if the region changes.
        expect(changes.length).toBeGreaterThan(0);
    });
});

describe('BranchGraph data', () => {
    it('warns once in development of ids given twice, naming them, and draws the first of each', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const run = group('run', 'done', 0, 20, node('a', 'done', 0, 10), node('a', 'failed', 10, 20, { name: 'second' }));
        const { rerender } = render(<BranchGraph run={run} now={T0} />);

        rerender(<BranchGraph run={{ ...run }} now={T0} />);

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('"a" is the id of more than one node.');
        expect(document.querySelectorAll('[data-item-id="a"]')).toHaveLength(1);
        expect(itemOf('a').dataset.status).toBe('done');
    });

    it('gives no warning in a production build', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        vi.stubEnv('NODE_ENV', 'production');

        try {
            render(<BranchGraph run={group('run', 'done', 0, 20, node('a', 'done', 0, 10), node('a', 'done', 10, 20))} now={T0} />);
        } finally {
            vi.unstubAllEnvs();
        }

        expect(warn).not.toHaveBeenCalled();
    });

    it('keys items by id, not by name, so two items of one name are both drawn', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        render(<BranchGraph run={group('run', 'done', 0, 20, node('a', 'done', 0, 10, { name: 'Same' }), node('b', 'done', 10, 20, { name: 'Same' }))} now={T0} />);

        expect(screen.getAllByText('Same')).toHaveLength(2);
        expect(error).not.toHaveBeenCalled();
    });

    it('draws an unknown status plainly, with its own name', () => {
        render(<BranchGraph run={group('run', 'done', 0, 10, node('a', 'paused' as RunStatus, 0, 10))} now={T0} timeZone="UTC" />);

        expect(itemOf('a').querySelector('.sr-only')).toHaveTextContent('paused.');
        expect(itemOf('a').querySelector('[data-part="fill"]')).toHaveClass('bg-card');
    });
});

describe('BranchGraph budget', () => {
    it('draws at most 2,000 items, the latest first, then more on request, focus going to the first of them', async () => {
        render(<BranchGraph run={fanOutRun(T0, 2_500)} now={T0} timeZone="UTC" />);

        expect(document.querySelectorAll('[data-item-id]')).toHaveLength(2_000);

        const more = screen.getByRole('button', { name: 'Show 503 more items' });

        expect(screen.getByText('503 items are not drawn.')).toBeInTheDocument();
        // The latest are drawn first: the run's split, at its start, is not.
        expect(itemOf('split')).toBeNull();

        await userEvent.click(more);

        expect(document.querySelectorAll('[data-item-id]')).toHaveLength(2_503);
        expect(document.activeElement?.getAttribute('data-item-id')).not.toBeNull();
        expect(document.querySelector('[data-slot="branch-graph-announcer"]')).toHaveTextContent('503 earlier items shown.');
    }, 60_000);

    /*
     | A fan-out of 2,100 items, 100 of them started (five running), and
     | 2,000 still queued. The run is live. A queued item has no time, so it
     | is listed, not drawn, but `ranked` puts it first, and the 2,000-item
     | budget is spent on items that cannot be drawn.
     */
    const queued = () =>
        group(
            'run',
            'running',
            0,
            undefined,
            node('split', 'done', 0, 10),
            fork(
                'fan',
                'running',
                10,
                undefined,
                ...Array.from({ length: 2_100 }, (_, i) =>
                    i < 95 ? node(`item-${i}`, 'done', 10 + i, 20 + i) : i < 100 ? node(`item-${i}`, 'running', 110 + i) : node(`item-${i}`, 'not-started'),
                ),
            ),
        );

    it('draws the started items of a live fan-out whose queued items alone fill the budget, and does not say nothing has started', () => {
        render(<BranchGraph run={queued()} now={T0 + 300 * SECOND} timeZone="UTC" />);

        expect(screen.queryByText('Nothing has started yet.')).toBeNull();
        // 103 items have a time (the run, split, the fork and 100 items): all fit in a budget of 2,000.
        expect(document.querySelectorAll('[data-drawn="true"]').length).toBe(103);
    }, 120_000);

    it('draws every started item while the started items alone fit the budget', () => {
        const run = queued();
        const fan = run.children![1];
        const trimmed = { ...run, children: [run.children![0], { ...fan, children: fan.children!.slice(0, 2_000) }] };

        render(<BranchGraph run={trimmed} now={T0 + 300 * SECOND} timeZone="UTC" />);

        // 2,003 items: 1,900 queued and 103 with a time. Only 100 of the 103 are drawn today, and the run's own lane is not.
        expect(document.querySelectorAll('[data-drawn="true"]').length).toBe(103);
        expect(document.querySelector('[data-item-id="run"]')?.getAttribute('data-drawn')).toBe('true');
    }, 120_000);

    it('keeps focus in the graph when Show more adds only queued items, which are listed and not drawn, and says how many have not started', async () => {
        render(<BranchGraph run={queued()} now={T0 + 300 * SECOND} timeZone="UTC" />);

        await userEvent.click(screen.getByRole('button', { name: 'Show 103 more items' }));

        expect(document.activeElement).not.toBe(document.body);
        expect(document.activeElement?.closest('[data-slot="branch-graph"]')).not.toBeNull();
        expect(document.querySelector('[data-slot="branch-graph-announcer"]')).toHaveTextContent('103 more items shown, 103 of them not started yet.');
        expect(document.querySelector('[data-slot="branch-graph-announcer"]')).not.toHaveTextContent('earlier');
    }, 120_000);
});
