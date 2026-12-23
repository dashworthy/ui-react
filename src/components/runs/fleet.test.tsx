import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inShadow } from '../../test-shadow';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { RunFleet } from './fleet';
import { importRun, longNameRuns, manyRuns, projectRuns, usageRuns } from './fleet-fixtures';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const SECOND = 1_000;
const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();

const run = (id: string, status: RunStatus, extra: Partial<RunNode> = {}): RunNode => ({ id, name: `Run ${id}`, status, ...extra });

/** The card of the run whose id is `id`. */
const cardOf = (id: string) => document.querySelector<HTMLElement>(`[data-slot="run-fleet-card"][data-run-id="${CSS.escape(id)}"]`)!;

/** The ids of the cards drawn, in order. */
const cardIds = () => [...document.querySelectorAll<HTMLElement>('[data-slot="run-fleet-card"]')].map((card) => card.dataset.runId);

/** The text of the element a card's `aria-describedby` names with `-part`. */
const describedPart = (card: HTMLElement, part: string) => {
    const id = card.getAttribute('aria-describedby')!.split(' ').find((one) => one.endsWith(`-${part}`));

    return id === undefined ? null : document.getElementById(id);
};

const announcer = () => document.querySelector('[data-slot="run-fleet-announcer"]')!;

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

describe('RunFleet cards', () => {
    it('draws a card for each run, in order, named by its name and status, in a group named Runs', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        const group = screen.getByRole('group', { name: 'Runs' });

        expect(cardIds()).toEqual([
            'release-notes',
            'nightly-import',
            'docs-rebuild',
            'changelog-check',
            'translation-sync',
            'release-notes-41',
            'release-notes-43',
        ]);
        expect(within(group).getByRole('button', { name: 'Release notes for 4.2, Needs you' })).toBe(cardOf('release-notes'));
        expect(within(group).getByRole('button', { name: 'Nightly import, Running' })).toBe(cardOf('nightly-import'));
        expect(within(group).getByRole('button', { name: 'Docs site rebuild, Failed' })).toBe(cardOf('docs-rebuild'));
        expect(within(group).getByRole('button', { name: 'Translation sync, Not started' })).toBe(cardOf('translation-sync'));
    });

    it('takes the group’s name from label', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} label="Runs in flight" />);

        expect(screen.getByRole('group', { name: 'Runs in flight' })).toBeInTheDocument();
    });

    it('shows a card’s caption and activity, and its steps running, needing a person and failed, counted as the run tree counts them', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        const card = cardOf('release-notes');

        expect(describedPart(card, 'caption')).toHaveTextContent('notes.yml v4');
        expect(describedPart(card, 'activity')).toHaveTextContent('Waiting at sign-off');
        // The links branch's command failed: one failure, not three (the branch and the stage over it fail because of it).
        expect(describedPart(card, 'counts')).toHaveTextContent('17 steps: 0 running 1 needs you 1 failed');
        expect(card.querySelector('[data-count="needs-person"]')).toHaveTextContent('1 needs you');
        expect(describedPart(cardOf('nightly-import'), 'counts')).toHaveTextContent('6 steps: 1 running 0 need you 0 failed');
        expect(describedPart(cardOf('translation-sync'), 'counts')).toHaveTextContent('0 steps: 0 running 0 need you 0 failed');
    });

    it('marks the counts there are in the colour of their status, and those at none muted', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        const card = cardOf('release-notes');

        expect(card.querySelector('[data-count="needs-person"]')).toHaveClass('text-foreground');
        expect(card.querySelector('[data-count="needs-person"] svg')).toHaveClass('text-warning-line');
        expect(card.querySelector('[data-count="running"]')).toHaveClass('text-muted-foreground');
        expect(card.querySelector('[data-count="running"] svg')).not.toHaveClass('text-info-line');
    });

    it('writes the whole run’s time, first start to last end, with its moments in the title', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} timeZone="UTC" />);

        expect(describedPart(cardOf('release-notes'), 'time')).toHaveTextContent('13m 00s');
        expect(describedPart(cardOf('release-notes'), 'time')).toHaveAttribute('title', 'From 1:47:00 PM, still going');
        expect(describedPart(cardOf('docs-rebuild'), 'time')).toHaveTextContent('5m 00s');
        expect(describedPart(cardOf('docs-rebuild'), 'time')).toHaveAttribute('title', 'From 1:51:00 PM to 1:56:00 PM');
        expect(describedPart(cardOf('translation-sync'), 'time')).toBeNull();
    });

    it('ticks a live run’s time each second on the viewer’s clock, and sets no timer when nothing is live', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<RunFleet runs={[importRun(T0)]} />);
        const time = () => describedPart(cardOf('nightly-import'), 'time');

        expect(time()).toHaveTextContent('6m 00s');

        act(() => {
            vi.advanceTimersByTime(2 * SECOND);
        });

        expect(time()).toHaveTextContent('6m 02s');

        rerender(<RunFleet runs={[run('nightly-import', 'done', { start: at(-360), end: at(2) })]} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        // The announcer's second has passed, and nothing is live: no timer is left.
        expect(vi.getTimerCount()).toBe(0);
    });

    it('keeps to the app’s clock when it passes one', () => {
        vi.useFakeTimers({ now: T0 });
        render(<RunFleet runs={[importRun(T0)]} now={T0 + 60 * SECOND} />);

        expect(describedPart(cardOf('nightly-import'), 'time')).toHaveTextContent('7m 00s');
        expect(vi.getTimerCount()).toBe(0);
    });

    it('shows a run’s cost and tokens, its whole tree’s, only when it has them', () => {
        render(<RunFleet runs={[...usageRuns(T0), ...projectRuns(T0)]} now={T0} />);

        // The market brief's own 0.12 and its workers' 0.31, 0.20, 0.04 and 0.02.
        expect(describedPart(cardOf('brief'), 'usage')).toHaveTextContent('$0.69 · 109k tokens');
        expect(describedPart(cardOf('nightly-import'), 'usage')).toBeNull();
        expect(cardOf('nightly-import').textContent).not.toContain('$');
    });

    it('formats a cost with formatCost', () => {
        render(<RunFleet runs={usageRuns(T0)} now={T0} formatCost={(amount) => `${amount.toFixed(1)} credits`} />);

        expect(describedPart(cardOf('brief'), 'usage')).toHaveTextContent('0.7 credits');
    });

    it('draws a status it does not know plainly, with its own name, and a not-started or stopped run dashed', () => {
        render(<RunFleet runs={[run('a', 'paused' as RunStatus), run('b', 'not-started'), run('c', 'stopped')]} now={T0} />);

        expect(screen.getByRole('button', { name: 'Run a, paused' })).toBeInTheDocument();
        expect(cardOf('b')).toHaveClass('border-dashed');
        expect(cardOf('c')).toHaveClass('border-dashed');
        expect(cardOf('a')).not.toHaveClass('border-dashed');
    });

    it('cuts a long name, caption and activity, and gives each whole in its title', () => {
        render(<RunFleet runs={longNameRuns(T0)} now={T0} />);

        const card = cardOf('nightly-import');
        const [first] = longNameRuns(T0);
        const name = card.querySelector('[data-part="name"]')!;

        expect(name).toHaveClass('truncate');
        expect(name).toHaveAttribute('title', first.name);
        expect(describedPart(card, 'caption')).toHaveClass('truncate');
        expect(describedPart(card, 'caption')).toHaveAttribute('title', first.caption);
        expect(describedPart(card, 'activity')).toHaveAttribute('title', first.activity);
    });

    it('says so when there are no runs', () => {
        render(<RunFleet runs={[]} now={T0} />);

        expect(screen.getByText('No runs.')).toBeInTheDocument();
        expect(cardIds()).toEqual([]);
    });
});

describe('RunFleet summary', () => {
    it('counts the runs, and the runs running, needing a person and failed, by each run’s own status', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        const summary = document.querySelector('[data-slot="run-fleet-summary"]')!;

        expect(summary.querySelector('[data-count="runs"]')).toHaveTextContent('7 runs');
        expect(summary.querySelector('[data-count="running"]')).toHaveTextContent('1 running');
        expect(summary.querySelector('[data-count="needs-person"]')).toHaveTextContent('1 needs you');
        expect(summary.querySelector('[data-count="failed"]')).toHaveTextContent('1 failed');
        expect(summary.querySelector('[data-count="usage"]')).toBeNull();
    });

    it('sums every run’s cost and tokens when they have them', () => {
        render(<RunFleet runs={usageRuns(T0)} now={T0} />);

        expect(document.querySelector('[data-slot="run-fleet-summary"] [data-count="usage"]')).toHaveTextContent('$0.81 · 127k tokens');
    });

    it('is no live region: the announcer tells of changes, gathered', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        const summary = document.querySelector('[data-slot="run-fleet-summary"]')!;

        expect(summary.closest('[aria-live]')).toBeNull();
        expect(summary.querySelector('[aria-live], [role="status"]')).toBeNull();
    });
});

describe('RunFleet opening a tree', () => {
    it('opens a run’s tree under its card on a click, and folds it on the next', async () => {
        const user = userEvent.setup();

        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        const card = cardOf('docs-rebuild');

        expect(card).toHaveAttribute('aria-expanded', 'false');
        expect(card).not.toHaveAttribute('aria-controls');
        expect(screen.queryByRole('tree')).toBeNull();

        await user.click(card);

        const region = screen.getByRole('region', { name: 'Steps of Docs site rebuild' });

        expect(card).toHaveAttribute('aria-expanded', 'true');
        expect(card).toHaveAttribute('aria-controls', region.id);
        expect(within(region).getByRole('tree', { name: 'Docs site rebuild' })).toBeInTheDocument();
        expect(card.nextElementSibling).toBe(region);

        await user.click(card);

        expect(card).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('region')).toBeNull();
    });

    it('keeps one tree open: opening another folds the first', async () => {
        const user = userEvent.setup();

        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        await user.click(cardOf('docs-rebuild'));
        await user.click(cardOf('nightly-import'));

        expect(screen.getAllByRole('region')).toHaveLength(1);
        expect(screen.getByRole('region', { name: 'Steps of Nightly import' })).toBeInTheDocument();
        expect(cardOf('docs-rebuild')).toHaveAttribute('aria-expanded', 'false');
    });

    it('opens and folds with Enter and Space', async () => {
        const user = userEvent.setup();

        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        act(() => cardOf('release-notes').focus());
        await user.keyboard('{Enter}');

        expect(screen.getByRole('region', { name: 'Steps of Release notes for 4.2' })).toBeInTheDocument();

        await user.keyboard(' ');

        expect(screen.queryByRole('region')).toBeNull();
    });

    it('does not fold a tree on the second click of a double click', async () => {
        const user = userEvent.setup();

        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        await user.dblClick(cardOf('docs-rebuild'));

        expect(screen.getByRole('region', { name: 'Steps of Docs site rebuild' })).toBeInTheDocument();
    });

    it('opens the run defaultOpenId names at first', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="nightly-import" />);

        expect(screen.getByRole('region', { name: 'Steps of Nightly import' })).toBeInTheDocument();
        expect(cardOf('nightly-import')).toHaveAttribute('tabindex', '0');
    });

    it('opens what openId names, telling the app through onOpenChange and changing nothing itself', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();
        const runs = projectRuns(T0);
        const { rerender } = render(<RunFleet runs={runs} now={T0} openId="docs-rebuild" onOpenChange={onOpenChange} />);

        expect(screen.getByRole('region', { name: 'Steps of Docs site rebuild' })).toBeInTheDocument();

        await user.click(cardOf('nightly-import'));

        expect(onOpenChange).toHaveBeenLastCalledWith(runs[1]);
        expect(screen.getByRole('region', { name: 'Steps of Docs site rebuild' })).toBeInTheDocument();

        await user.click(cardOf('docs-rebuild'));

        expect(onOpenChange).toHaveBeenLastCalledWith(null);

        rerender(<RunFleet runs={runs} now={T0} openId={null} onOpenChange={onOpenChange} />);

        expect(screen.queryByRole('region')).toBeNull();
    });

    it('reads a number openId as its text, and opens nothing for an id it does not hold', () => {
        const { rerender } = render(<RunFleet runs={[{ ...run('7', 'done'), id: 7 } as unknown as RunNode]} now={T0} openId={7 as unknown as string} />);

        expect(screen.getByRole('region', { name: 'Steps of Run 7' })).toBeInTheDocument();

        rerender(<RunFleet runs={projectRuns(T0)} now={T0} openId="gone" />);

        expect(screen.queryByRole('region')).toBeNull();
    });

    it('works as a held value, the app opening what the person picks', async () => {
        const user = userEvent.setup();

        function Held() {
            const [open, setOpen] = useState<string | null>(null);

            return <RunFleet runs={projectRuns(T0)} now={T0} openId={open} onOpenChange={(picked) => setOpen(picked?.id ?? null)} />;
        }

        render(<Held />);

        await user.click(cardOf('changelog-check'));

        expect(screen.getByRole('region', { name: 'Steps of Changelog check' })).toBeInTheDocument();
    });

    it('lays the cards out side by side, the open tree taking a whole row under its card’s, and the next cards filling that row', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="release-notes" />);

        const grid = screen.getByRole('group', { name: 'Runs' });
        const region = screen.getByRole('region');

        expect(grid).toHaveClass('grid', 'grid-flow-row-dense', 'grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]');
        expect(region).toHaveClass('col-span-full', 'min-w-0');
    });

    it('passes the tree a person’s selection, with the run, and marks the app’s', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        const runs = projectRuns(T0);

        render(<RunFleet runs={runs} now={T0} defaultOpenId="docs-rebuild" onSelect={onSelect} selectedId="check" />);

        const tree = screen.getByRole('tree');

        expect(within(tree).getByRole('treeitem', { name: 'Check, Failed' })).toHaveAttribute('aria-selected', 'true');

        await user.click(within(tree).getByRole('treeitem', { name: 'Build, Done' }).querySelector('[data-slot="run-tree-card"]')!);

        expect(onSelect).toHaveBeenCalledWith(runs[2].children![0], runs[2]);
    });

    it('shows Approve and Reject only when the app passes onAnswer, and calls it with the run', async () => {
        const user = userEvent.setup();
        const runs = projectRuns(T0);
        const onAnswer = vi.fn();
        const answer = async () => {
            const signOff = screen.getByRole('treeitem', { name: 'Sign-off, Needs you' });

            act(() => within(signOff).getByRole('button', { name: 'Needs you: see what is asked' }).focus());
            await user.keyboard('{Enter}');
        };
        const { unmount } = render(<RunFleet runs={runs} now={T0} defaultOpenId="release-notes" />);

        await answer();

        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();

        unmount();
        render(<RunFleet runs={runs} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} />);

        await answer();
        await user.tab();

        expect(screen.getByRole('button', { name: 'Approve' })).toHaveFocus();

        await user.keyboard('{Enter}');

        expect(onAnswer).toHaveBeenCalledWith(runs[0].children!.find(({ id }) => id === 'sign-off'), 'approve', runs[0]);
    });

    it('shows Stop and Retry only when the app passes onSteer, and calls it with the run', async () => {
        const user = userEvent.setup();
        const runs = projectRuns(T0);
        const onSteer = vi.fn();
        const { unmount } = render(<RunFleet runs={runs} now={T0} defaultOpenId="nightly-import" />);

        expect(screen.queryByRole('button', { name: /^Stop/ })).toBeNull();

        unmount();
        render(<RunFleet runs={runs} now={T0} defaultOpenId="nightly-import" onSteer={onSteer} />);

        act(() => within(screen.getByRole('treeitem', { name: 'orders, Running' })).getByRole('button', { name: 'Stop orders' }).focus());
        await user.keyboard('{Enter}');

        expect(onSteer).toHaveBeenCalledWith(expect.objectContaining({ id: 'orders' }), { type: 'stop' }, runs[1]);
    });

    it('shows the host’s message on an answer not taken in the open tree', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="release-notes" onAnswer={() => {}} answerError="The gate has moved on." />);

        expect(within(screen.getByRole('region')).getByRole('alert')).toHaveTextContent('The gate has moved on.');
    });

    it('draws the tree’s times on the fleet’s clock, so the card and the tree’s run agree', () => {
        vi.useFakeTimers({ now: T0 });
        render(<RunFleet runs={[importRun(T0)]} defaultOpenId="nightly-import" />);

        act(() => {
            vi.advanceTimersByTime(3 * SECOND);
        });

        const root = screen.getByRole('treeitem', { name: 'Nightly import, Running' });

        expect(describedPart(cardOf('nightly-import'), 'time')).toHaveTextContent('6m 03s');
        expect(root.querySelector('[data-part="time"]')).toHaveTextContent('6m 03s');
    });

    it('draws a run the app opens even when the budget leaves its card out, after the others', () => {
        const runs = manyRuns(T0, 2_005);

        render(<RunFleet runs={runs} now={T0} openId="batch-2005" />);

        const ids = cardIds();

        expect(ids).toHaveLength(2_001);
        expect(ids.at(-1)).toBe('batch-2005');
        expect(screen.getByRole('region', { name: 'Steps of Batch item 2005' })).toBeInTheDocument();
    });
});

describe('RunFleet keyboard', () => {
    it('is one Tab stop: the open card, or the first, and then the one last focused', async () => {
        const user = userEvent.setup();
        const { unmount } = render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        await user.tab();

        expect(cardOf('release-notes')).toHaveFocus();
        expect(document.querySelectorAll('[data-slot="run-fleet-card"][tabindex="0"]')).toHaveLength(1);

        unmount();
        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="docs-rebuild" />);

        await user.tab();

        expect(cardOf('docs-rebuild')).toHaveFocus();
    });

    it('moves between cards with the arrows, Home and End', async () => {
        const user = userEvent.setup();

        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        await user.tab();
        await user.keyboard('{ArrowRight}');

        expect(cardOf('nightly-import')).toHaveFocus();

        await user.keyboard('{ArrowDown}');

        expect(cardOf('docs-rebuild')).toHaveFocus();

        await user.keyboard('{ArrowLeft}{ArrowUp}');

        expect(cardOf('release-notes')).toHaveFocus();

        await user.keyboard('{ArrowUp}');

        expect(cardOf('release-notes')).toHaveFocus();

        await user.keyboard('{End}');

        expect(cardOf('release-notes-43')).toHaveFocus();
        expect(cardOf('release-notes-43')).toHaveAttribute('tabindex', '0');
        expect(cardOf('release-notes')).toHaveAttribute('tabindex', '-1');

        await user.keyboard('{Home}');

        expect(cardOf('release-notes')).toHaveFocus();
    });

    it('goes into the open tree with Tab, and leaves the tree’s keys to the tree', async () => {
        const user = userEvent.setup();

        render(<RunFleet runs={projectRuns(T0)} now={T0} />);

        await user.tab();
        await user.keyboard('{ArrowRight}{ArrowRight}{Enter}');
        await user.tab();

        const tree = screen.getByRole('tree', { name: 'Docs site rebuild' });

        expect(within(tree).getByRole('treeitem', { name: 'Docs site rebuild, Failed' })).toHaveFocus();

        await user.keyboard('{ArrowDown}');

        expect(within(tree).getByRole('treeitem', { name: 'Build, Done' })).toHaveFocus();
        expect(cardOf('docs-rebuild')).toHaveAttribute('aria-expanded', 'true');
    });

    it('gives focus back to the cards when the open tree goes with focus in it', async () => {
        const user = userEvent.setup();
        const runs = projectRuns(T0);
        const { rerender } = render(<RunFleet runs={runs} now={T0} defaultOpenId="docs-rebuild" />);

        await user.click(screen.getByRole('treeitem', { name: 'Build, Done' }).querySelector('[data-slot="run-tree-card"]')!);
        act(() => screen.getByRole('treeitem', { name: 'Build, Done' }).focus());

        rerender(<RunFleet runs={runs.filter(({ id }) => id !== 'docs-rebuild')} now={T0} defaultOpenId="docs-rebuild" />);

        expect(screen.queryByRole('region')).toBeNull();
        expect(cardOf('release-notes')).toHaveFocus();
    });

    it('gives focus back to its card when the app folds the tree with focus in it', () => {
        const runs = projectRuns(T0);
        const { rerender } = render(<RunFleet runs={runs} now={T0} openId="docs-rebuild" />);

        act(() => screen.getByRole('treeitem', { name: 'Build, Done' }).focus());
        rerender(<RunFleet runs={runs} now={T0} openId={null} />);

        expect(cardOf('docs-rebuild')).toHaveFocus();
    });
});

describe('RunFleet announcements', () => {
    it('says nothing of the first runs, nor of the first after none', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<RunFleet runs={[]} now={T0} />);

        rerender(<RunFleet runs={projectRuns(T0)} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(2 * SECOND);
        });

        expect(announcer()).toHaveTextContent('');
    });

    it('tells of runs whose status changed, and runs new since, gathered for a second and told together', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<RunFleet runs={[run('a', 'running'), run('b', 'running')]} now={T0} />);

        rerender(<RunFleet runs={[run('a', 'needs-person'), run('b', 'running')]} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(500);
        });
        rerender(<RunFleet runs={[run('a', 'needs-person'), run('b', 'failed'), run('c', 'running')]} now={T0} />);

        expect(announcer()).toHaveTextContent('');

        act(() => {
            vi.advanceTimersByTime(500);
        });

        expect(announcer()).toHaveTextContent('Run a: Needs you. Run b: Failed. Run c: Running.');
    });

    it('tells the first three and counts the rest, each cut to 200 characters, without bidirectional controls', () => {
        vi.useFakeTimers({ now: T0 });

        const long = `\u202E${'x'.repeat(300)}`;
        const before = Array.from({ length: 5 }, (_, index) => run(`r${index}`, 'running', { name: index === 0 ? long : `Run ${index}` }));
        const { rerender } = render(<RunFleet runs={before} now={T0} />);

        rerender(<RunFleet runs={before.map((one) => ({ ...one, status: 'done' as const }))} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        const said = announcer().textContent!;

        expect(said).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
        expect(said.startsWith(`${'x'.repeat(199)}… Run 1`)).toBe(true);
        expect(said).toContain('Run 1: Done. Run 2: Done. And 2 more.');
    });

    it('says nothing when a status that is no text comes as a new object', () => {
        vi.useFakeTimers({ now: T0 });

        const odd = () => [run('a', { odd: true } as unknown as RunStatus)];
        const { rerender } = render(<RunFleet runs={odd()} now={T0} />);

        rerender(<RunFleet runs={odd()} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(2 * SECOND);
        });

        expect(announcer()).toHaveTextContent('');
    });

    it('drops what it gathered when it goes', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender, unmount } = render(<RunFleet runs={[run('a', 'running')]} now={T0} />);

        rerender(<RunFleet runs={[run('a', 'failed')]} now={T0} />);
        unmount();

        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('RunFleet budget', () => {
    it('draws at most 2,000 cards, and the next ones on Show more, taking focus to the first of them and saying so', async () => {
        const user = userEvent.setup();

        render(<RunFleet runs={manyRuns(T0, 2_001)} now={T0} />);

        expect(cardIds()).toHaveLength(2_000);
        expect(screen.getByText('1 run is not drawn.')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Show 1 more run' }));

        expect(cardIds()).toHaveLength(2_001);
        expect(cardOf('batch-2001')).toHaveFocus();
        expect(announcer()).toHaveTextContent('1 more run shown.');
        expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull();
    }, 60_000);

    it('outlines a focused Show more as the run views’ buttons do, with a border of its own', () => {
        render(<RunFleet runs={manyRuns(T0, 2_001)} now={T0} />);

        expect(screen.getByRole('button', { name: 'Show 1 more run' })).toHaveClass(
            'border-solid',
            'focus-visible:outline-2',
            'focus-visible:outline-solid',
            'focus-visible:outline-foreground',
        );
    }, 60_000);
});

describe('RunFleet with the run views’ rules for ids and text', () => {
    it('keeps the first run of an id, and warns once in development of the ids given twice', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const repeated = () => [run('a', 'running'), run('a', 'failed', { name: 'Later' }), run('\u202Eb', 'done'), run('\u202Eb', 'done')];
        const { rerender } = render(<RunFleet runs={repeated()} now={T0} />);

        rerender(<RunFleet runs={repeated()} now={T0} />);

        expect(cardIds()).toEqual(['a', '\u202Eb']);
        expect(screen.queryByText('Later')).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('"a", "\\u{202E}b" are ids of more than one run.');
    });

    it('names 20 of the ids given twice, and counts the rest', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const runs = Array.from({ length: 22 }, (_, index) => run(`r${index}`, 'done'));

        render(<RunFleet runs={[...runs, ...runs]} now={T0} />);

        expect(warn.mock.calls[0][0]).toContain('"r19", and 2 more,');
    });

    it('does no work toward the warning in a production build', () => {
        vi.stubEnv('NODE_ENV', 'production');

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        render(<RunFleet runs={[run('a', 'done'), run('a', 'done')]} now={T0} />);

        expect(warn).not.toHaveBeenCalled();
    });

    it('leaves out what is not a run, and reads runs that are not a list as none', () => {
        const { rerender } = render(
            <RunFleet runs={[null, 'x', 7, [], {}, { id: {}, name: 'x', status: 'done' }, run('kept', 'done')] as unknown as RunNode[]} now={T0} />,
        );

        expect(cardIds()).toEqual(['kept']);

        rerender(<RunFleet runs={'runs' as unknown as RunNode[]} now={T0} />);

        expect(screen.getByText('No runs.')).toBeInTheDocument();
    });

    it('draws text that is not a string: a number as itself, anything else as none, a missing name as the id', () => {
        render(
            <RunFleet
                runs={[
                    { id: 'a', name: 42, status: 'running', caption: 7, activity: {} } as unknown as RunNode,
                    { id: 'b', name: null, status: 'done', caption: ['x'], activity: 3 } as unknown as RunNode,
                    { id: 'c', name: { text: 'x' }, status: { odd: true } } as unknown as RunNode,
                ]}
                now={T0}
            />,
        );

        expect(screen.getByRole('button', { name: '42, Running' })).toBe(cardOf('a'));
        expect(describedPart(cardOf('a'), 'caption')).toHaveTextContent('7');
        expect(describedPart(cardOf('a'), 'activity')).toBeNull();
        expect(screen.getByRole('button', { name: 'b, Done' })).toBe(cardOf('b'));
        expect(describedPart(cardOf('b'), 'caption')).toBeNull();
        expect(describedPart(cardOf('b'), 'activity')).toHaveTextContent('3');
        expect(cardOf('c')).toHaveAccessibleName(/^c, /);
    });

    it('isolates the host’s text where it shows, and leaves bidirectional controls out of names and titles', () => {
        const name = 'Build \u202Eevil';
        const caption = 'v1 \u2067x';
        const activity = 'Step \u202Done';

        render(<RunFleet runs={[run('a', 'running', { name, caption, activity })]} now={T0} defaultOpenId="a" />);

        const card = cardOf('a');
        const isolated = [...card.querySelectorAll('[dir="auto"]')].map((element) => element.textContent);

        expect(isolated).toEqual(expect.arrayContaining([name, caption, activity]));
        expect(card.getAttribute('aria-label')).toBe('Build evil, Running');
        expect(card.querySelector('[data-part="name"]')).toHaveAttribute('title', 'Build evil');
        expect(describedPart(card, 'caption')).toHaveAttribute('title', 'v1 x');
        expect(describedPart(card, 'activity')).toHaveAttribute('title', 'Step one');
        expect(screen.getByRole('region')).toHaveAttribute('aria-label', 'Steps of Build evil');
    });

    it('keys and describes cards by their ids and React’s, never by their text', () => {
        render(<RunFleet runs={[run('a', 'running', { name: 'Same' }), run('b', 'running', { name: 'Same' })]} now={T0} />);

        const ids = [cardOf('a'), cardOf('b')].map((card) => card.getAttribute('aria-describedby'));

        expect(ids[0]).not.toEqual(ids[1]);
        expect(ids.join(' ')).not.toContain('Same');
    });
});

describe('RunFleet focus and open outlines', () => {
    it('outlines a focused card and marks the open one with an outline of its own, each with a style to draw it in', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="docs-rebuild" />);

        expect(cardOf('release-notes')).toHaveClass('outline-none', 'focus-visible:outline-2', 'focus-visible:outline-solid', 'focus-visible:outline-foreground', 'focus-visible:outline-offset-2');
        expect(cardOf('docs-rebuild')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary', 'focus-visible:outline-foreground');
        expect(cardOf('docs-rebuild')).not.toHaveClass('outline-none');
    });

    it('draws the card’s border, shadow and the tree’s box with no Tailwind variable a shadow root leaves unset', () => {
        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="docs-rebuild" />);

        const classes = [...cardOf('release-notes').classList, ...screen.getByRole('region').classList];

        expect(classes).toContain('border-solid');
        expect(classes.filter((name) => /^(?:shadow|ring)(?:-|$)/.test(name))).toEqual([]);
    });
});

describe('RunFleet in a shadow root', () => {
    it('opens a tree, moves with the arrows, and gives focus back there', async () => {
        const { host, mount, shadow } = inShadow();

        try {
            const runs = projectRuns(T0);
            const { rerender } = render(<RunFleet runs={runs} now={T0} />, { container: mount });
            const card = (id: string) => mount.querySelector<HTMLElement>(`[data-slot="run-fleet-card"][data-run-id="${id}"]`)!;

            act(() => card('release-notes').focus());
            fireEvent.keyDown(card('release-notes'), { key: 'ArrowRight' });

            expect(shadow.activeElement).toBe(card('nightly-import'));

            fireEvent.click(card('nightly-import'), { detail: 1 });

            const region = mount.querySelector<HTMLElement>('[data-slot="run-fleet-tree"]')!;

            expect(region).toBeInTheDocument();

            act(() => region.querySelector<HTMLElement>('[role="treeitem"]')!.focus());
            rerender(<RunFleet runs={runs.filter(({ id }) => id !== 'nightly-import')} now={T0} />);

            expect(shadow.activeElement).toBe(card('release-notes'));
        } finally {
            host.remove();
        }
    });
});

/** Opens the sign-off gate's dialog in the open tree, by keyboard (a key press counts at once, past the settle guard). */
async function openGate(user: ReturnType<typeof userEvent.setup>) {
    const signOff = screen.getByRole('treeitem', { name: 'Sign-off, Needs you' });

    act(() => within(signOff).getByRole('button', { name: 'Needs you: see what is asked' }).focus());
    await user.keyboard('{Enter}');
}

/** Presses a button by keyboard. */
async function press(user: ReturnType<typeof userEvent.setup>, button: HTMLElement) {
    act(() => button.focus());
    await user.keyboard('{Enter}');
}

/** Folds or opens a card's tree by keyboard. */
async function toggle(user: ReturnType<typeof userEvent.setup>, id: string) {
    act(() => cardOf(id).focus());
    await user.keyboard('{Enter}');
}

describe('RunFleet latch kept across a fold', () => {
    it('control: a second answer to the same gate is not sent while the first waits, the tree left open', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();

        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} />);

        await openGate(user);
        await press(user, screen.getByRole('button', { name: 'Approve' }));
        await user.keyboard('{Escape}');
        await openGate(user);
        await press(user, screen.getByRole('button', { name: /^Reject/ }));

        expect(onAnswer).toHaveBeenCalledTimes(1);
    });

    it('M1: sends one answer to a gate, though the person folds its tree and opens it again before the host moves it on', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();

        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} />);

        await openGate(user);
        await press(user, screen.getByRole('button', { name: 'Approve' }));
        await user.keyboard('{Escape}');

        expect(onAnswer).toHaveBeenCalledTimes(1);

        /* Fold the tree and open it again; the host has not answered yet. */
        await toggle(user, 'release-notes');
        await toggle(user, 'release-notes');
        await openGate(user);

        /* The gate's answer still waits: its buttons should say so and take no press. */
        const reject = screen.getByRole('button', { name: /^Reject/ });

        await press(user, reject);

        expect(onAnswer).toHaveBeenCalledTimes(1);
    });

    it('M1 (same, through another tree): sends one answer, though the person looks at another run and comes back', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();

        render(<RunFleet runs={projectRuns(T0)} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} />);

        await openGate(user);
        await press(user, screen.getByRole('button', { name: 'Approve' }));
        await user.keyboard('{Escape}');
        await toggle(user, 'docs-rebuild');
        await toggle(user, 'release-notes');
        await openGate(user);
        await press(user, screen.getByRole('button', { name: /^Approv/ }));

        expect(onAnswer).toHaveBeenCalledTimes(1);
    });

    it('M1 (same, with no press of the person’s): sends one answer, though the host passes no runs for a moment as it reloads', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const runs = projectRuns(T0);
        const { rerender } = render(<RunFleet runs={runs} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} />);

        await openGate(user);
        await press(user, screen.getByRole('button', { name: 'Approve' }));
        await user.keyboard('{Escape}');

        rerender(<RunFleet runs={[]} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} />);
        rerender(<RunFleet runs={runs} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} />);

        await openGate(user);
        await press(user, screen.getByRole('button', { name: /^Approv/ }));

        expect(onAnswer).toHaveBeenCalledTimes(1);
    });
});

describe('RunFleet host message on its run', () => {
    it('L1: does not show the message on an answer sent from one run over another run’s tree, opened after', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const runs = projectRuns(T0);
        const { rerender } = render(<RunFleet runs={runs} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} answerError={null} />);

        await openGate(user);
        await press(user, screen.getByRole('button', { name: 'Approve' }));
        await user.keyboard('{Escape}');

        /* The host says the answer was not taken: it shows on Release notes' gate. */
        rerender(<RunFleet runs={runs} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} answerError="The gate has moved on." />);

        expect(within(screen.getByRole('region', { name: /^Steps of Release notes/ })).getByRole('alert')).toHaveTextContent('The gate has moved on.');

        /* The person opens the docs run, which was sent nothing. */
        await toggle(user, 'docs-rebuild');

        const docs = screen.getByRole('region', { name: 'Steps of Docs site rebuild' });

        expect(within(docs).queryByRole('alert')).toBeNull();
    });

    it('L1 (the message comes while another tree is open): does not show it over the tree that sent nothing', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const runs = projectRuns(T0);
        const { rerender } = render(<RunFleet runs={runs} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} answerError={null} />);

        await openGate(user);
        await press(user, screen.getByRole('button', { name: 'Approve' }));
        await user.keyboard('{Escape}');
        await toggle(user, 'docs-rebuild');

        rerender(<RunFleet runs={runs} now={T0} defaultOpenId="release-notes" onAnswer={onAnswer} answerError="The gate has moved on." />);

        const docs = screen.getByRole('region', { name: 'Steps of Docs site rebuild' });

        expect(within(docs).queryByRole('alert')).toBeNull();
    });
});

describe('RunFleet announcements repeated', () => {
    it('L2: tells the same words again when a second run of the same name changes the same way', () => {
        vi.useFakeTimers({ now: T0 });

        const a = run('a', 'running', { name: 'Deploy' });
        const b = run('b', 'running', { name: 'Deploy' });
        const { rerender } = render(<RunFleet runs={[a, b]} now={T0} />);

        rerender(<RunFleet runs={[{ ...a, status: 'needs-person' }, b]} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        expect(announcer().textContent).toBe('Deploy: Needs you.');

        const observer = new MutationObserver(() => undefined);

        observer.observe(announcer(), { subtree: true, childList: true, characterData: true });

        /* A minute later, the second Deploy run stops at its gate too. */
        rerender(<RunFleet runs={[{ ...a, status: 'needs-person' }, { ...b, status: 'needs-person' }]} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(SECOND);
        });

        const changes = observer.takeRecords();

        observer.disconnect();

        /* The live region must change, or a screen reader hears nothing of the second run. */
        expect(changes.length).toBeGreaterThan(0);
    });

    it('control: tells nothing when the host passes no runs while it reloads, then the same runs', () => {
        vi.useFakeTimers({ now: T0 });

        const runs = [run('a', 'running'), run('b', 'running')];
        const { rerender } = render(<RunFleet runs={runs} now={T0} />);

        rerender(<RunFleet runs={[]} now={T0} />);
        rerender(<RunFleet runs={runs.map((one) => ({ ...one }))} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(2 * SECOND);
        });

        expect(announcer().textContent).toBe('');
    });

    it('L3: tells of a run that failed while the host reloaded, passing no runs for a moment', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<RunFleet runs={[run('a', 'running'), run('b', 'running')]} now={T0} />);

        rerender(<RunFleet runs={[]} now={T0} />);
        rerender(<RunFleet runs={[run('a', 'running'), run('b', 'failed')]} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(2 * SECOND);
        });

        expect(announcer().textContent).toBe('Run b: Failed.');
    });
});

/** The project's runs, with the docs run's Check stage (and the run) in `status`: failed, or running once retried. No attempt or visit, as the run tree allows. */
function runsWithCheck(status: RunStatus): RunNode[] {
    return projectRuns(T0).map((one) =>
        one.id !== 'docs-rebuild'
            ? one
            : {
                  ...one,
                  status,
                  end: status === 'running' ? undefined : one.end,
                  children: one.children!.map((child) =>
                      child.id === 'check' ? { ...child, status, end: status === 'running' ? undefined : child.end } : child,
                  ),
              },
    );
}

const checkStage = () => screen.getByRole('treeitem', { name: /^Check, / });
const retryOf = () => within(checkStage()).getByRole('button', { name: /^Retry(ing)? Check/ });

describe('RunFleet Retry turns kept across a fold', () => {
    it('control: re-arms Retry once the stage, retried, ran and failed again, the tree left open', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const { rerender } = render(<RunFleet runs={runsWithCheck('failed')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);

        await press(user, retryOf());

        expect(retryOf()).toHaveAttribute('aria-disabled', 'true');

        rerender(<RunFleet runs={runsWithCheck('running')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);
        rerender(<RunFleet runs={runsWithCheck('failed')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);

        expect(retryOf()).not.toHaveAttribute('aria-disabled');

        await press(user, retryOf());

        expect(onSteer).toHaveBeenCalledTimes(2);
    });

    it('T1: keeps Retry re-armed across a fold once the stage moved on while its tree was open', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const { rerender } = render(<RunFleet runs={runsWithCheck('failed')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);

        await press(user, retryOf());
        rerender(<RunFleet runs={runsWithCheck('running')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);
        rerender(<RunFleet runs={runsWithCheck('failed')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);

        /* Moved on, so Retry takes a press; fold the tree and open it again. */
        await toggle(user, 'docs-rebuild');
        await toggle(user, 'docs-rebuild');

        expect(retryOf()).not.toHaveAttribute('aria-disabled');

        await press(user, retryOf());

        expect(onSteer).toHaveBeenCalledTimes(2);
    });

    it('control: still holds a Retry that waits, across a fold with no move', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        render(<RunFleet runs={runsWithCheck('failed')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);

        await press(user, retryOf());
        await toggle(user, 'docs-rebuild');
        await toggle(user, 'docs-rebuild');
        await press(user, retryOf());

        expect(onSteer).toHaveBeenCalledTimes(1);
    });

    it('N1: re-arms Retry once the stage, retried, ran and failed again while its tree was folded', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const { rerender } = render(<RunFleet runs={runsWithCheck('failed')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);

        await press(user, retryOf());

        /* The person folds the tree while the retry runs; the host's updates come to the fleet. */
        await toggle(user, 'docs-rebuild');
        rerender(<RunFleet runs={runsWithCheck('running')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);
        rerender(<RunFleet runs={runsWithCheck('failed')} now={T0} defaultOpenId="docs-rebuild" onSteer={onSteer} />);
        await toggle(user, 'docs-rebuild');

        expect(retryOf()).not.toHaveAttribute('aria-disabled');

        await press(user, retryOf());

        expect(onSteer).toHaveBeenCalledTimes(2);
    });
});
