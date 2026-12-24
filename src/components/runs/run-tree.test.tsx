import { composeStories } from '@storybook/react-vite';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { clickClock, SETTLE_MS } from '../../lib/runs/settled-click';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { hiddenFromAssistiveTech, inShadow } from '../../test-shadow';
import { holdFadeOut, renderBetweenClickListeners } from '../../test-support';
import { cancelledRun, releaseRun, researchRun } from './run-fixtures';
import { FOLD_DEPTH, RunTree } from './run-tree';
import * as stories from './run-tree.stories';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const node = (id: string, status: RunStatus, extra: Partial<RunNode> = {}): RunNode => ({
    id,
    name: id,
    status,
    ...extra,
});

/** The tree item of the card named `name`. */
const item = (name: string) => screen.getByRole('treeitem', { name: new RegExp(`^${name},`) });

/** The card of the tree item named `name`, without the cards under it. */
const card = (name: string) =>
    item(name).querySelector<HTMLElement>(':scope > [data-slot="run-tree-card"]')!;

/** The names of the tree items directly under `name`, in order. */
const childNames = (name: string) =>
    within(item(name).querySelector<HTMLElement>(':scope > [data-part="branches"] > [role="group"]')!)
        .queryAllByRole('treeitem')
        .filter((child) => child.parentElement?.closest('[role="treeitem"]') === item(name))
        .map((child) => child.getAttribute('aria-label')!.split(',')[0]);

afterEach(() => {
    vi.useRealTimers();
});

/*
 | A pointer's click on Stop or Retry counts only half a second after the
 | button appeared. The guard's clock moves on a second each time it is
 | read, so the clicks here count; a test of the guard sets it itself.
 */
beforeEach(() => {
    let ms = 0;

    vi.spyOn(clickClock, 'now').mockImplementation(() => (ms += 1_000));
});

describe('RunTree layout', () => {
    it('draws the run as the root card, its children in order beneath it', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        const tree = screen.getByRole('tree', { name: 'Release notes for 4.2' });
        const root = item('Release notes for 4.2');

        expect(root.parentElement).toBe(tree);
        expect(root).toHaveAttribute('aria-level', '1');
        expect(childNames('Release notes for 4.2')).toEqual([
            'Collect',
            'Draft',
            'Edit',
            'Verify',
            'Edit',
            'Verify',
            'Sign-off',
        ]);
    });

    /*
     | A node holds its children: a group its inner stages, a parallel stage
     | its branches, a branch its command runs.
     */
    it('nests a group’s stages and a parallel stage’s branches under them', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(childNames('Draft')).toEqual(['Outline', 'Write']);
        expect(item('Outline')).toHaveAttribute('aria-level', '3');
        expect(within(screen.getAllByRole('treeitem', { name: /^Links,/ })[0]).getByRole('treeitem', { name: /^check-links,/ })).toHaveAttribute('aria-level', '4');
    });

    it('numbers each card among its siblings', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(item('Collect')).toHaveAttribute('aria-posinset', '1');
        expect(item('Collect')).toHaveAttribute('aria-setsize', '7');
        expect(item('Sign-off')).toHaveAttribute('aria-posinset', '7');
    });

    /*
     | A wide tree keeps its cards side by side and scrolls sideways in its
     | own box rather than squeezing the cards or widening the page.
     */
    it('scrolls a wide tree sideways inside its own box', () => {
        const { container } = render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(container.querySelector('[data-slot="run-tree-scroller"]')).toHaveClass('overflow-x-auto');
        expect(screen.getByRole('tree')).toHaveClass('w-max', 'min-w-full');
        expect(card('Collect')).toHaveClass('w-60', 'shrink-0');
    });

    /*
     | A run reads left to right in order, so each card sits over its first
     | child rather than centred over the row: the root and the first stage
     | are in view at the scroll's start however wide the run. jsdom does no
     | layout, so this pins the classes that do it: every connector meets a
     | card at its middle, 7.5rem into its 15rem.
     */
    it('starts each branch under the left of its parent, connectors at the cards’ middles', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(screen.getByRole('tree')).toHaveClass('justify-start');
        expect(screen.getByRole('tree')).not.toHaveClass('justify-center');
        expect(item('Release notes for 4.2')).toHaveClass('items-start');
        expect(item('Draft')).toHaveClass('items-start', 'pr-4', 'pt-6');
        expect(item('Draft').querySelector(':scope > [data-part="stub"]')).toHaveClass('ml-[7.5rem]');
        expect(item('Draft').querySelector(':scope > [data-part="drop"]')).toHaveClass('left-[7.5rem]');
        expect(item('Draft').querySelector(':scope > [data-part="bus-left"]')).toHaveClass('left-0', 'w-[7.5rem]');
        expect(item('Draft').querySelector(':scope > [data-part="bus-right"]')).toHaveClass('left-[7.5rem]', 'right-0');
    });

    it('says when a run has no steps yet', () => {
        render(<RunTree run={node('run', 'not-started', { name: 'Empty run' })} now={T0} />);

        expect(item('Empty run')).not.toHaveAttribute('aria-expanded');
        expect(screen.getByText('No steps yet.')).toBeInTheDocument();
    });

    it('names the tree by the label given', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} label="This run" />);

        expect(screen.getByRole('tree', { name: 'This run' })).toBeInTheDocument();
    });
});

describe('RunTree cards', () => {
    it('labels each card with its name and status', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(item('Sign-off')).toHaveAccessibleName('Sign-off, Needs you');
        expect(within(card('Sign-off')).getByText('Needs you')).toBeInTheDocument();
        expect(within(card('Sign-off')).getByText('gate')).toBeInTheDocument();
        expect(card('Sign-off')).toHaveAttribute('data-status', 'needs-person');
    });

    /*
     | A card describes itself by its caption, its visit, its time and its
     | details, and points only at the parts it has: a card not started has
     | no time, and most have no caption or visit.
     */
    it('describes each card by the parts it shows, pointing at no part it lacks', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        for (const treeitem of screen.getAllByRole('treeitem')) {
            const ids = treeitem.getAttribute('aria-describedby')?.split(' ') ?? [];

            expect(ids.length).toBeGreaterThan(0);
            ids.forEach((id) => expect(document.getElementById(id), `#${id}`).not.toBeNull());
        }

        expect(item('Sign-off')).toHaveAccessibleDescription(/^gate /);
    });

    it('shows how long a finished card took', () => {
        render(<RunTree run={node('run', 'done', { start: at(0), end: at(65) })} now={T0 + 999_000} />);

        expect(within(card('run')).getByText('1m 05s')).toBeInTheDocument();
    });

    it('ticks a live card’s time each second, and holds a finished one', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0 + 5_000);

        render(
            <RunTree
                run={node('run', 'running', {
                    start: at(0),
                    children: [
                        node('done', 'done', { start: at(0), end: at(2) }),
                        node('live', 'running', { start: at(1) }),
                    ],
                })}
            />,
        );

        expect(within(card('live')).getByText('4s')).toBeInTheDocument();
        expect(within(card('done')).getByText('2s')).toBeInTheDocument();

        act(() => vi.advanceTimersByTime(3_000));

        expect(within(card('live')).getByText('7s')).toBeInTheDocument();
        expect(within(card('done')).getByText('2s')).toBeInTheDocument();
        expect(within(card('run')).getByText('8s')).toBeInTheDocument();
    });

    /*
     | A card with children shows its whole subtree's time, first start to
     | last end, so a parallel stage reads as long as its slowest branch.
     */
    it('rolls a parent’s time up from its subtree', () => {
        render(
            <RunTree
                run={node('run', 'done', {
                    children: [
                        node('tests', 'done', {
                            parallel: true,
                            children: [
                                node('unit', 'done', { start: at(0), end: at(30) }),
                                node('lint', 'done', { start: at(0), end: at(95) }),
                            ],
                        }),
                    ],
                })}
                now={T0 + 999_000}
            />,
        );

        expect(within(card('tests')).getByText('1m 35s')).toBeInTheDocument();
        expect(within(card('tests')).getByText('1m 35s')).toHaveAttribute('title', expect.stringMatching(/^Whole branch/));
    });

    /*
     | A branch between its commands is running with no start of its own:
     | its time runs from its first command and keeps ticking.
     */
    it('ticks a live branch that has no start of its own', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0 + 600_000);

        render(
            <RunTree
                run={node('run', 'running', {
                    children: [
                        node('links', 'running', {
                            children: [node('command', 'done', { start: at(0), end: at(30) })],
                        }),
                    ],
                })}
                timeZone="UTC"
            />,
        );

        const time = within(card('links')).getByText('10m 00s');

        expect(time).toHaveAttribute('title', 'Whole branch: from 2:00:00 PM, still going');

        act(() => vi.advanceTimersByTime(2_000));

        expect(within(card('links')).getByText('10m 02s')).toBeInTheDocument();
    });

    it('shows no time for a card not started', () => {
        render(<RunTree run={node('run', 'not-started')} now={T0} />);

        expect(card('run').querySelector('[data-part="time"]')).toBeNull();
    });

    it('gives the moments in the time’s title, in the zone given', () => {
        render(
            <RunTree
                run={node('run', 'done', { start: '2026-12-22T19:03:07Z', end: '2026-12-22T19:04:12Z' })}
                now={T0}
                timeZone="America/New_York"
            />,
        );

        expect(card('run').querySelector('[data-part="time"]')).toHaveAttribute(
            'title',
            'From 2:03:07 PM to 2:04:12 PM',
        );
    });

    /*
     | A first visit is the usual case; only a loop-back's later visit, or a
     | stage tried again, gets a badge.
     */
    it('badges a second visit or attempt, and not a first', () => {
        render(
            <RunTree
                run={node('run', 'done', {
                    children: [
                        node('first', 'done', { visit: 1, attempt: 1 }),
                        node('again', 'done', { visit: 2 }),
                        node('retried', 'done', { visit: 1, attempt: 3 }),
                        node('both', 'done', { visit: 2, attempt: 2 }),
                    ],
                })}
                now={T0}
            />,
        );

        expect(card('first').querySelector('[data-part="visit"]')).toBeNull();
        expect(within(card('again')).getByText('Visit 2')).toBeInTheDocument();
        expect(within(card('retried')).getByText('Attempt 3')).toBeInTheDocument();
        expect(within(card('both')).getByText('Visit 2 · Attempt 2')).toBeInTheDocument();
    });

    it('shows an activity line only when the node has one', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(within(card('Collect')).getByText('Listed 23 merged changes').closest('[data-part="activity"]')).toHaveAttribute(
            'title',
            'Listed 23 merged changes',
        );
        expect(card('Outline').querySelector('[data-part="activity"]')).not.toBeNull();
        expect(card('Draft').querySelector(':scope [data-part="activity"]')).toBeNull();
    });

    it('shows the last handoff a card was given, naming who gave it', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        const handoff = card('Sign-off').querySelector('[data-part="handoff"]')!;

        expect(handoff).toHaveTextContent(/^Handoff from Verify: All three checks passed$/);
        expect(card('Collect').querySelector('[data-part="handoff"]')).toBeNull();
    });

    it('shows a handoff from a giver not in the tree without a name', () => {
        render(
            <RunTree
                run={node('run', 'running', { handoff: { from: 'elsewhere', text: 'Start here' } })}
                now={T0}
            />,
        );

        expect(card('run').querySelector('[data-part="handoff"]')).toHaveTextContent(/^Handoff: Start here$/);
    });

    /*
     | A host whose events carry no cost, tokens or context maps a run with
     | none, and the tree shows none: no $0.00, no empty bar.
     */
    it('shows no cost, tokens, context or tools when the data has none', () => {
        const { container } = render(<RunTree run={releaseRun(T0)} now={T0} />);

        for (const part of ['usage', 'context', 'tools']) {
            expect(container.querySelector(`[data-part="${part}"]`)).toBeNull();
        }
    });

    it('shows a leaf’s own cost and tokens, and a parent’s for its whole branch', () => {
        render(
            <RunTree
                run={node('lead', 'running', {
                    cost: 0.5,
                    tokens: 1_000,
                    children: [node('worker', 'done', { cost: 0.25, tokens: 2_500 })],
                })}
                now={T0}
                formatCost={(amount) => `€${amount.toFixed(2)}`}
            />,
        );

        expect(card('worker').querySelector('[data-part="usage"]')).toHaveTextContent('€0.25 · 2.5k tokens');
        expect(card('lead').querySelector('[data-part="usage"]')).toHaveTextContent('€0.75 · 3.5k tokens');
        expect(card('lead').querySelector('[data-part="usage"]')).toHaveAttribute('title', 'Whole branch');
    });

    /*
     | A cost or count that is not a finite number is not shown, on a leaf as
     | on a branch's total: no $NaN, no Infinity tokens.
     */
    it('shows no cost or tokens that are not finite numbers, on a leaf as on a branch', () => {
        render(
            <RunTree
                run={node('lead', 'running', {
                    children: [
                        node('nan', 'done', { cost: Number.NaN, tokens: Number.NaN }),
                        node('infinite', 'done', { cost: Number.POSITIVE_INFINITY, tokens: 2_500 }),
                    ],
                })}
                now={T0}
            />,
        );

        expect(card('nan').querySelector('[data-part="usage"]')).toBeNull();
        expect(card('infinite').querySelector('[data-part="usage"]')).toHaveTextContent(/^2\.5k tokens$/);
        expect(card('lead').querySelector('[data-part="usage"]')).toHaveTextContent(/^2\.5k tokens$/);
    });

    it('shows how full the context window is, tinted as it fills', () => {
        render(
            <RunTree
                run={node('lead', 'running', {
                    context: { used: 41_000, limit: 200_000 },
                    children: [node('worker', 'running', { context: { used: 193_000, limit: 200_000 } })],
                })}
                now={T0}
            />,
        );

        const lead = within(card('lead')).getByRole('meter', { name: 'Context' });
        const worker = within(card('worker')).getByRole('meter', { name: 'Context' });

        expect(lead).toHaveAttribute('aria-valuenow', '41000');
        expect(lead).toHaveAttribute('aria-valuemax', '200000');
        expect(lead).toHaveAttribute('aria-valuetext', '41k of 200k tokens');
        expect(lead.firstElementChild).toHaveClass('bg-info');
        expect(worker.firstElementChild).toHaveClass('bg-destructive');
    });

    it('lists up to three tools and counts the rest', () => {
        render(
            <RunTree
                run={node('lead', 'running', {
                    tools: ['search', 'fetch', 'read', 'notes', 'table'],
                    children: [node('worker', 'done', { tools: ['search'] })],
                })}
                now={T0}
            />,
        );

        const tools = card('lead').querySelector('[data-part="tools"]')!;

        expect(within(card('lead')).getByRole('list', { name: 'Tools' })).toBe(tools);
        expect(tools).toHaveTextContent('searchfetchread+2');
        expect(tools).toHaveAttribute('title', '\u2068search\u2069, \u2068fetch\u2069, \u2068read\u2069, \u2068notes\u2069, \u2068table\u2069');
        expect(card('worker').querySelector('[data-part="tools"]')).toHaveTextContent(/^search$/);
    });

    /*
     | Not started and stopped cards, and the connectors into them, are
     | muted: dashed, not faded, so their text keeps its contrast.
     */
    it('mutes cards and connectors not started or stopped', () => {
        render(
            <RunTree
                run={node('run', 'stopped', {
                    children: [node('done', 'done'), node('stopped', 'stopped'), node('later', 'not-started')],
                })}
                now={T0}
            />,
        );

        expect(card('done')).not.toHaveClass('border-dashed');
        expect(card('stopped')).toHaveClass('border-dashed');
        expect(card('later')).toHaveClass('border-dashed');
        expect(item('later').querySelector(':scope > [data-part="drop"]')).toHaveClass('border-dashed');
        expect(item('done').querySelector(':scope > [data-part="drop"]')).not.toHaveClass('border-dashed');
    });

    /*
     | Dark mode comes from theme.css's tokens: no card or connector names a
     | colour of Tailwind's own palette, which would not follow the theme.
     */
    it('draws only with the theme’s tokens', () => {
        const { container } = render(<RunTree run={releaseRun(T0)} now={T0} />);
        const palette =
            /\b(?:bg|text|border|ring|from|to|via|fill|stroke)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d/;

        expect(container.innerHTML).not.toMatch(palette);
    });
});

describe('RunTree folding', () => {
    it('folds and unfolds a branch from its button, which counts what it hides', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(screen.getByRole('button', { name: 'Fold Release notes for 4.2, 17 inside' })).toBeInTheDocument();
        expect(item('Draft')).toHaveAttribute('aria-expanded', 'true');

        await user.click(screen.getByRole('button', { name: 'Fold Draft, 2 inside' }));

        expect(item('Draft')).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('treeitem', { name: /^Outline,/ })).not.toBeInTheDocument();
        expect(item('Draft').querySelector('[role="group"]')).toBeNull();

        await user.click(screen.getByRole('button', { name: 'Unfold Draft, 2 inside' }));

        expect(item('Draft')).toHaveAttribute('aria-expanded', 'true');
        expect(item('Outline')).toBeInTheDocument();
    });

    it('gives a leaf no fold button', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(card('Collect').querySelector('[data-part="fold"]')).toBeNull();
    });

    /*
     | A folded branch still shows when something in it needs attention: its
     | button takes the colour of the most urgent status it hides, and says it.
     */
    it('colours a folded branch by the most urgent status it hides', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} />);

        await user.click(screen.getAllByRole('button', { name: 'Fold Verify, 4 inside' })[0]);

        const unfold = screen.getByRole('button', { name: 'Unfold Verify, 4 inside, most urgent: Failed' });

        expect(unfold).toHaveAttribute('data-status', 'failed');
        expect(unfold).toHaveClass('bg-destructive');
        expect(unfold).toHaveTextContent('4');
    });

    it('names no most urgent status for a folded branch that has only finished', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} />);

        await user.click(screen.getByRole('button', { name: 'Fold Draft, 2 inside' }));

        expect(screen.getByRole('button', { name: 'Unfold Draft, 2 inside' })).toHaveClass('bg-success');
    });

    it('starts with the branches given folded', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} defaultFolded={['verify-1', 'draft']} />);

        expect(screen.getAllByRole('treeitem', { name: /^Links,/ })).toHaveLength(1);
        expect(screen.queryByRole('treeitem', { name: /^Outline,/ })).not.toBeInTheDocument();
        expect(item('Draft')).toHaveAttribute('aria-expanded', 'false');
    });
});

describe('RunTree summary', () => {
    const summary = (container: HTMLElement) =>
        container.querySelector<HTMLElement>('[data-slot="run-tree-summary"]')!;
    const count = (container: HTMLElement, name: string) =>
        summary(container).querySelector<HTMLElement>(`[data-count="${name}"]`)!;

    /*
     | The bar counts the run's steps (every node under the root) and, of
     | them, those running, needing a person and failed: a parallel stage
     | failed because its branch's command failed is one failure.
     */
    it('counts the steps, and those running, needing a person and failed', () => {
        const { container } = render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(count(container, 'total')).toHaveTextContent(/^17 steps$/);
        expect(count(container, 'running')).toHaveTextContent(/^0 running$/);
        expect(count(container, 'needs-person')).toHaveTextContent(/^1 needs you$/);
        expect(count(container, 'failed')).toHaveTextContent(/^1 failed$/);
    });

    it('colours a count by its status, and mutes a count of none', () => {
        const { container } = render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(count(container, 'needs-person')).toHaveClass('bg-warning');
        expect(count(container, 'failed')).toHaveClass('bg-destructive');
        expect(count(container, 'running')).not.toHaveClass('bg-info');
        expect(count(container, 'running')).toHaveClass('text-muted-foreground');
    });

    it('writes one step, and several people’s turns, in good English', () => {
        const { container } = render(
            <RunTree
                run={node('run', 'running', {
                    children: [
                        node('a', 'needs-person', { children: [node('b', 'needs-person'), node('c', 'needs-person')] }),
                    ],
                })}
                now={T0}
            />,
        );

        expect(count(container, 'total')).toHaveTextContent(/^3 steps$/);
        expect(count(container, 'needs-person')).toHaveTextContent(/^2 need you$/);

        const { container: single } = render(
            <RunTree run={node('run', 'running', { children: [node('a', 'running')] })} now={T0} />,
        );

        expect(count(single, 'total')).toHaveTextContent(/^1 step$/);
    });

    /*
     | The counts are a polite live region, so a change in one is announced.
     | The cost and tokens change with nearly every message, so they sit
     | outside it rather than have the whole bar read out again each time.
     */
    it('announces the counts, and keeps the cost and tokens out of what it announces', () => {
        const { container } = render(<RunTree run={researchRun(T0)} now={T0} />);
        const live = container.querySelector<HTMLElement>(
            '[data-slot="run-tree-summary"][role="status"], [data-slot="run-tree-summary"] [role="status"]',
        )!;

        expect(count(container, 'usage')).toBeInTheDocument();
        expect(live).not.toContainElement(count(container, 'usage'));
        expect(live).not.toHaveTextContent(/tokens|\$/);
        ['total', 'running', 'needs-person', 'failed'].forEach((name) =>
            expect(live).toContainElement(count(container, name)),
        );
        expect(live).toHaveAttribute('aria-live', 'polite');
    });

    it('totals the run’s cost and tokens only when it has them', () => {
        const { container } = render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(count(container, 'usage')).toBeNull();

        const { container: research } = render(<RunTree run={researchRun(T0)} now={T0} />);

        expect(count(research, 'usage')).toHaveTextContent(/^\$0\.69 · 109k tokens$/);
    });
});

describe('RunTree reasons, answers and steering', () => {
    const run = () =>
        node('run', 'needs-person', {
            start: at(0),
            children: [
                node('build', 'running', { start: at(0) }),
                node('test', 'failed', { start: at(0), end: at(5), reason: 'Exit code 1: 2 tests failed.' }),
                node('gate', 'needs-person', { start: at(5), reason: 'Ship it?' }),
                node('quiet', 'failed', { start: at(0), end: at(1) }),
                node('silent', 'needs-person', { start: at(0) }),
                node('cancelled', 'stopped', { start: at(0), end: at(1) }),
                node('done', 'done', { start: at(0), end: at(1) }),
                node('later', 'not-started'),
            ],
        });

    it('opens a failed card’s reason in a dialog, and gives focus back on Escape', async () => {
        const user = userEvent.setup();

        render(<RunTree run={run()} now={T0} />);

        const trigger = within(card('test')).getByRole('button', { name: 'Failed: see why' });

        expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

        await user.click(trigger);

        const dialog = screen.getByRole('dialog', { name: 'test: Failed' });

        expect(dialog).toHaveAccessibleDescription('Exit code 1: 2 tests failed.');

        await user.keyboard('{Escape}');

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(trigger).toHaveFocus();
    });

    it('opens what a card waiting on a person asks, offering no answer unless the app takes one', async () => {
        const user = userEvent.setup();

        render(<RunTree run={run()} now={T0} />);

        await user.click(within(card('gate')).getByRole('button', { name: 'Needs you: see what is asked' }));

        const dialog = screen.getByRole('dialog', { name: 'gate: Needs you' });

        expect(dialog).toHaveAccessibleDescription('Ship it?');
        expect(within(dialog).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
        expect(within(dialog).queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
        expect(within(dialog).getByText('Ship it?').closest('[data-slot="dialog-description"]')).toHaveFocus();
    });

    it('opens no dialog for a card with no reason and nothing to do', () => {
        render(<RunTree run={run()} now={T0} />);

        expect(within(card('quiet')).queryByRole('button')).not.toBeInTheDocument();
        expect(within(card('silent')).queryByRole('button')).not.toBeInTheDocument();
        expect(within(card('quiet')).getByText('Failed')).toBeInTheDocument();
    });

    /*
     | A host that does not answer gates passes no onAnswer, and no Approve
     | or Reject ever shows. An app that does gets them in the dialog, which
     | opens on what is asked, not on an answer, and closes once answered.
     */
    it('answers a card that needs a person through onAnswer, the dialog opening on what is asked', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();

        render(<RunTree run={run()} now={T0} onAnswer={onAnswer} />);

        await user.click(within(card('gate')).getByRole('button', { name: 'Needs you: see what is asked' }));

        const dialog = screen.getByRole('dialog', { name: 'gate: Needs you' });

        expect(within(dialog).getByText('Ship it?').closest('[data-slot="dialog-description"]')).toHaveFocus();

        await user.click(within(dialog).getByRole('button', { name: 'Reject' }));

        expect(onAnswer).toHaveBeenCalledOnce();
        expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: 'gate' }), 'reject');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        /* The host has not moved the gate on: it takes no other answer, and says which it sent. */
        await user.click(within(card('gate')).getByRole('button', { name: 'Needs you: see what is asked' }));
        expect(screen.getByRole('button', { name: 'Rejecting…' })).toHaveAttribute('aria-disabled', 'true');
        await user.click(screen.getByRole('button', { name: 'Approve' }));

        expect(onAnswer).toHaveBeenCalledOnce();
    });

    it('opens a card waiting on a person with no question when the app can answer it', async () => {
        const user = userEvent.setup();

        render(<RunTree run={run()} now={T0} onAnswer={vi.fn()} />);

        await user.click(within(card('silent')).getByRole('button', { name: 'Needs you: see what is asked' }));

        expect(screen.getByRole('dialog', { name: 'silent: Needs you' })).toHaveAccessibleDescription(
            'It does not say what it asks.',
        );
    });

    it('offers to retry a failed card in its dialog only when the app steers', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const { unmount } = render(<RunTree run={run()} now={T0} />);

        await user.click(within(card('test')).getByRole('button', { name: 'Failed: see why' }));
        expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
        unmount();

        render(<RunTree run={run()} now={T0} onSteer={onSteer} />);

        await user.click(within(card('quiet')).getByRole('button', { name: 'Failed: see why' }));

        const dialog = screen.getByRole('dialog', { name: 'quiet: Failed' });

        expect(dialog).toHaveAccessibleDescription('It does not say why it failed.');

        await user.click(within(dialog).getByRole('button', { name: 'Retry' }));

        expect(onSteer).toHaveBeenCalledOnce();
        expect(onSteer).toHaveBeenCalledWith(expect.objectContaining({ id: 'quiet' }), { type: 'retry' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('shows no steering on any card unless the app passes onSteer', () => {
        render(<RunTree run={run()} now={T0} />);

        expect(screen.queryAllByRole('button', { name: /^(Stop|Retry) / })).toEqual([]);
    });

    /*
     | A live card can be stopped, a failed or stopped one retried; a card
     | done or not started has nothing to steer.
     */
    it('stops a live card and retries a failed or stopped one through onSteer', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        render(<RunTree run={run()} now={T0} onSteer={onSteer} />);

        expect(within(card('build')).getByRole('button', { name: 'Stop build' })).toBeInTheDocument();
        expect(within(card('gate')).getByRole('button', { name: 'Stop gate' })).toBeInTheDocument();
        expect(within(card('test')).getByRole('button', { name: 'Retry test' })).toBeInTheDocument();
        expect(within(card('cancelled')).getByRole('button', { name: 'Retry cancelled' })).toBeInTheDocument();
        expect(card('done').querySelector('[data-part="steer"]')).toBeNull();
        expect(card('later').querySelector('[data-part="steer"]')).toBeNull();

        await user.click(within(card('build')).getByRole('button', { name: 'Stop build' }));
        await user.click(within(card('cancelled')).getByRole('button', { name: 'Retry cancelled' }));

        expect(onSteer).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 'build' }), { type: 'stop' });
        expect(onSteer).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: 'cancelled' }), { type: 'retry' });
    });
});

describe('RunTree focus after answering or steering', () => {
    /*
     | An app that answers or steers a card moves it on: a gate answered
     | runs again, a stopped card can be retried. The button pressed goes
     | with the status it belonged to, so focus goes back to the card rather
     | than to the page, and a second press of the same key does not land on
     | the button that took the first one's place.
     */
    function Steered({ initial, onSteer }: { initial: RunStatus; onSteer: (steer: string) => void }) {
        const [status, setStatus] = useState<RunStatus>(initial);
        const run = node('run', 'running', {
            start: at(0),
            children: [node('gate', status, { start: at(0), end: status === 'running' ? undefined : at(5), reason: 'Ship it?' })],
        });

        return (
            <RunTree
                run={run}
                now={T0}
                onAnswer={() => setStatus('running')}
                onSteer={(_node, steer) => {
                    onSteer(steer.type);
                    setStatus(steer.type === 'stop' ? 'stopped' : 'running');
                }}
            />
        );
    }

    /** Lets the dialog's own timers run, as it hands focus back after it goes. */
    const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    it('gives focus back to the card when an answer moves it on', async () => {
        const user = userEvent.setup();

        render(<Steered initial="needs-person" onSteer={vi.fn()} />);

        await user.click(within(card('gate')).getByRole('button', { name: 'Needs you: see what is asked' }));
        await user.click(screen.getByRole('button', { name: 'Approve' }));
        await settle();

        expect(item('gate')).toHaveAttribute('aria-label', 'gate, Running');
        expect(item('gate')).toHaveFocus();
    });

    it('gives focus back to the card when a retry from its dialog moves it on', async () => {
        const user = userEvent.setup();

        render(<Steered initial="failed" onSteer={vi.fn()} />);

        await user.click(within(card('gate')).getByRole('button', { name: 'Failed: see why' }));
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry' }));
        await settle();

        expect(item('gate')).toHaveFocus();
    });

    /*
     | The second click of a double click on Retry lands on the Stop that
     | took its place: a steer button that has just appeared takes no
     | pointer's click for half a second.
     */
    it('does not stop what a double click on Retry just retried', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        let ms = 0;

        vi.mocked(clickClock.now).mockImplementation(() => ms);
        render(<Steered initial="stopped" onSteer={onSteer} />);
        ms += 1_000;

        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));
        await user.click(card('gate').querySelector<HTMLElement>('[data-part="steer"] button')!);

        expect(onSteer.mock.calls).toEqual([['retry']]);
    });

    /*
     | Firefox carries out a screen reader's press (NVDA or JAWS) as a click
     | with detail 1 and no pointer events before it: a key press.
     */
    it('takes a screen reader’s press in Firefox on Retry, a click with no pointerdown', () => {
        const onSteer = vi.fn();

        render(<Steered initial="stopped" onSteer={onSteer} />);
        fireEvent.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }), { detail: 1 });

        expect(onSteer.mock.calls).toEqual([['retry']]);
    });

    /* The security review's round-2 L5: a host that sends the retry to its server and passes the run on later. */
    it('sends one retry for a double click while the host waits', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        render(
            <RunTree
                run={node('run', 'running', { start: at(0), children: [node('gate', 'failed', { start: at(0), end: at(5) })] })}
                now={T0}
                onSteer={(_node, steer) => onSteer(steer.type)}
            />,
        );
        await user.dblClick(within(card('gate')).getByRole('button', { name: 'Retry gate' }));

        expect(onSteer.mock.calls).toEqual([['retry']]);
    });

    it('gives focus back to the card once stopped, so a second Enter does not retry it', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        render(<Steered initial="running" onSteer={onSteer} />);

        act(() => within(card('gate')).getByRole('button', { name: 'Stop gate' }).focus());
        await user.keyboard('{Enter}');
        await settle();

        expect(within(card('gate')).getByRole('button', { name: 'Retry gate' })).not.toHaveFocus();
        expect(item('gate')).toHaveFocus();

        await user.keyboard('{Enter}');

        expect(onSteer.mock.calls).toEqual([['stop']]);
    });

    it('gives focus back to the card when its status moves on after the dialog has closed', async () => {
        const user = userEvent.setup();
        const tree = (status: RunStatus) => (
            <RunTree
                run={node('run', 'running', { children: [node('gate', status, { reason: 'Ship it?' })] })}
                now={T0}
            />
        );
        const { rerender } = render(tree('needs-person'));
        const trigger = within(card('gate')).getByRole('button', { name: 'Needs you: see what is asked' });

        await user.click(trigger);
        await user.keyboard('{Escape}');
        expect(trigger).toHaveFocus();

        rerender(tree('running'));
        await settle();

        expect(item('gate')).toHaveFocus();
    });
});

describe('RunTree selection', () => {
    it('selects a card on click, through onSelect', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();

        render(<RunTree run={releaseRun(T0)} now={T0} onSelect={onSelect} />);

        await user.click(within(card('Collect')).getByText('Listed 23 merged changes'));

        expect(onSelect).toHaveBeenCalledOnce();
        expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'collect' }));
        expect(item('Collect')).toHaveAttribute('aria-selected', 'true');
        expect(item('Collect')).toHaveFocus();
        expect(item('Draft')).toHaveAttribute('aria-selected', 'false');
        expect(card('Collect')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');
    });

    it('does not select a card when one of its buttons is pressed', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();

        render(<RunTree run={releaseRun(T0)} now={T0} onSelect={onSelect} onSteer={vi.fn()} />);

        await user.click(screen.getByRole('button', { name: 'Fold Draft, 2 inside' }));
        await user.click(within(card('Sign-off')).getByRole('button', { name: 'Stop Sign-off' }));
        await user.click(within(card('Sign-off')).getByRole('button', { name: 'Needs you: see what is asked' }));
        await user.click(within(screen.getByRole('dialog')).getByText(/^Publish the release notes/));

        expect(onSelect).not.toHaveBeenCalled();
    });

    it('selects the focused card with Enter or Space', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();

        render(<RunTree run={releaseRun(T0)} now={T0} onSelect={onSelect} />);

        act(() => item('Draft').focus());
        await user.keyboard('{Enter}');
        act(() => item('Collect').focus());
        await user.keyboard(' ');

        expect(onSelect.mock.calls.map(([selected]) => selected.id)).toEqual(['draft', 'collect']);
        expect(item('Collect')).toHaveAttribute('aria-selected', 'true');
    });

    it('marks the card the app says is selected', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        const { rerender } = render(
            <RunTree run={releaseRun(T0)} now={T0} onSelect={onSelect} selectedId="collect" />,
        );

        expect(item('Collect')).toHaveAttribute('aria-selected', 'true');

        await user.click(within(card('Draft')).getByText('group'));

        expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft' }));
        expect(item('Collect')).toHaveAttribute('aria-selected', 'true');

        rerender(<RunTree run={releaseRun(T0)} now={T0} onSelect={onSelect} selectedId={null} />);

        expect(item('Collect')).toHaveAttribute('aria-selected', 'false');
    });

    /*
     | An app may show which card is selected while choosing the selection
     | itself, from a list beside the tree or the address, and take no
     | clicks: the card it names is still marked.
     */
    it('marks the card the app says is selected even when it passes no onSelect', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} selectedId="collect" />);

        expect(item('Collect')).toHaveAttribute('aria-selected', 'true');
        expect(card('Collect')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');
        expect(item('Draft')).toHaveAttribute('aria-selected', 'false');

        await user.click(within(card('Draft')).getByText('group'));

        expect(item('Collect')).toHaveAttribute('aria-selected', 'true');
        expect(item('Draft')).toHaveAttribute('aria-selected', 'false');
        expect(card('Draft')).not.toHaveClass('cursor-pointer');
    });

    it('offers no selection when the app passes no onSelect', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} />);

        await user.click(within(card('Collect')).getByText('Collect'));
        await user.keyboard('{Enter}');

        expect(item('Collect')).not.toHaveAttribute('aria-selected');
        expect(card('Collect')).not.toHaveClass('outline-primary');
    });
});

describe('RunTree keyboard', () => {
    /*
     | The tree follows the WAI-ARIA tree pattern: Down and Up move through
     | the cards shown in reading order (depth first), Right opens a folded
     | branch or goes to its first card, Left folds an open one or goes to
     | the parent, Home and End go to the first and last card shown.
     */
    it('moves between the cards shown with the arrow keys, Home and End', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} />);

        act(() => item('Release notes for 4.2').focus());

        await user.keyboard('{ArrowDown}');
        expect(item('Collect')).toHaveFocus();

        await user.keyboard('{ArrowDown}{ArrowDown}');
        expect(item('Outline')).toHaveFocus();

        await user.keyboard('{ArrowUp}');
        expect(item('Draft')).toHaveFocus();

        await user.keyboard('{End}');
        expect(item('Sign-off')).toHaveFocus();

        await user.keyboard('{Home}');
        expect(item('Release notes for 4.2')).toHaveFocus();
    });

    it('goes into a branch with Right and back out with Left', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} />);

        act(() => item('Draft').focus());

        await user.keyboard('{ArrowRight}');
        expect(item('Outline')).toHaveFocus();

        await user.keyboard('{ArrowLeft}');
        expect(item('Draft')).toHaveFocus();
    });

    it('folds an open branch with Left and opens it with Right, keeping focus', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} />);

        act(() => item('Draft').focus());

        await user.keyboard('{ArrowLeft}');
        expect(item('Draft')).toHaveAttribute('aria-expanded', 'false');
        expect(item('Draft')).toHaveFocus();

        await user.keyboard('{ArrowDown}');
        expect(screen.getAllByRole('treeitem', { name: /^Edit,/ })[0]).toHaveFocus();

        await user.keyboard('{ArrowUp}{ArrowRight}');
        expect(item('Draft')).toHaveAttribute('aria-expanded', 'true');
        expect(item('Draft')).toHaveFocus();
    });

    it('stays put at the ends, and on a leaf asked to go in', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} />);

        act(() => item('Release notes for 4.2').focus());
        await user.keyboard('{ArrowUp}');
        expect(item('Release notes for 4.2')).toHaveFocus();

        await user.keyboard('{End}{ArrowDown}');
        expect(item('Sign-off')).toHaveFocus();

        act(() => item('Collect').focus());
        await user.keyboard('{ArrowRight}');
        expect(item('Collect')).toHaveFocus();
    });

    /*
     | As the WAI-ARIA tree pattern has it, the tree is one Tab stop: the
     | card last focused, or at first the selected card or the run. Tab from
     | that card reaches its own buttons, then leaves the tree; Shift+Tab
     | comes back to the same card. A key pressed on a button is the
     | button's, not the tree's.
     */
    it('is one Tab stop, the card last focused, whose own buttons Tab reaches before leaving', async () => {
        const user = userEvent.setup();

        render(
            <>
                <RunTree run={releaseRun(T0)} now={T0} />
                <button type="button">After the tree</button>
            </>,
        );

        expect(screen.getAllByRole('treeitem').filter((treeitem) => treeitem.tabIndex === 0)).toEqual([
            item('Release notes for 4.2'),
        ]);

        await user.tab();
        expect(item('Release notes for 4.2')).toHaveFocus();

        await user.tab();
        expect(screen.getByRole('button', { name: 'Fold Release notes for 4.2, 17 inside' })).toHaveFocus();

        await user.keyboard('{ArrowDown}');
        expect(screen.getByRole('button', { name: 'Fold Release notes for 4.2, 17 inside' })).toHaveFocus();

        await user.tab();
        expect(screen.getByRole('button', { name: 'After the tree' })).toHaveFocus();

        await user.tab({ shift: true });
        await user.tab({ shift: true });
        expect(item('Release notes for 4.2')).toHaveFocus();

        await user.keyboard('{ArrowDown}{ArrowDown}');
        expect(item('Draft')).toHaveFocus();

        await user.tab();
        expect(screen.getByRole('button', { name: 'Fold Draft, 2 inside' })).toHaveFocus();

        await user.tab();
        expect(screen.getByRole('button', { name: 'After the tree' })).toHaveFocus();

        await user.tab({ shift: true });
        await user.tab({ shift: true });
        expect(item('Draft')).toHaveFocus();
        expect(screen.getAllByRole('treeitem').filter((treeitem) => treeitem.tabIndex === 0)).toEqual([item('Draft')]);
    });

    it('starts the Tab stop on the selected card', async () => {
        const user = userEvent.setup();

        render(<RunTree run={releaseRun(T0)} now={T0} selectedId="draft" />);

        await user.tab();
        expect(item('Draft')).toHaveFocus();
    });

    it('moves the Tab stop to the branch’s card when the card holding it is folded away', async () => {
        const user = userEvent.setup();

        render(
            <>
                <RunTree run={releaseRun(T0)} now={T0} />
                <button type="button">After the tree</button>
            </>,
        );

        act(() => item('Outline').focus());
        act(() => screen.getByRole('button', { name: 'After the tree' }).focus());

        // A pointer that folds the branch without taking focus, as an app's own control might.
        fireEvent.click(screen.getByRole('button', { name: 'Fold Draft, 2 inside' }));
        expect(item('Draft')).toHaveAttribute('aria-expanded', 'false');

        await user.tab({ shift: true });
        await user.tab({ shift: true });
        expect(item('Draft')).toHaveFocus();
    });
});

describe('RunTree handoff lights', () => {
    const run = (handoffs: Partial<Record<string, RunNode['handoff']>> = {}) =>
        node('run', 'running', {
            handoff: handoffs.run,
            children: [
                node('plan', 'done', { handoff: handoffs.plan }),
                node('build', 'running', {
                    handoff: handoffs.build,
                    children: [
                        node('write', 'done', { handoff: handoffs.write }),
                        node('check', 'running', { handoff: handoffs.check }),
                    ],
                }),
                node('ship', 'not-started', { handoff: handoffs.ship }),
            ],
        });
    const lit = (container: HTMLElement) =>
        [...container.querySelectorAll('[data-lit]')].map(
            (element) =>
                `${element.closest('[role="treeitem"]')?.getAttribute('data-node-id')}:${element.getAttribute('data-part') ?? element.getAttribute('data-slot')}`,
        );

    /*
     | Handoffs already there when the tree first draws are history: nothing
     | lights until a new one arrives.
     */
    it('lights nothing for the handoffs there at first', () => {
        const { container } = render(<RunTree run={run({ ship: { from: 'plan', text: 'Ready' } })} now={T0} />);

        expect(lit(container)).toEqual([]);
        expect(container.querySelector('[data-part="bus-lit"]')).toBeNull();
    });

    it('lights a new handoff along the connectors from its giver, then lets it fade', () => {
        vi.useFakeTimers();

        const { container, rerender } = render(<RunTree run={run()} now={T0} />);

        rerender(<RunTree run={run({ ship: { from: 'plan', text: 'Ready' } })} now={T0} />);

        expect(lit(container).sort()).toEqual(['plan:drop', 'ship:drop', 'ship:run-tree-card']);
        expect(card('ship')).toHaveClass('[box-shadow:inset_0_0_0_2px_var(--color-info-line)]');
        expect(item('ship').querySelector(':scope > [data-part="drop"]')).toHaveClass('border-info-line', 'border-solid');

        const bus = item('run').querySelector(':scope > [data-part="branches"] > [data-part="bus-lit"]')!;

        expect(bus).toHaveAttribute('data-from', '0');
        expect(bus).toHaveAttribute('data-to', '2');

        act(() => vi.advanceTimersByTime(2_400));

        expect(lit(container)).toEqual([]);
        expect(container.querySelector('[data-part="bus-lit"]')).toBeNull();
    });

    it('lights the stub from a parent that hands work down', () => {
        const { container, rerender } = render(<RunTree run={run()} now={T0} />);

        rerender(<RunTree run={run({ check: { from: 'build' } })} now={T0} />);

        expect(lit(container).sort()).toEqual(['build:stub', 'check:drop', 'check:run-tree-card']);
        expect(item('build').querySelector(':scope > [data-part="branches"] > [data-part="bus-lit"]')).toHaveAttribute(
            'data-from',
            'center',
        );
    });

    /*
     | A page that swaps one run for another, or a placeholder for the run
     | once it loads, draws the new run's handoffs as history too.
     */
    it('lights and announces nothing for the handoffs of a run swapped in', () => {
        const { container, rerender } = render(<RunTree run={run()} now={T0} />);
        const announcer = container.querySelector('[data-slot="run-tree-announcer"]')!;

        rerender(<RunTree run={{ ...run({ check: { from: 'write', text: 'Two files' } }), id: 'run-2' }} now={T0} />);

        expect(lit(container)).toEqual([]);
        expect(announcer).toHaveTextContent(/^$/);
    });

    /*
     | The lit stretch of a bus is measured from where its children's drops
     | meet it. jsdom lays nothing out, so each card's place along its row
     | is given here: a drop meets the bus 120px into its card.
     */
    describe('measuring the lit stretch of a bus', () => {
        const left = new Map<string, number>();
        let resized: (() => void)[] = [];

        beforeEach(() => {
            left.clear();
            resized = [];
            vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
                if (this.dataset.part === 'drop') {
                    return 120;
                }

                return left.get(this.dataset.nodeId ?? '') ?? 0;
            });
            vi.stubGlobal(
                'ResizeObserver',
                class {
                    constructor(callback: () => void) {
                        resized.push(() => callback());
                    }

                    observe(): void {}

                    unobserve(): void {}

                    disconnect(): void {}
                },
            );
        });

        afterEach(() => {
            vi.restoreAllMocks();
            vi.unstubAllGlobals();
        });

        const litBus = (name: string) =>
            item(name).querySelector<HTMLElement>(':scope > [data-part="branches"] > [data-part="bus-lit"]')!;

        it('measures the stretch in a branch unfolded while it is lit', async () => {
            const user = userEvent.setup();

            left.set('write', 0).set('check', 300);

            const { rerender } = render(<RunTree run={run()} now={T0} defaultFolded={['build']} />);

            rerender(<RunTree run={run({ check: { from: 'write' } })} now={T0} defaultFolded={['build']} />);
            await user.click(screen.getByRole('button', { name: /^Unfold build,/ }));

            expect(litBus('build')).not.toHaveClass('hidden');
            expect(litBus('build')).toHaveStyle({ left: '120px', width: '300px' });
        });

        it('measures the stretch again when the cards under it move', () => {
            left.set('write', 0).set('check', 300);

            const { rerender } = render(<RunTree run={run()} now={T0} />);

            rerender(<RunTree run={run({ check: { from: 'write' } })} now={T0} />);
            expect(litBus('build')).toHaveStyle({ left: '120px', width: '300px' });

            left.set('check', 520);
            act(() => resized.forEach((resize) => resize()));

            expect(litBus('build')).toHaveStyle({ left: '120px', width: '520px' });
        });
    });

    it('tells a screen reader who handed what to whom', () => {
        const { container, rerender } = render(<RunTree run={run()} now={T0} />);
        const announcer = container.querySelector('[data-slot="run-tree-announcer"]')!;

        expect(announcer).toHaveAttribute('aria-live', 'polite');
        expect(announcer).toHaveTextContent(/^$/);

        rerender(<RunTree run={run({ check: { from: 'write', text: 'Two files' }, ship: { text: 'Go' } })} now={T0} />);

        expect(announcer).toHaveTextContent('Handoff from write to check: Two files. Handoff to ship: Go.');
    });
});

/*
 | Ids are meant to be unique, but a run's data comes from a host. A walk up
 | the tree that trusted them ran forever when a node shared its id with one
 | over it, and the tab froze. The tree draws each id's first node only, and
 | warns in development of the ids given twice. A guard ends the render, not
 | the whole test run, if it does not end.
 */
describe('RunTree on a run whose ids repeat', () => {
    const guarded = <T,>(draw: () => T): T => {
        const get = Map.prototype.get;
        let lookups = 0;
        const guard = vi.spyOn(Map.prototype, 'get').mockImplementation(function (this: Map<unknown, unknown>, key) {
            lookups += 1;

            if (lookups > 2_000_000) {
                throw new Error('The render did not end: over 2,000,000 map lookups');
            }

            return get.call(this, key);
        });

        try {
            return draw();
        } finally {
            guard.mockRestore();
        }
    };
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
        warn.mockRestore();
    });

    it('renders a node that shares its id with one over it, under a folded root, the other selected', () => {
        const run = node('r', 'running', {
            children: [node('a', 'done', { children: [node('b', 'done', { children: [node('a', 'failed')] })] })],
        });

        guarded(() => render(<RunTree run={run} selectedId="b" defaultFolded={['r']} now={T0} />));

        expect(screen.getAllByRole('treeitem')).toHaveLength(1);
        expect(item('r')).toHaveAttribute('tabindex', '0');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"a"'));
    });

    it('renders a stage given its group’s id, the group selected under a folded root', async () => {
        const user = userEvent.setup();
        const run = node('r', 'running', { children: [node('a', 'done', { children: [node('a', 'failed')] })] });

        guarded(() => render(<RunTree run={run} selectedId="a" defaultFolded={['r']} now={T0} />));

        expect(item('r')).toHaveAttribute('tabindex', '0');

        await user.click(screen.getByRole('button', { name: /^Unfold r,/ }));

        expect(screen.getAllByRole('treeitem').map((treeitem) => treeitem.getAttribute('aria-label'))).toEqual([
            'r, Running',
            'a, Done',
        ]);
    });

    it('takes a handoff in a run whose parent id repeats', () => {
        const run = (given: number) =>
            node('r', 'running', {
                children: [
                    node('p', 'running', {
                        children: [node('c1', 'done'), node('c2', 'running', { handoff: { from: 'c1', text: 'Ready', at: at(given) } })],
                    }),
                    node('p', 'done'),
                ],
            });
        const { rerender } = render(<RunTree run={run(1)} now={T0} />);

        rerender(<RunTree run={run(2)} now={T0} />);

        expect(card('c2')).toHaveAttribute('data-lit', 'true');
        expect(screen.getAllByRole('treeitem', { name: /^p,/ })).toHaveLength(1);
    });

    it('ends on a node that holds itself', () => {
        const looped = { ...node('a', 'running'), children: [] as RunNode[] };

        looped.children.push(looped);
        guarded(() => render(<RunTree run={looped} now={T0} />));

        expect(screen.getAllByRole('treeitem')).toHaveLength(1);
    });
});

/*
 | React and the browser draw nested elements by recursion of their own, so
 | a chain thousands deep overflows the stack however the tree walks its
 | data. Past a depth, a card's branch is folded, as a stub that counts what
 | is nested in it and opens from there, the tree then drawn from it.
 */
describe('RunTree on a deep run', () => {
    const chain = (depth: number): RunNode => {
        let current = node(`n${depth}`, 'running', { start: T0 });

        for (let level = depth - 1; level >= 0; level -= 1) {
            current = node(`n${level}`, 'running', { start: T0, children: [current] });
        }

        return current;
    };

    it('renders a chain 10,000 deep, folding it past the depth it draws', () => {
        const { container } = render(<RunTree run={chain(10_000)} now={T0 + 5_000} />);
        const items = container.querySelectorAll('[role="treeitem"]');
        const deepest = items[items.length - 1];

        expect(items.length).toBeLessThan(10_000);
        expect(deepest).toHaveAttribute('aria-expanded', 'false');

        const stub = deepest.querySelector<HTMLElement>(':scope > [data-slot="run-tree-card"] [data-part="fold"]')!;

        expect(stub).toHaveTextContent(`Open from here · ${10_000 - items.length + 1} more`);

        fireEvent.click(stub);

        const opened = container.querySelectorAll('[role="treeitem"]');

        expect(opened).toHaveLength(items.length);
        expect(opened[0]).toHaveAttribute('data-node-id', `n${items.length - 1}`);
        expect(opened[opened.length - 1]).toHaveAttribute('aria-expanded', 'false');
    });
});

describe('RunTree review fixes', () => {
    /*
     | A folded branch's button takes the colour of the most urgent status it
     | hides, and its icon too, so a reader who cannot tell the colours apart
     | still sees a failure inside.
     */
    it('shows the most urgent status a folded branch hides by its icon as well as its colour', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} defaultFolded={['verify-1', 'draft']} />);

        const verify = screen.getByRole('button', { name: 'Unfold Verify, 4 inside, most urgent: Failed' });
        const draft = screen.getByRole('button', { name: 'Unfold Draft, 2 inside' });

        expect(verify.querySelector('[data-status-icon="failed"]')).not.toBeNull();
        expect(draft.querySelector('[data-status-icon="done"]')).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Fold Release notes for 4.2, 17 inside' }).querySelector('[data-status-icon]')).toBeNull();
    });

    /*
     | A stopped card says why it stopped, and a waiting card what it waits
     | on: any card whose node has a reason opens it.
     */
    it('opens the reason of a stopped or a waiting card', async () => {
        const user = userEvent.setup();

        render(<RunTree run={cancelledRun(T0)} now={T0} />);

        await user.click(within(item('Release notes for 4.3')).getAllByRole('button', { name: 'Stopped: see why' })[0]);
        expect(screen.getByRole('dialog', { name: 'Release notes for 4.3: Stopped' })).toHaveTextContent(
            'Cancelled by a person.',
        );
        await user.keyboard('{Escape}');

        render(
            <RunTree
                run={node('other', 'running', {
                    children: [node('wait', 'waiting', { reason: 'Waits on run 82 to publish.' })],
                })}
                now={T0}
            />,
        );

        await user.click(within(item('wait')).getByRole('button', { name: 'Waiting: see why' }));
        expect(screen.getByRole('dialog', { name: 'wait: Waiting' })).toHaveTextContent('Waits on run 82 to publish.');
    });

    /*
     | A run with another root id is another run: it starts with its own
     | folds, nothing the tree remembered selected, and the Tab stop on its
     | root.
     */
    it('starts a run swapped in afresh, with its own folds, nothing selected and the Tab stop on its root', async () => {
        const user = userEvent.setup();
        const { rerender } = render(<RunTree run={releaseRun(T0)} now={T0} onSelect={() => undefined} defaultFolded={['draft']} />);

        await user.click(card('Collect'));
        await user.click(screen.getByRole('button', { name: 'Unfold Draft, 2 inside' }));

        expect(item('Collect')).toHaveAttribute('aria-selected', 'true');

        rerender(
            <RunTree
                run={{ ...releaseRun(T0), id: 'run-2', name: 'Release notes for 4.5' }}
                now={T0}
                onSelect={() => undefined}
                defaultFolded={['verify-1']}
            />,
        );

        expect(item('Draft')).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getAllByRole('treeitem', { name: /^Verify,/ })[0]).toHaveAttribute('aria-expanded', 'false');
        expect(item('Collect')).toHaveAttribute('aria-selected', 'false');
        expect(item('Release notes for 4.5')).toHaveAttribute('tabindex', '0');
        expect(item('Collect')).toHaveAttribute('tabindex', '-1');
    });

    /*
     | The light of a handoff and the ring of the selection are each their
     | own, so a selected card handed work stays marked as selected.
     */
    it('keeps the selection ring on a selected card that is lit', () => {
        const run = (handoff: RunNode['handoff']) =>
            node('run', 'running', { children: [node('plan', 'done'), node('ship', 'running', { handoff })] });
        const { rerender } = render(<RunTree run={run(null)} now={T0} selectedId="ship" />);

        rerender(<RunTree run={run({ from: 'plan', text: 'Ready' })} now={T0} selectedId="ship" />);

        expect(card('ship')).toHaveAttribute('data-lit', 'true');
        expect(card('ship')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');
    });

    it('holds only tree items in each group, the lit bus included', () => {
        const run = (handoff: RunNode['handoff']) =>
            node('run', 'running', { children: [node('plan', 'done'), node('ship', 'running', { handoff })] });
        const { container, rerender } = render(<RunTree run={run(null)} now={T0} />);

        rerender(<RunTree run={run({ from: 'plan', text: 'Ready' })} now={T0} />);

        expect(container.querySelector('[data-part="bus-lit"]')).not.toBeNull();
        container.querySelectorAll('[role="group"]').forEach((group) =>
            expect([...group.children].map((child) => child.tagName)).toEqual([...group.children].map(() => 'LI')),
        );
    });

    /*
     | A time of day alone is ambiguous for a span that crosses midnight, or
     | lasts days: the title then dates both ends, and gives the year when
     | they fall in different years.
     */
    it('dates the ends of a time’s title when they fall on different days', () => {
        const late = Date.UTC(2026, 11, 21, 23, 0, 0);
        const newYear = Date.UTC(2025, 11, 31, 23, 0, 0);

        render(
            <RunTree
                run={node('run', 'done', {
                    children: [
                        node('night', 'done', { start: late, end: late + 2 * 3_600_000 }),
                        node('day', 'done', { start: late + 2 * 3_600_000, end: late + 3 * 3_600_000 }),
                        node('year', 'done', { start: newYear, end: newYear + 2 * 3_600_000 }),
                        node('still', 'running', { start: late }),
                    ],
                })}
                now={T0}
                timeZone="UTC"
            />,
        );

        const title = (name: string) => card(name).querySelector('[data-part="time"]')!.getAttribute('title');

        expect(title('night')).toBe('From Dec 21, 11:00:00 PM to Dec 22, 1:00:00 AM');
        expect(title('day')).toBe('From 1:00:00 AM to 2:00:00 AM');
        expect(title('year')).toBe('From Dec 31, 2025, 11:00:00 PM to Jan 1, 2026, 1:00:00 AM');
        expect(title('still')).toBe('From Dec 21, 11:00:00 PM, still going');
    });

    /*
     | A number past what a Date holds, such as epoch nanoseconds, is no
     | moment: one leaf's start used to roll up into every card over it and
     | crash the whole tree as its title was written.
     */
    it.each([
        ['1e20', 1e20],
        ['9e15', 9e15],
        ['-1e20', -1e20],
        ['epoch nanoseconds', 1_766_412_187_000_000_000],
    ])('renders a run one of whose starts is %s', (_case, start) => {
        render(
            <RunTree
                run={node('run', 'running', { start: T0, children: [node('leaf', 'done', { start, end: T0 + 10_000 })] })}
                now={T0 + 60_000}
            />,
        );

        expect(card('leaf').querySelector('[data-part="time"]')).toBeNull();
        expect(card('run').querySelector('[data-part="time"]')).toHaveTextContent('1m 00s');
    });

    /*
     | A host may send a status this library does not know yet, or a key of
     | a plain object. Its card draws a neutral icon and the status's own
     | name, and a folded branch ranks it below every status it knows.
     */
    it.each(['paused', '__proto__', 'constructor', 'hasOwnProperty'])(
        'draws a card whose status, %s, it does not know',
        async (status) => {
            const user = userEvent.setup();

            render(
                <RunTree
                    run={node('run', 'running', {
                        children: [node('odd', status as RunStatus, { children: [node('inner', status as RunStatus)] })],
                    })}
                    now={T0}
                />,
            );

            expect(item('odd')).toHaveAttribute('aria-label', `odd, ${status}`);
            expect(within(card('odd')).getByText(status)).toBeInTheDocument();

            await user.click(screen.getByRole('button', { name: 'Fold odd, 1 inside' }));

            expect(screen.getByRole('button', { name: `Unfold odd, 1 inside, most urgent: ${status}` })).toHaveAttribute(
                'data-status',
                status,
            );
        },
    );

    /*
     | Text from the data is the host's, and may hold bidirectional controls.
     | Each piece is isolated, so a name ending in a right-to-left override
     | does not reverse the words after it, and the controls are left out of
     | the titles and labels a screen reader or a tooltip reads.
     */
    it('isolates text from the data, so an override in a name stays in the name', async () => {
        const user = userEvent.setup();
        const name = 'Gate\u202E';

        render(
            <RunTree
                run={node('run', 'running', {
                    children: [
                        node('gate', 'needs-person', { name, reason: 'Ship it?' }),
                        node('next', 'running', { handoff: { from: 'gate', text: 'Over to you\u2067' } }),
                    ],
                })}
                now={T0}
            />,
        );

        const gate = screen.getByRole('treeitem', { name: 'Gate, Needs you' });

        expect(within(card('next')).getByText(name)).toHaveAttribute('dir', 'auto');
        expect(within(card('next')).getByText(name)).toHaveClass('[unicode-bidi:isolate]');
        expect(card('next').querySelector('[data-part="handoff"]')).toHaveAttribute('title', '\u2068Gate\u2069: \u2068Over to you\u2069');

        await user.click(within(gate).getByRole('button', { name: 'Needs you: see what is asked' }));

        const title = screen.getByRole('dialog').querySelector('[data-slot="dialog-title"]')!;

        expect(title.querySelector('[dir="auto"]')).toHaveTextContent(name);
        expect(title).toHaveTextContent(`${name}: Needs you`);
        expect(title.lastChild).toHaveProperty('nodeType', Node.TEXT_NODE);
    });

    /*
     | One update can bring many handoffs, or a long one. The live region
     | reads out the first three, each cut to 200 characters, and counts the
     | rest, so a screen reader is not flooded.
     */
    it('reads out the first three handoffs that arrive together, each cut short, and counts the rest', () => {
        const run = (text: string | null) =>
            node('run', 'running', {
                children: ['a', 'b', 'c', 'd', 'e'].map((id) =>
                    node(id, 'done', { handoff: text === null ? null : { from: 'run', text: `${text} ${id}` } }),
                ),
            });
        const { container, rerender } = render(<RunTree run={run(null)} now={T0} />);
        const announcer = container.querySelector('[data-slot="run-tree-announcer"]')!;

        rerender(<RunTree run={run('x'.repeat(300))} now={T0} />);

        const said = announcer.textContent!;
        const sentences = said.split(/(?<=[.…]) (?=Handoff|And)/);

        expect(sentences).toHaveLength(4);
        expect(sentences.slice(0, 3).every((sentence) => sentence.startsWith('Handoff from run to ') && sentence.length <= 200)).toBe(true);
        expect(sentences[3]).toBe('And 2 more.');
    });

    /*
     | The story focuses its first card the way a person would, by Tab, so
     | the focus is taken inside act() and React warns of nothing.
     */
    it('walks the KeyboardWalk story with no act() warning', async () => {
        const error = vi.spyOn(console, 'error');
        const { KeyboardWalk } = composeStories(stories);

        try {
            const { container } = render(<KeyboardWalk />);

            await KeyboardWalk.play?.({ canvasElement: container });

            expect(error.mock.calls.filter(([message]) => String(message).includes('act('))).toEqual([]);
        } finally {
            error.mockRestore();
        }
    });
});

/*
 | Round 2. Whether a branch is folded is decided as the tree draws, from
 | the person's own opens and closes and otherwise from the default rule:
 | 64 levels under the card the tree is drawn from, or a branch that would
 | take the tree past 2,000 cards. A run that grows deep or wide in an
 | update is folded in the same commit, never drawn open first.
 */
describe('RunTree folding, decided as it draws', () => {
    /** A chain `depth` nodes under its root, `n0`, each the only child of the one over it. */
    const deepChain = (depth: number, prefix = 'n'): RunNode => {
        let current = node(`${prefix}${depth}`, 'running', { start: T0 });

        for (let level = depth - 1; level >= 0; level -= 1) {
            current = node(`${prefix}${level}`, 'running', { start: T0, children: [current] });
        }

        return current;
    };
    const items = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const deepestLevel = (container: HTMLElement) =>
        Math.max(...items(container).map((treeitem) => Number(treeitem.getAttribute('aria-level'))));
    const top = () => screen.getByRole('tree').querySelector<HTMLElement>(':scope > [role="treeitem"]')!;

    /*
     | Stops a render once it has made more than `most` tree items, so a test
     | of the card budget fails at once rather than drawing 100,000 cards.
     */
    const drawingAtMost = <T,>(most: number, draw: () => T): T => {
        const create = Document.prototype.createElement;
        let made = 0;
        const guard = vi
            .spyOn(Document.prototype, 'createElement')
            .mockImplementation(function (this: Document, tag: string, options?: ElementCreationOptions) {
                if (tag.toLowerCase() === 'li' && ++made > most) {
                    throw new Error(`The tree drew over ${most} cards`);
                }

                return create.call(this, tag, options);
            });

        try {
            return draw();
        } finally {
            guard.mockRestore();
        }
    };

    it('keeps a deep chain folded past FOLD_DEPTH when it arrives in an update to the same run', () => {
        const { container, rerender } = render(<RunTree run={node('n0', 'running')} now={T0} />);

        rerender(<RunTree run={deepChain(1_000)} now={T0} />);

        expect(items(container)).toHaveLength(FOLD_DEPTH + 1);
    });

    it('keeps a deep chain folded past FOLD_DEPTH when it arrives as a run with another root id', () => {
        const { container, rerender } = render(<RunTree run={node('r', 'running')} now={T0} />);

        rerender(<RunTree run={deepChain(1_000)} now={T0} />);

        expect(items(container)).toHaveLength(FOLD_DEPTH + 1);
    });

    it('never draws a folded node’s new child, not even for one commit', () => {
        const run = (children?: RunNode[]) => node('r', 'running', { children: [node('b', 'running', { children })] });
        const { container, rerender } = render(<RunTree run={run()} now={T0} defaultFolded={['b']} />);
        const observer = new MutationObserver(() => undefined);

        observer.observe(container, { childList: true, subtree: true });
        rerender(<RunTree run={run([node('c', 'running')])} now={T0} defaultFolded={['b']} />);

        const added = observer
            .takeRecords()
            .flatMap((record) => [...record.addedNodes])
            .flatMap((added) =>
                added instanceof HTMLElement
                    ? [added, ...added.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter(
                          (element) => element.getAttribute('role') === 'treeitem',
                      )
                    : [],
            )
            .map((treeitem) => treeitem.dataset.nodeId);

        observer.disconnect();

        expect(added).toEqual([]);
        expect(item('b')).toHaveAttribute('aria-expanded', 'false');
    });

    it('draws at most 2,000 cards of a run 100,000 wide, its fold counting what it hides', () => {
        const run = node('r', 'running', {
            start: T0,
            children: Array.from({ length: 100_000 }, (_, i) => node(`w${i}`, 'running', { start: T0 })),
        });
        const { container } = drawingAtMost(2_000, () => render(<RunTree run={run} now={T0} />));

        expect(items(container).length).toBeLessThanOrEqual(2_000);
        expect(screen.getByRole('button', { name: /^Unfold r, 100000 inside/ })).toBeInTheDocument();
    });

    it('draws at most 2,000 cards of 400 branches each 64 deep', () => {
        const run = node('r', 'running', {
            children: Array.from({ length: 400 }, (_, branch) => deepChain(63, `b${branch}-`)),
        });
        const { container } = drawingAtMost(2_000, () => render(<RunTree run={run} now={T0} />));
        const folded = container.querySelectorAll('[data-part="fold"][aria-expanded="false"]');

        expect(items(container).length).toBeLessThanOrEqual(2_000);
        expect(folded.length).toBeGreaterThan(0);
        expect(folded[0]).toHaveAccessibleName(/^Unfold b\d+-\d+, \d+ inside/);

        /* A person can open a branch the budget folded: what it holds is drawn, under a budget of its own. */
        const before = items(container).length;
        const inside = Number(/, (\d+) inside/.exec(folded[0].getAttribute('aria-label')!)![1]);

        fireEvent.click(folded[0]);

        expect(items(container)).toHaveLength(before + inside);
    });

    /*
     | A branch the person opens draws all its children, and the budget
     | starts afresh under them, so one click cannot draw a whole subtree of
     | thousands of branches open.
     */
    it('draws all the children of a branch the person opens, and folds under them past 2,000', () => {
        const run = node('r', 'running', {
            children: [
                node('x', 'running', {
                    children: Array.from({ length: 2_100 }, (_, i) =>
                        node(`c${i}`, 'running', { children: [node(`g${i}`, 'running')] }),
                    ),
                }),
            ],
        });
        const { container } = render(<RunTree run={run} now={T0} />);

        expect(items(container)).toHaveLength(2);

        fireEvent.click(screen.getByRole('button', { name: /^Unfold x, 4200 inside/ }));

        expect(items(container)).toHaveLength(2 + 2_100);
        expect(screen.getByRole('button', { name: /^Unfold c0, 1 inside/ })).toBeInTheDocument();
    });

    /*
     | The budget is counted as if every branch the person folded were open,
     | so folding one never opens another by itself.
     */
    it('keeps a branch the budget folded folded when the person folds another', () => {
        const leaves = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => node(`${prefix}${i}`, 'done'));
        const run = node('r', 'running', {
            children: [node('a', 'running', { children: leaves('a', 1_500) }), node('b', 'running', { children: leaves('b', 1_000) })],
        });
        const { container } = render(<RunTree run={run} now={T0} />);

        expect(items(container)).toHaveLength(1_503);

        fireEvent.click(screen.getByRole('button', { name: /^Fold a, 1500 inside/ }));

        expect(items(container)).toHaveLength(3);
        expect(screen.getByRole('button', { name: /^Unfold b, 1000 inside/ })).toBeInTheDocument();
    });

    /*
     | A branch 64 levels down does not open in place, as React would then
     | recurse past 64 levels: it opens from there, the tree drawn from that
     | card, under a row of the levels above it.
     */
    it('opens a branch at FOLD_DEPTH from there, under the levels above it, and goes back up', async () => {
        const user = userEvent.setup();
        const { container } = render(<RunTree run={deepChain(1_000)} now={T0} />);

        await user.click(screen.getByRole('button', { name: /^Open from n64, 936 more nested/ }));

        expect(top()).toHaveAttribute('data-node-id', 'n64');
        expect(top()).toHaveAttribute('aria-level', '1');
        expect(top()).toHaveFocus();
        expect(items(container)).toHaveLength(FOLD_DEPTH + 1);

        const levels = screen.getByRole('navigation', { name: 'Levels above n64' });

        expect(within(levels).getAllByRole('button').map((button) => button.textContent)).toEqual([
            'Back to the top',
            'n61',
            'n62',
            'n63',
        ]);
        expect(levels).toHaveTextContent('60 more levels');

        await user.click(within(levels).getByRole('button', { name: 'n63' }));

        expect(top()).toHaveAttribute('data-node-id', 'n63');
        expect(top()).toHaveFocus();

        await user.click(screen.getByRole('button', { name: 'Back to the top' }));

        expect(top()).toHaveAttribute('data-node-id', 'n0');
        expect(screen.queryByRole('navigation')).toBeNull();
    });

    /*
     | Each opening draws 65 new cards, which jsdom takes a tenth of a second
     | to do alone, and ten times that on a busy machine: 20 here, 1,280
     | levels down, well past the 460 at which jsdom's React overflowed. The
     | 1,000 in headless Chromium are in the PR's Round 2 notes.
     */
    it('opens a branch at FOLD_DEPTH from there with Right, keeping focus on its card', async () => {
        const user = userEvent.setup();
        const { container } = render(<RunTree run={deepChain(200)} now={T0} />);

        act(() => items(container).at(-1)!.focus());
        await user.keyboard('{ArrowRight}');

        expect(top()).toHaveAttribute('data-node-id', 'n64');
        expect(top()).toHaveFocus();
        expect(deepestLevel(container)).toBe(FOLD_DEPTH + 1);
    });

    it('never draws past FOLD_DEPTH levels, however many times a deep branch is opened', () => {
        const { container } = render(<RunTree run={deepChain(FOLD_DEPTH * 20 + FOLD_DEPTH)} now={T0} />);

        for (let click = 0; click < 20; click += 1) {
            const deepest = items(container).at(-1)!;

            fireEvent.click(deepest.querySelector<HTMLElement>(':scope > [data-slot="run-tree-card"] [data-part="fold"]')!);

            expect(deepestLevel(container)).toBeLessThanOrEqual(FOLD_DEPTH + 1);
        }

        expect(top()).toHaveAttribute('data-node-id', `n${FOLD_DEPTH * 20}`);
    });

    /*
     | Drawn from there, n64 is the top card, and the person folds and opens
     | it. Back at the top, n64 is FOLD_DEPTH levels down again, so it folds,
     | though the person opened it: a person who did this level after level
     | would otherwise draw a deeper tree each time.
     */
    it('keeps a branch the person opened folded once it is FOLD_DEPTH down again, after going back to the top', () => {
        const { container } = render(<RunTree run={deepChain(300)} now={T0} />);
        const foldOf = (id: string) =>
            container.querySelector<HTMLElement>(`[data-node-id="${id}"] > [data-slot="run-tree-card"] [data-part="fold"]`)!;

        fireEvent.click(screen.getByRole('button', { name: /^Open from n64, / }));

        expect(top()).toHaveAttribute('data-node-id', 'n64');

        fireEvent.click(foldOf('n64'));

        expect(top()).toHaveAttribute('aria-expanded', 'false');

        fireEvent.click(foldOf('n64'));

        expect(top()).toHaveAttribute('aria-expanded', 'true');

        fireEvent.click(within(screen.getByRole('navigation', { name: 'Levels above n64' })).getByRole('button', { name: 'Back to the top' }));

        expect(top()).toHaveAttribute('data-node-id', 'n0');
        expect(deepestLevel(container)).toBe(FOLD_DEPTH + 1);
    });
});

/*
 | A run's data comes from a host, and a JSON API may send a null, a
 | number or nothing where a string goes. A card draws it as text, or, with
 | no name to show, takes its id as its name. A child that is no node with
 | an id is left out.
 */
describe('RunTree on data that is not a string', () => {
    it.each([
        ['null', null, 'a'],
        ['a number', 42, '42'],
        ['missing', undefined, 'a'],
    ])('draws a card whose name is %s, named by its id when it has none', (_case, name, shown) => {
        const child = { ...node('a', 'done'), name } as unknown as RunNode;

        if (name === undefined) {
            delete (child as Partial<RunNode>).name;
        }

        render(<RunTree run={node('run', 'done', { children: [child] })} now={T0} />);

        expect(screen.getAllByRole('treeitem')).toHaveLength(2);
        expect(item(shown)).toHaveAccessibleName(`${shown}, Done`);
        expect(within(card(shown)).getByText(shown)).toHaveAttribute('dir', 'auto');
    });

    it('draws an activity that is a number, and leaves out a child that is no node with an id', () => {
        const run = node('run', 'done', {
            children: [{ ...node('c', 'running'), activity: 7 }, {}, [], { id: null, name: 'x' }] as unknown as RunNode[],
        });

        render(<RunTree run={run} now={T0} />);

        expect(screen.getAllByRole('treeitem')).toHaveLength(2);
        expect(card('c').querySelector('[data-part="activity"]')).toHaveTextContent('7');
    });

    it('names a run that has no name by its label, and its card by its id', () => {
        render(<RunTree label="Run" run={{ id: 'r', status: 'done' } as RunNode} now={T0} />);

        expect(screen.getByRole('tree', { name: 'Run' })).toBeInTheDocument();
        expect(item('r')).toHaveAccessibleName('r, Done');
    });
});

describe('RunTree review fixes, round 2', () => {
    /*
     | The warning about ids given twice is for development. A production
     | build does none of its work, and a run with thousands of them gets a
     | short warning, its ids' controls written as escapes.
     */
    describe('the warning about ids given twice', () => {
        const run = (count: number) =>
            node('r', 'running', {
                children: ['a\u202Eb', 'c\nd', ...Array.from({ length: count }, (_, i) => `d${i}`)].flatMap((id) => [
                    node(id, 'done'),
                    node(id, 'done'),
                ]),
            });

        afterEach(() => {
            vi.unstubAllEnvs();
            vi.restoreAllMocks();
        });

        it('names at most 20 ids, then counts the rest, its controls written as escapes', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

            render(<RunTree run={run(50_000)} now={T0} defaultFolded={['r']} />);

            const message = String(warn.mock.calls[0]?.[0]);

            expect(warn).toHaveBeenCalledTimes(1);
            expect(message.length).toBeLessThan(2_000);
            expect(message).toContain('"a\\u{202E}b", "c\\u{A}d", "d0"');
            expect(message).toContain('and 49982 more');
            expect(message).not.toMatch(/[\u202A-\u202E\u2066-\u2069\n]/);
        });

        it('builds no message in production', () => {
            vi.stubEnv('NODE_ENV', 'production');

            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const stringify = vi.spyOn(JSON, 'stringify');

            render(<RunTree run={run(10)} now={T0} defaultFolded={['r']} />);

            expect(warn).not.toHaveBeenCalled();
            expect(stringify.mock.calls.filter(([value]) => Array.isArray(value) && value.includes('d0'))).toEqual([]);
        });
    });

    /*
     | A title that joins a name with words of the tree's own sets the name
     | apart (U+2068 to U+2069), so a right-to-left name, or one ending in a
     | right-to-left mark, does not move the count or the colon.
     */
    it('isolates names in the fold button’s and the handoff’s titles, so the count and the colon keep their place', () => {
        const kids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => node(`${prefix}${i}`, 'done'));
        const run = (handoff?: RunNode['handoff']) =>
            node('run', 'running', {
                children: [
                    node('he', 'running', { name: '\u05D1\u05E0\u05D9\u05D4', children: kids('h', 3) }),
                    node('rlm', 'done', { name: 'Build\u200F', children: kids('b', 12) }),
                    node('next', 'running', { handoff }),
                ],
            });
        const { rerender } = render(<RunTree run={run()} now={T0} defaultFolded={['rlm']} />);

        rerender(<RunTree run={run({ from: 'he', text: 'Ready\u200F' })} now={T0} defaultFolded={['rlm']} />);

        const fold = (id: string) =>
            screen
                .getByRole('tree')
                .querySelector(`[data-node-id="${id}"] > [data-slot="run-tree-card"] [data-part="fold"]`)!;

        expect(fold('he')).toHaveAttribute('title', 'Fold \u2068\u05D1\u05E0\u05D9\u05D4\u2069, 3 inside');
        expect(fold('rlm')).toHaveAttribute('title', 'Unfold \u2068Build\u2069, 12 inside');
        expect(fold('rlm')).toHaveAccessibleName('Unfold Build, 12 inside');
        expect(card('next').querySelector('[data-part="handoff"]')).toHaveAttribute(
            'title',
            '\u2068\u05D1\u05E0\u05D9\u05D4\u2069: \u2068Ready\u2069',
        );
    });
});

describe('RunTree handoffs as the data changes', () => {
    const run = (id: string, handoffs: Partial<Record<string, RunNode['handoff']>> = {}) =>
        node(id, 'running', {
            children: [
                node('plan', 'done', { handoff: handoffs.plan }),
                node('build', 'running', {
                    handoff: handoffs.build,
                    children: [node('write', 'done', { handoff: handoffs.write }), node('check', 'running', { handoff: handoffs.check })],
                }),
                node('ship', 'not-started', { handoff: handoffs.ship }),
            ],
        });
    const empty = (id: string) => node(id, 'running', { children: [] });
    const litCards = (container: HTMLElement) =>
        [...container.querySelectorAll('[data-slot="run-tree-card"][data-lit]')].map((element) =>
            element.closest('[role="treeitem"]')!.getAttribute('data-node-id'),
        );

    /*
     | A giver that writes its handoff as it goes sends a longer text in each
     | update. It is one handoff: it lights and is read out once, when it
     | first arrives, and its card shows the latest text. Half the updates
     | come while it is still lit and half after its light has gone out.
     */
    it('lights and announces a handoff once while its text grows over 20 updates, and shows the latest text', () => {
        vi.useFakeTimers();

        const { container, rerender } = render(<RunTree run={run('run')} now={T0} />);
        const announcer = container.querySelector('[data-slot="run-tree-announcer"]')!;
        const seen: { lit: boolean; said: string }[] = [];
        const look = () => seen.push({ lit: card('ship').hasAttribute('data-lit'), said: announcer.textContent ?? '' });
        let text = 'Ready';

        rerender(<RunTree run={run('run', { ship: { from: 'plan', at: at(1), text } })} now={T0} />);
        look();

        for (let update = 0; update < 20; update += 1) {
            act(() => vi.advanceTimersByTime(update % 2 === 0 ? 300 : 3_000));
            look();
            text += ' and more';
            rerender(<RunTree run={run('run', { ship: { from: 'plan', at: at(1), text } })} now={T0} />);
            look();
        }

        const lights = seen.filter(({ lit }, step) => lit && !seen[step - 1]?.lit).length;
        const said = seen.filter(({ said: words }, step) => words !== '' && words !== seen[step - 1]?.said).map(({ said: words }) => words);

        expect(lights).toBe(1);
        expect(said).toEqual(['Handoff from plan to ship: Ready.']);
        expect(card('ship').querySelector('[data-part="handoff"]')).toHaveTextContent(`plan: ${text}`);
    });

    /*
     | A page often draws the run before its stages load: a root with no
     | children. The data that fills it is the run's history, not news, and
     | only a handoff after it lights.
     */
    it('lights and announces nothing for the data that fills a run drawn empty, and lights a handoff after it', () => {
        const { container, rerender } = render(<RunTree run={empty('run')} now={T0} />);
        const announcer = container.querySelector('[data-slot="run-tree-announcer"]')!;

        rerender(<RunTree run={run('run', { ship: { from: 'plan', text: 'Ready' }, check: { from: 'write' } })} now={T0} />);

        expect(litCards(container)).toEqual([]);
        expect(container.querySelector('[data-part="bus-lit"]')).toBeNull();
        expect(announcer).toHaveTextContent(/^$/);

        rerender(
            <RunTree
                run={run('run', { ship: { from: 'plan', text: 'Ready' }, check: { from: 'write' }, build: { from: 'plan', text: 'Go' } })}
                now={T0}
            />,
        );

        expect(litCards(container)).toEqual(['build']);
        expect(announcer).toHaveTextContent('Handoff from plan to build: Go.');
    });

    /*
     | A page that switches to another run may draw it empty while it loads.
     | The data that fills it is that run's history too.
     */
    it('lights and announces nothing for the data that fills a run switched to while empty, and lights a handoff after it', () => {
        const { container, rerender } = render(<RunTree run={run('run', { ship: { from: 'plan' } })} now={T0} />);
        const announcer = container.querySelector('[data-slot="run-tree-announcer"]')!;

        rerender(<RunTree run={empty('run-2')} now={T0} />);
        rerender(<RunTree run={run('run-2', { ship: { from: 'build', text: 'Two files' }, check: { from: 'write' } })} now={T0} />);

        expect(litCards(container)).toEqual([]);
        expect(container.querySelector('[data-part="bus-lit"]')).toBeNull();
        expect(announcer).toHaveTextContent(/^$/);

        rerender(
            <RunTree
                run={run('run-2', { ship: { from: 'build', text: 'Two files' }, check: { from: 'write' }, plan: { from: 'build', text: 'Again' } })}
                now={T0}
            />,
        );

        expect(litCards(container)).toEqual(['plan']);
        expect(announcer).toHaveTextContent('Handoff from build to plan: Again.');
    });
});

describe('RunTree buttons that answer or steer, held until the host moves on', () => {
    const gateRun = (status: RunStatus, extra: Partial<RunNode> = {}, id = 'run') =>
        node(id, 'running', {
            start: at(0),
            children: [
                node('gate', status, {
                    start: at(0),
                    end: status === 'failed' || status === 'stopped' ? at(5) : undefined,
                    reason: 'Ship it?',
                    ...extra,
                }),
            ],
        });
    const status = (name: string) => within(card(name)).getByRole('button', { name: /: see (why|what is asked)$/ });
    /** Sets the guard's clock to `ms` and keeps it there. */
    const clockAt = (ms: number) => vi.mocked(clickClock.now).mockImplementation(() => ms);

    it('sends one stop for a double click on Stop while the host waits, and none for a later click', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        render(<RunTree run={gateRun('running')} now={T0} onSteer={(_node, steer) => onSteer(steer.type)} />);

        await user.dblClick(within(card('gate')).getByRole('button', { name: 'Stop gate' }));
        await user.click(within(card('gate')).getByRole('button', { name: /^Stop/ }));

        expect(onSteer.mock.calls).toEqual([['stop']]);
    });

    it('sends one approve for a double click on the dialog’s Approve, and none once it is opened again', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();

        render(<RunTree run={gateRun('needs-person')} now={T0} onAnswer={(_node, answer) => onAnswer(answer)} />);

        await user.click(status('gate'));
        await user.dblClick(screen.getByRole('button', { name: 'Approve' }));
        await user.click(status('gate'));

        expect(screen.getByRole('button', { name: 'Approving…' })).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByRole('button', { name: 'Reject' })).toHaveAttribute('aria-disabled', 'true');

        await user.click(screen.getByRole('button', { name: 'Approving…' }));
        await user.click(screen.getByRole('button', { name: 'Reject' }));

        expect(onAnswer.mock.calls).toEqual([['approve']]);
    });

    /*
     | The second click of a double click on a card's status lands where the
     | dialog's first answer has just appeared: the answers take no pointer's
     | click for half a second after the dialog opens.
     */
    it('takes a pointer’s click on Stop or on the dialog’s Approve only once it has stood half a second', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const onSteer = vi.fn();
        let ms = 0;

        vi.mocked(clickClock.now).mockImplementation(() => ms);
        render(
            <RunTree
                run={gateRun('needs-person')}
                now={T0}
                onAnswer={(_node, answer) => onAnswer(answer)}
                onSteer={(_node, steer) => onSteer(steer.type)}
            />,
        );

        await user.click(within(card('gate')).getByRole('button', { name: 'Stop gate' }));
        await user.click(status('gate'));
        await user.click(screen.getByRole('button', { name: 'Approve' }));

        expect(onSteer).not.toHaveBeenCalled();
        expect(onAnswer).not.toHaveBeenCalled();

        ms += SETTLE_MS;
        await user.click(screen.getByRole('button', { name: 'Approve' }));

        /* The dialog that closed stood over the card: its Stop waits half a second again. */
        ms += SETTLE_MS;
        await user.click(within(card('gate')).getByRole('button', { name: 'Stop gate' }));

        expect(onAnswer.mock.calls).toEqual([['approve']]);
        expect(onSteer.mock.calls).toEqual([['stop']]);
    });

    it('takes a key press on Stop or on the dialog’s Approve at once, however new the button', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const onSteer = vi.fn();

        clockAt(0);
        render(
            <RunTree
                run={gateRun('needs-person')}
                now={T0}
                onAnswer={(_node, answer) => onAnswer(answer)}
                onSteer={(_node, steer) => onSteer(steer.type)}
            />,
        );

        act(() => within(card('gate')).getByRole('button', { name: 'Stop gate' }).focus());
        await user.keyboard('{Enter}');
        act(() => status('gate').focus());
        await user.keyboard('{Enter}');
        await user.tab();
        expect(screen.getByRole('button', { name: 'Approve' })).toHaveFocus();
        await user.keyboard('{Enter}');

        expect(onSteer.mock.calls).toEqual([['stop']]);
        expect(onAnswer.mock.calls).toEqual([['approve']]);
    });

    /*
     | A dialog closed with Escape stays mounted as it fades out, and a press
     | on the status then opens it again, still mounted: its answers or Retry
     | have stood since it first opened, and its close made them wait from
     | then. They wait half a second from this opening, as from any other.
     */
    it.each([
        { status: 'needs-person' as const, button: 'Approve', sent: 'approve' },
        { status: 'failed' as const, button: 'Retry', sent: 'retry' },
    ])('takes a pointer’s click on $button only half a second after the dialog opened again as it faded out', async ({ status: given, button, sent }) => {
        onTestFinished(holdFadeOut());
        onTestFinished(renderBetweenClickListeners());
        const user = userEvent.setup();
        const onAction = vi.fn();
        let ms = 0;

        vi.mocked(clickClock.now).mockImplementation(() => ms);
        render(
            <RunTree
                run={gateRun(given)}
                now={T0}
                onAnswer={(_node, answer) => onAction(answer)}
                onSteer={(_node, steer) => onAction(steer.type)}
            />,
        );

        // Found first: the closing dialog still hides the rest of the page from assistive technology.
        const opener = status('gate');

        await user.click(opener);
        ms = 10_000;
        await user.keyboard('{Escape}');
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');

        ms = 10_150;
        await user.click(opener);
        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');

        // Half a second after the dialog closed, but not after it opened again.
        ms = 10_550;
        await user.click(screen.getByRole('button', { name: button }));
        expect(onAction).not.toHaveBeenCalled();

        ms = 10_150 + SETTLE_MS;
        await user.click(screen.getByRole('button', { name: button }));
        expect(onAction.mock.calls).toEqual([[sent]]);
    });

    it('opens on what is asked when the dialog opens again as it fades out, as any opening does', async () => {
        onTestFinished(holdFadeOut());
        onTestFinished(renderBetweenClickListeners());
        const user = userEvent.setup();

        render(<RunTree run={gateRun('needs-person')} now={T0} onAnswer={vi.fn()} />);
        const opener = status('gate');

        await user.click(opener);
        await user.keyboard('{Escape}');
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
        await user.click(opener);

        const dialog = screen.getByRole('dialog', { name: 'gate: Needs you' });

        expect(dialog).toHaveAttribute('data-state', 'open');
        // Not the status, behind the dialog and hidden from assistive technology, where Enter would close the dialog.
        expect(within(dialog).getByText('Ship it?').closest('[data-slot="dialog-description"]')).toHaveFocus();
    });

    it('takes an answer again once the app passes a new answerError, and shows it on the card', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const shown = gateRun('needs-person');
        const view = (answerError?: string) => (
            <RunTree run={shown} now={T0} onAnswer={(_node, answer) => onAnswer(answer)} answerError={answerError} />
        );
        const { rerender } = render(view());

        await user.click(status('gate'));
        await user.click(screen.getByRole('button', { name: 'Approve' }));
        rerender(view('The server did not take the answer.'));

        expect(within(card('gate')).getByRole('alert')).toHaveTextContent('The answer was not taken');
        expect(within(card('gate')).getByRole('alert')).toHaveTextContent('The server did not take the answer.');

        await user.click(status('gate'));
        expect(screen.getByRole('button', { name: 'Approve' })).not.toHaveAttribute('aria-disabled');
        await user.click(screen.getByRole('button', { name: 'Approve' }));

        expect(onAnswer.mock.calls).toEqual([['approve'], ['approve']]);
    });

    it('takes Retry again once the app passes a new steerError, and shows it on the card', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const view = (shown: RunNode, steerError?: string) => (
            <RunTree run={shown} now={T0} onSteer={(_node, steer) => onSteer(steer.type)} steerError={steerError} />
        );
        const { rerender } = render(view(gateRun('failed')));

        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));
        expect(within(card('gate')).getByRole('button', { name: 'Retrying gate…' })).toHaveAttribute('aria-disabled', 'true');
        await user.click(within(card('gate')).getByRole('button', { name: 'Retrying gate…' }));

        rerender(view(gateRun('failed'), 'The server did not take the retry.'));

        expect(within(card('gate')).getByRole('alert')).toHaveTextContent('The step was not steered');
        expect(within(card('gate')).getByRole('alert')).toHaveTextContent('The server did not take the retry.');

        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));

        expect(onSteer.mock.calls).toEqual([['retry'], ['retry']]);
    });

    /*
     | An error from before anything was sent in this run, or from another
     | run, has no card to stand beside: it shows over the tree.
     */
    it('shows an error with nothing sent in this run in an alert over the tree', () => {
        render(
            <RunTree
                run={gateRun('needs-person')}
                now={T0}
                onAnswer={vi.fn()}
                onSteer={vi.fn()}
                answerError="The gate was answered elsewhere."
                steerError="The server is away."
            />,
        );

        const alerts = screen.getAllByRole('alert');

        expect(alerts.map((alert) => alert.textContent)).toEqual([
            'The answer was not takenThe gate was answered elsewhere.',
            'The step was not steeredThe server is away.',
        ]);
        expect(alerts.every((alert) => alert.closest('[role="tree"]') === null)).toBe(true);
    });

    /*
     | A host that retries without a new attempt number moves the card on
     | and back: failed, running, failed again. Each time the card moves on,
     | what was sent to it is done with.
     */
    it('takes Retry and Stop again once the card has moved on, even with no new attempt', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const view = (shown: RunStatus) => <RunTree run={gateRun(shown)} now={T0} onSteer={(_node, steer) => onSteer(steer.type)} />;
        const { rerender } = render(view('running'));

        await user.click(within(card('gate')).getByRole('button', { name: 'Stop gate' }));
        rerender(view('stopped'));
        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));
        rerender(view('running'));
        await user.click(within(card('gate')).getByRole('button', { name: 'Stop gate' }));
        rerender(view('failed'));
        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));
        rerender(view('running'));
        rerender(view('failed'));
        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));

        expect(onSteer.mock.calls).toEqual([['stop'], ['retry'], ['stop'], ['retry'], ['retry']]);
    });

    it('takes an answer again once the gate moves on to another visit or attempt', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const view = (extra: Partial<RunNode>) => (
            <RunTree run={gateRun('needs-person', extra)} now={T0} onAnswer={(_node, answer) => onAnswer(answer)} />
        );
        const { rerender } = render(view({}));

        await user.click(status('gate'));
        await user.click(screen.getByRole('button', { name: 'Approve' }));
        rerender(view({ visit: 2 }));
        await user.click(status('gate'));
        await user.click(screen.getByRole('button', { name: 'Reject' }));
        rerender(view({ visit: 2, attempt: 2 }));
        await user.click(status('gate'));
        await user.click(screen.getByRole('button', { name: 'Approve' }));

        expect(onAnswer.mock.calls).toEqual([['approve'], ['reject'], ['approve']]);
    });

    /*
     | Another run is drawn afresh: nothing sent to the run before holds its
     | buttons, and they wait half a second again for a pointer's click.
     */
    it('starts afresh on a switch to another run with the same ids', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        let ms = 0;

        vi.mocked(clickClock.now).mockImplementation(() => ms);

        const view = (id: string) => <RunTree run={gateRun('failed', {}, id)} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />;
        const { rerender } = render(view('run-1'));

        ms += 1_000;
        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));
        expect(within(card('gate')).getByRole('button', { name: 'Retrying gate…' })).toBeInTheDocument();

        rerender(view('run-2'));

        expect(within(card('gate')).getByRole('button', { name: 'Retry gate' })).not.toHaveAttribute('aria-disabled');

        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));
        expect(onSteer.mock.calls).toEqual([['gate', 'retry']]);

        ms += SETTLE_MS;
        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));
        expect(onSteer.mock.calls).toEqual([
            ['gate', 'retry'],
            ['gate', 'retry'],
        ]);
    });

    /*
     | A card that unfolds beside a Stop widens its branch and pushes the
     | Stop along, under a pointer aimed at something else. jsdom lays
     | nothing out, so where the Stop stands is given here: it moves 300px
     | once the card beside it unfolds.
     */
    describe('a button that moves under the pointer', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        it('takes no pointer’s click on a Stop for half a second after a card unfolding beside it moves it', async () => {
            const user = userEvent.setup();
            const onSteer = vi.fn();
            let ms = 0;

            vi.mocked(clickClock.now).mockImplementation(() => ms);
            vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
                const unfolded = document.querySelector('[data-node-id="left"]')?.getAttribute('aria-expanded') === 'true';
                const x = this.getAttribute('aria-label') === 'Stop build' ? (unfolded ? 600 : 300) : 0;

                return { x, y: 40, left: x, top: 40, right: x + 60, bottom: 68, width: 60, height: 28, toJSON: () => ({}) } as DOMRect;
            });

            render(
                <RunTree
                    run={node('run', 'running', {
                        start: at(0),
                        children: [
                            node('left', 'done', { start: at(0), end: at(1), children: [node('a', 'done'), node('b', 'done')] }),
                            node('build', 'running', { start: at(0) }),
                        ],
                    })}
                    now={T0}
                    defaultFolded={['left']}
                    onSteer={(_node, steer) => onSteer(steer.type)}
                />,
            );

            ms += 1_000;
            await user.click(within(card('left')).getByRole('button', { name: /^Unfold left/ }));
            await user.click(within(card('build')).getByRole('button', { name: 'Stop build' }));

            expect(onSteer).not.toHaveBeenCalled();

            ms += SETTLE_MS;
            await user.click(within(card('build')).getByRole('button', { name: 'Stop build' }));

            expect(onSteer.mock.calls).toEqual([['stop']]);
        });
    });
});

describe('RunTree review fixes, round 3', () => {
    const live = (id: string, extra: Partial<RunNode> = {}) => node(id, 'running', { start: at(0), ...extra });
    const ended = (id: string, status: RunStatus, extra: Partial<RunNode> = {}) => node(id, status, { start: at(0), end: at(5), ...extra });
    const status = (name: string) => within(card(name)).getByRole('button', { name: /: see (why|what is asked)$/ });
    const button = (name: string, label: string | RegExp) => within(card(name)).getByRole('button', { name: label });
    const notTaken = () =>
        [...document.querySelectorAll('[data-part="not-taken"]')].map(
            (alert) => alert.closest('[role="treeitem"]')?.getAttribute('data-node-id') ?? 'over the tree',
        );
    /*
     | A pointer's press and click, with no pointer moving over or out
     | before it: user-event sends those with no related target, which
     | React takes as the pointer leaving the page and coming back.
     */
    const press = (element: HTMLElement) => {
        fireEvent.pointerDown(element);
        fireEvent.pointerUp(element);
        fireEvent.click(element, { detail: 1 });
    };
    /** Where each element stands, as a test says: jsdom lays nothing out. */
    const placed = (where: (element: HTMLElement) => { x: number; y: number } | null) =>
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            const { x, y } = where(this) ?? { x: 0, y: 0 };

            return { x, y, left: x, top: y, right: x + 60, bottom: y + 28, width: 60, height: 28, toJSON: () => ({}) } as DOMRect;
        });
    let ms = 0;

    beforeEach(() => {
        ms = 0;
        vi.mocked(clickClock.now).mockImplementation(() => ms);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('the guard', () => {
        /* F1: the dialog's zoom moves its footer once it has mounted. */
        /*
         | F1 (PE1): the dialog's zoom moves its footer once it has mounted.
         | The dialog opens and its button is pressed with no pointer moving
         | over the tree, as in a browser, where the dialog is the tree's own
         | descendant: only the check on animationend sees the move.
         */
        it.each([
            ['Retry', ended('b', 'failed', { reason: 'Two tests failed.' }), 'retry'],
            ['Approve', live('b', { status: 'needs-person', reason: 'Ship it?' }), 'approve'],
        ] as const)('takes a pointer click on the dialog’s %s a second after it opens, once its open animation has moved the footer', (label, shown, sent) => {
            const onSend = vi.fn();
            let animating = true;

            placed((element) =>
                element.getAttribute('data-slot') === 'dialog-footer' ? (animating ? { x: 480, y: 462 } : { x: 469, y: 463 }) : null,
            );
            render(
                <RunTree
                    run={node('run', 'running', { start: at(0), children: [shown] })}
                    now={T0}
                    onAnswer={(_node, answer) => onSend(answer)}
                    onSteer={(_node, steer) => onSend(steer.type)}
                />,
            );
            ms += 1_000;
            fireEvent.click(status('b'), { detail: 1 });

            const dialog = screen.getByRole('dialog');

            ms += 200;
            animating = false;
            fireEvent.animationEnd(dialog);
            ms += 1_000;
            press(within(dialog).getByRole('button', { name: label }));

            expect(onSend.mock.calls).toEqual([[sent]]);
        });

        /* sec 3: a click aimed at the dialog lands on a Stop that stood under it. */
        it('makes a Stop under a dialog wait half a second once the host’s data closes the dialog', async () => {
            const user = userEvent.setup();
            const onSteer = vi.fn();
            const run = (gate: RunStatus) => node('run', 'running', { start: at(0), children: [live('gate', { status: gate, reason: 'Ship it?' }), live('w')] });
            const view = (gate: RunStatus) => (
                <RunTree run={run(gate)} now={T0} onAnswer={vi.fn()} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
            );
            const { rerender } = render(view('needs-person'));

            ms = 1_000;
            await user.click(status('gate'));
            ms = 2_000;
            rerender(view('running'));
            ms = 2_100;
            await user.click(button('w', 'Stop w'));

            expect(onSteer).not.toHaveBeenCalled();

            ms = 2_000 + SETTLE_MS;
            await user.click(button('w', 'Stop w'));

            expect(onSteer.mock.calls).toEqual([['w', 'stop']]);
        });

        /* sec 5: the page above the tree grows, and the run's own Stop slides under the pointer. */
        it('makes a Stop wait when the whole tree moves on the page under the pointer', () => {
            const onSteer = vi.fn();
            let shift = 0;

            placed((element) =>
                element.getAttribute('aria-label') === 'Stop a' || element.dataset.slot === 'run-tree' ? { x: 0, y: 100 + shift } : null,
            );
            const view = () => (
                <RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
            );
            const { rerender } = render(view());

            /* A draw once all is mounted, so every guard has measured its button. */
            rerender(view());
            ms = 1_000;
            fireEvent.pointerOver(card('a'));
            shift = 160;
            ms = 1_100;
            press(button('a', 'Stop a'));

            expect(onSteer).not.toHaveBeenCalled();

            ms = 1_100 + SETTLE_MS;
            press(button('a', 'Stop a'));

            expect(onSteer.mock.calls).toEqual([['a', 'stop']]);
        });

        /* R4-2 (PB): a log panel that scrolls itself as it opens above the tree does not take the tree's move away. */
        it('makes a Stop wait when the tree moves on the page, though a panel elsewhere scrolls before the press', () => {
            const onSteer = vi.fn();
            const log = document.body.appendChild(document.createElement('div'));
            let shift = 0;

            placed((element) =>
                element.getAttribute('aria-label') === 'Stop a' || element.dataset.slot === 'run-tree' ? { x: 0, y: 100 + shift } : null,
            );
            const view = () => (
                <RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
            );
            const { rerender } = render(view());

            rerender(view());
            ms = 1_000;
            fireEvent.pointerOver(card('a'));
            shift = 160;
            fireEvent.scroll(log);
            ms = 1_100;
            press(button('a', 'Stop a'));

            expect(onSteer).not.toHaveBeenCalled();
            log.remove();
        });

        /* R4-3 (PC): the host's banner closes, and the tree slides under a mouse resting outside it. */
        it('makes a Stop wait when the tree moves under a mouse that rests outside it', () => {
            /* jsdom has no PointerEvent: this one carries a pointer's type and place, as a browser's does. */
            vi.stubGlobal(
                'PointerEvent',
                class extends MouseEvent {
                    pointerType: string;

                    constructor(type: string, init: PointerEventInit = {}) {
                        super(type, init);
                        this.pointerType = init.pointerType ?? '';
                    }
                },
            );

            try {
                const onSteer = vi.fn();
                let shift = 0;

                placed((element) =>
                    element.getAttribute('aria-label') === 'Stop a' || element.dataset.slot === 'run-tree' ? { x: 0, y: 300 - shift } : null,
                );
                const view = () => (
                    <RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
                );
                const { rerender } = render(view());

                rerender(view());
                ms = 1_000;
                fireEvent.pointerMove(document.body, { pointerType: 'mouse', clientX: 30, clientY: 140 });
                shift = 160;
                ms = 1_100;
                fireEvent.pointerOver(button('a', 'Stop a'), { pointerType: 'mouse', clientX: 30, clientY: 140 });
                press(button('a', 'Stop a'));

                expect(onSteer).not.toHaveBeenCalled();
            } finally {
                vi.unstubAllGlobals();
            }
        });

        /* R4-2: a scroll of the host's pane that holds the tree takes no move, in the page and out through a shadow host. */
        it.each(['the page', 'a shadow root'])('takes a scroll of the pane that holds the tree as no move in %s', (where) => {
            const onSteer = vi.fn();
            const pane = document.body.appendChild(document.createElement('div'));
            const root = where === 'the page' ? null : inShadow();
            const mount = root?.mount ?? pane.appendChild(document.createElement('div'));
            const scope: ParentNode = root?.shadow ?? document;
            let down = 0;

            if (root !== null) {
                pane.append(root.host);
            }

            placed((element) => (element.getAttribute('aria-label') === 'Stop a' ? { x: 300, y: 400 - down } : null));
            render(
                <RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />,
                { container: mount },
            );
            ms = 1_000;
            fireEvent.pointerOver(scope.querySelector('[data-node-id="a"] > [data-slot="run-tree-card"]')!);
            down = 200;
            fireEvent.scroll(pane);
            press(scope.querySelector<HTMLElement>('[aria-label="Stop a"]')!);

            expect(onSteer.mock.calls).toEqual([['a', 'stop']]);
            pane.remove();
        });

        /* R4-4: a scroll along the tree takes no move, in the page and in a shadow root, where a scroll never reaches the window. */
        it.each(['the page', 'a shadow root'])('takes a scroll along the tree as no move in %s, so a Stop the scroll brings under the pointer counts at once', (where) => {
            const onSteer = vi.fn();
            const root = where === 'the page' ? null : inShadow();
            const scope: ParentNode = root?.shadow ?? document;
            let along = 0;

            placed((element) => (element.getAttribute('aria-label') === 'Stop a' ? { x: 300 - along, y: 100 } : null));
            render(
                <RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />,
                root === null ? undefined : { container: root.mount },
            );
            ms = 1_000;
            fireEvent.pointerOver(scope.querySelector('[data-node-id="a"] > [data-slot="run-tree-card"]')!);
            along = 200;
            fireEvent.scroll(scope.querySelector('[data-slot="run-tree-scroller"]')!);
            press(scope.querySelector<HTMLElement>('[aria-label="Stop a"]')!);

            expect(onSteer.mock.calls).toEqual([['a', 'stop']]);
        });

        /*
         | R4-1: in a shadow root, a release on the button reaches the window
         | with its target the shadow host. The press must not be taken for
         | one released elsewhere, or every guard lets every click through.
         */
        describe('in a shadow root', () => {
            it('takes no pointer click on a Stop 100 ms after a Retry turned into it (PA1)', () => {
                const onSteer = vi.fn();
                const { shadow, mount } = inShadow();
                const run = (shown: RunStatus) =>
                    node('run', 'running', { start: at(0), children: [node('a', shown, { start: at(0), ...(shown === 'failed' ? { end: at(5) } : {}) })] });
                const view = (shown: RunStatus) => <RunTree run={run(shown)} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />;
                const { rerender } = render(view('failed'), { container: mount });

                ms = 1_000;
                press(shadow.querySelector('[aria-label="Retry a"]')!);
                rerender(view('running'));
                ms = 1_100;
                press(shadow.querySelector('[aria-label="Stop a"]')!);

                expect(onSteer.mock.calls).toEqual([['a', 'retry']]);
            });

            it('takes no pointer click on the dialog’s Approve 100 ms after it opens (PA2)', () => {
                const onAnswer = vi.fn();
                const { shadow, mount } = inShadow();

                render(
                    <RunTree run={node('run', 'running', { start: at(0), children: [live('gate', { status: 'needs-person', reason: 'Ship it?' })] })} now={T0} onAnswer={(gate, answer) => onAnswer(gate.id, answer)} />,
                    { container: mount },
                );
                ms = 1_000;
                fireEvent.click(shadow.querySelector('[data-node-id="gate"] [data-part="reason"]')!, { detail: 1 });
                ms = 1_100;
                press(within(shadow.querySelector<HTMLElement>('[role="dialog"]')!).getByRole('button', { name: 'Approve' }));

                expect(onAnswer).not.toHaveBeenCalled();
            });

            it('makes a Stop under a dialog wait half a second once the host’s data closes the dialog (PA3)', () => {
                const onSteer = vi.fn();
                const { shadow, mount } = inShadow();
                const run = (gate: RunStatus) => node('run', 'running', { start: at(0), children: [live('gate', { status: gate, reason: 'Ship it?' }), live('w')] });
                const view = (gate: RunStatus) => (
                    <RunTree run={run(gate)} now={T0} onAnswer={vi.fn()} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
                );
                const { rerender } = render(view('needs-person'), { container: mount });

                ms = 1_000;
                fireEvent.click(shadow.querySelector('[data-node-id="gate"] [data-part="reason"]')!, { detail: 1 });
                ms = 2_000;
                rerender(view('running'));
                ms = 2_100;
                press(shadow.querySelector('[aria-label="Stop w"]')!);

                expect(onSteer).not.toHaveBeenCalled();
            });
        });

        /* sec 12: a draw moves nothing under a pointer that is not over the tree. */
        it('measures nothing on a draw while the pointer is away from the tree, and takes each place afresh as it comes in', async () => {
            const user = userEvent.setup();
            const onSteer = vi.fn();
            let moved = false;
            const view = (activity: string) => (
                <RunTree run={node('run', 'running', { start: at(0), children: [live('a', { activity })] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
            );

            placed((element) => (element.getAttribute('aria-label') === 'Stop a' ? { x: moved ? 600 : 300, y: 100 } : null));

            const { rerender } = render(view('One'));

            ms = 1_000;
            moved = true;
            rerender(view('Two'));
            ms = 1_100;
            await user.click(button('a', 'Stop a'));

            expect(onSteer.mock.calls).toEqual([['a', 'stop']]);
        });

        /*
         | sec 11: a sibling card that unfolds moves the Stop, and only the
         | tree's commit sees it, as the Stop's own card does not draw again.
         | The wait runs from that commit, not from the first press after it.
         */
        it('makes a Stop wait from the draw that moved it while the pointer is over the tree, not from the next press', async () => {
            const user = userEvent.setup();
            const onSteer = vi.fn();

            placed((element) => {
                const unfolded = document.querySelector('[data-node-id="left"]')?.getAttribute('aria-expanded') === 'true';

                return element.getAttribute('aria-label') === 'Stop build' ? { x: unfolded ? 600 : 300, y: 40 } : null;
            });
            render(
                <RunTree
                    run={node('run', 'running', {
                        start: at(0),
                        children: [ended('left', 'done', { children: [node('a', 'done'), node('b', 'done')] }), live('build')],
                    })}
                    now={T0}
                    defaultFolded={['left']}
                    onSteer={(_node, steer) => onSteer(steer.type)}
                />,
            );
            ms = 1_000;
            await user.click(button('left', /^Unfold left/));
            ms = 1_100;
            await user.click(button('build', 'Stop build'));

            expect(onSteer).not.toHaveBeenCalled();

            ms = 1_550;
            await user.click(button('build', 'Stop build'));

            expect(onSteer.mock.calls).toEqual([['stop']]);
        });

        /* sec 11: the second click of a double click never counts on Stop or Retry. */
        it('takes no click with a detail of 2 on a Stop that has stood a second', () => {
            const onSteer = vi.fn();

            render(<RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />);
            ms = 1_000;
            fireEvent.click(button('a', 'Stop a'), { detail: 2 });

            expect(onSteer).not.toHaveBeenCalled();
        });

        /* sec 4: a held or doubled Enter on a gate's status does not answer it before it is read. */
        it('answers nothing for a held Enter on a gate’s status, as the dialog opens on what is asked', async () => {
            const user = userEvent.setup();
            const onAnswer = vi.fn();

            render(<RunTree run={node('run', 'running', { start: at(0), children: [live('gate', { status: 'needs-person', reason: 'Ship it?' })] })} now={T0} onAnswer={(steered, answer) => onAnswer(steered.id, answer)} />);
            act(() => status('gate').focus());
            await user.keyboard('{Enter>3}');

            expect(onAnswer).not.toHaveBeenCalled();
            expect(within(screen.getByRole('dialog')).getByText('Ship it?').closest('[data-slot="dialog-description"]')).toHaveFocus();
        });

        it('ignores a click from a repeated Enter on the dialog’s Approve', () => {
            const onAnswer = vi.fn();

            render(<RunTree run={node('run', 'running', { start: at(0), children: [live('gate', { status: 'needs-person', reason: 'Ship it?' })] })} now={T0} onAnswer={(steered, answer) => onAnswer(steered.id, answer)} />);
            fireEvent.click(status('gate'), { detail: 0 });

            const approve = screen.getByRole('button', { name: 'Approve' });

            fireEvent.keyDown(approve, { key: 'Enter', repeat: true });
            fireEvent.click(approve, { detail: 0 });

            expect(onAnswer).not.toHaveBeenCalled();

            fireEvent.keyDown(approve, { key: 'Enter' });
            fireEvent.click(approve, { detail: 0 });

            expect(onAnswer.mock.calls).toEqual([['gate', 'approve']]);
        });

        it('ignores a click from a repeated Enter on the dialog’s Retry, but not a click after a held Tab', () => {
            const onSteer = vi.fn();

            render(<RunTree run={node('run', 'failed', { start: at(0), end: at(30), children: [ended('b', 'failed', { reason: 'Two tests failed.' })] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />);
            fireEvent.click(status('b'), { detail: 0 });

            const retry = within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry' });

            fireEvent.keyDown(retry, { key: 'Enter', repeat: true });
            fireEvent.click(retry, { detail: 0 });

            expect(onSteer).not.toHaveBeenCalled();

            fireEvent.keyDown(retry, { key: 'Tab', repeat: true });
            ms = 5_000;
            press(retry);

            expect(onSteer.mock.calls).toEqual([['b', 'retry']]);
        });
    });

    describe('Stop, held for a moment', () => {
        /* sec 1: a Stop that the host never answers must not stay dead. */
        it('says Stopping… for 3 s after a press, then takes another, with no steerError', () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

            const onSteer = vi.fn();
            const view = (now: number) => (
                <RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={now} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
            );
            const { rerender } = render(view(T0));

            ms = 1_000;
            fireEvent.click(button('a', 'Stop a'), { detail: 0 });

            expect(button('a', 'Stopping a…')).toHaveAttribute('aria-disabled', 'true');

            fireEvent.click(button('a', 'Stopping a…'), { detail: 0 });
            act(() => vi.advanceTimersByTime(3_000));

            expect(button('a', 'Stop a')).not.toHaveAttribute('aria-disabled');

            rerender(view(T0 + 10_000));
            ms = 11_000;
            fireEvent.click(button('a', 'Stop a'), { detail: 0 });

            expect(onSteer.mock.calls).toEqual([
                ['a', 'stop'],
                ['a', 'stop'],
            ]);
        });

        it('sends Stop again while a host keeps the same steerError (P11)', () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

            const onSteer = vi.fn();
            const view = (steerError: string | null) => (
                <RunTree
                    run={node('run', 'running', { start: at(0), children: [live('a')] })}
                    now={T0}
                    onSteer={(steered, steer) => onSteer(steered.id, steer.type)}
                    steerError={steerError}
                />
            );
            const { rerender } = render(view(null));

            fireEvent.click(button('a', 'Stop a'), { detail: 0 });
            rerender(view('Network error'));
            act(() => vi.advanceTimersByTime(3_000));
            fireEvent.click(button('a', 'Stop a'), { detail: 0 });

            for (let press = 0; press < 5; press += 1) {
                act(() => vi.advanceTimersByTime(3_000));
                fireEvent.click(button('a', /^Stop/), { detail: 0 });
            }

            /* The first two, and at least one of the next five. */
            expect(onSteer.mock.calls.length).toBeGreaterThanOrEqual(3);
        });

        /* code N3: a live card that flips between running and waiting has not moved on from Stop. */
        it('takes one Stop while the card flips between running and waiting', () => {
            const onSteer = vi.fn();
            const view = (shown: RunStatus) => (
                <RunTree run={node('run', 'running', { start: at(0), children: [live('a', { status: shown })] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
            );
            const { rerender } = render(view('running'));

            fireEvent.click(button('a', 'Stop a'), { detail: 0 });
            rerender(view('waiting'));
            fireEvent.click(button('a', /^Stop/), { detail: 0 });

            expect(onSteer.mock.calls).toEqual([['a', 'stop']]);
        });

        /* code N3 (PF): a card that goes from failed to stopped has not moved on from Retry. */
        it('takes one Retry while the card goes from failed to stopped', () => {
            const onSteer = vi.fn();
            const view = (shown: RunStatus) => (
                <RunTree run={node('run', 'running', { start: at(0), children: [ended('a', shown)] })} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} />
            );
            const { rerender } = render(view('failed'));

            fireEvent.click(button('a', 'Retry a'), { detail: 0 });
            rerender(view('stopped'));
            fireEvent.click(button('a', /^Retr/), { detail: 0 });

            expect(onSteer.mock.calls).toEqual([['a', 'retry']]);
        });
    });

    describe('a message from the host', () => {
        const twoGates = () =>
            node('run', 'running', {
                start: at(0),
                parallel: true,
                children: [live('A', { status: 'needs-person', reason: 'Ship A?' }), live('B', { status: 'needs-person', reason: 'Ship B?' })],
            });

        /*
         | sec 2 (P2): one message frees the gate sent to last when it came,
         | and shows there. The other gate still waits on its answer.
         */
        it('frees only the gate sent to last when a message comes, and keeps the other held (P2)', async () => {
            const user = userEvent.setup();
            const onAnswer = vi.fn();
            const view = (answerError: string | null) => (
                <RunTree run={twoGates()} now={T0} onAnswer={(gate, answer) => onAnswer(gate.id, answer)} answerError={answerError} />
            );
            const { rerender } = render(view(null));
            /* Opens a gate's dialog and answers it once its answers have stood a second. */
            const answer = async (gate: string, given: string) => {
                await user.click(status(gate));
                ms += 1_000;
                await user.click(screen.getByRole('button', { name: given }));
            };

            ms = 10_000;
            await answer('B', 'Approve');
            ms = 20_000;
            await answer('A', 'Approve');
            rerender(view('Answered elsewhere.'));

            expect(notTaken()).toEqual(['A']);

            ms = 30_000;
            await user.click(status('B'));
            ms += 1_000;

            expect(screen.getByRole('button', { name: 'Reject' })).toHaveAttribute('aria-disabled', 'true');

            await user.click(screen.getByRole('button', { name: 'Reject' }));

            expect(onAnswer.mock.calls).toEqual([
                ['B', 'approve'],
                ['A', 'approve'],
            ]);
        });

        it('keeps a retry that still waits held when another card’s retry fails (P2b)', () => {
            const onSteer = vi.fn();
            const run = node('run', 'failed', { start: at(0), end: at(30), parallel: true, children: [ended('X', 'failed'), ended('Y', 'failed')] });
            const view = (steerError: string | null) => (
                <RunTree run={run} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} steerError={steerError} />
            );
            const { rerender } = render(view(null));

            fireEvent.click(button('X', 'Retry X'), { detail: 0 });
            fireEvent.click(button('Y', 'Retry Y'), { detail: 0 });
            rerender(view('No runner for Y.'));

            expect(button('X', 'Retrying X…')).toHaveAttribute('aria-disabled', 'true');
            expect(notTaken()).toEqual(['Y']);

            fireEvent.click(button('X', 'Retrying X…'), { detail: 0 });
            fireEvent.click(button('Y', 'Retry Y'), { detail: 0 });

            expect(onSteer.mock.calls).toEqual([
                ['X', 'retry'],
                ['Y', 'retry'],
                ['Y', 'retry'],
            ]);
        });

        /* code F3 (J12) */
        it('keeps the host message on the card it was for when another card is pressed', () => {
            const run = node('run', 'failed', { start: at(0), end: at(30), children: [ended('a', 'failed'), ended('b', 'failed')] });
            const draw = (steerError: string | null) => <RunTree run={run} now={T0} onSteer={vi.fn()} steerError={steerError} />;
            const { rerender } = render(draw(null));

            fireEvent.click(button('b', 'Retry b'), { detail: 0 });
            rerender(draw('No runner for b.'));
            fireEvent.click(button('a', 'Retry a'), { detail: 0 });

            expect(notTaken()).toEqual(['b']);
        });

        /* code F4: the host passes null as it sends, and its message when the send fails. */
        it('frees Retry for the same message again, once the host cleared it as it sent', () => {
            const onSteer = vi.fn();
            const run = node('run', 'failed', { start: at(0), end: at(30), children: [ended('b', 'failed')] });
            const draw = (steerError: string | null) => <RunTree run={run} now={T0} onSteer={(steered, steer) => onSteer(steered.id, steer.type)} steerError={steerError} />;
            const { rerender } = render(draw(null));

            fireEvent.click(button('b', 'Retry b'), { detail: 0 });
            rerender(draw('Busy'));
            fireEvent.click(button('b', 'Retry b'), { detail: 0 });
            rerender(draw(null));
            rerender(draw('Busy'));
            fireEvent.click(button('b', 'Retry b'), { detail: 0 });

            expect(onSteer.mock.calls).toEqual([
                ['b', 'retry'],
                ['b', 'retry'],
                ['b', 'retry'],
            ]);
        });

        /* sec 6 */
        it.each([
            ['an Error', new Error('x')],
            ['an object', { message: 'x' }],
            ['a cyclic object', (() => { const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic; return cyclic; })()],
        ])('draws for %s as answerError or steerError, before a press and after one', (_kind, value) => {
            const run = node('run', 'running', { start: at(0), children: [live('gate', { status: 'needs-person', reason: 'Ship it?' }), ended('b', 'failed')] });
            const draw = (error: unknown) => (
                <RunTree run={run} now={T0} onAnswer={vi.fn()} onSteer={vi.fn()} answerError={error as string} steerError={error as string} />
            );
            const { rerender } = render(draw(null));

            expect(() => rerender(draw(value))).not.toThrow();

            fireEvent.click(button('b', 'Retry b'), { detail: 0 });

            expect(() => rerender(draw(null))).not.toThrow();
            expect(() => rerender(draw(value))).not.toThrow();
        });

        /* sec 7 */
        it('cuts the host’s message in its alert to 280 characters', () => {
            render(<RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={T0} onSteer={vi.fn()} steerError={'x'.repeat(100_000)} />);

            const message = document.querySelector('[data-part="not-taken"] [data-part="message"]')!;

            expect(message.textContent!.length).toBeLessThanOrEqual(281);
        });

        /* code F2 */
        it('shows the host error for a card whose branch was folded after the press', async () => {
            const user = userEvent.setup();
            const run = node('run', 'failed', { start: at(0), end: at(30), children: [ended('grp', 'failed', { children: [ended('b', 'failed')] })] });
            const { rerender } = render(<RunTree run={run} now={T0} onSteer={vi.fn()} />);

            fireEvent.click(button('b', 'Retry b'), { detail: 0 });
            await user.click(button('grp', /^Fold grp/));
            rerender(<RunTree run={run} now={T0} onSteer={vi.fn()} steerError="The runner is offline." />);

            expect(notTaken()).toEqual(['over the tree']);
        });

        /* code N1 / sec 13 */
        it('draws the alert’s border with a style of its own, as a shadow root needs', () => {
            render(<RunTree run={node('run', 'running', { start: at(0), children: [live('a')] })} now={T0} onSteer={vi.fn()} steerError="The server is away." />);

            expect(document.querySelector('[data-part="not-taken"]')).toHaveClass('border-solid');
        });
    });

    describe('the latch’s targets', () => {
        /* code N2 (J8) */
        it('says Retrying… on a Retry drawn again while its retry waits', async () => {
            const user = userEvent.setup();
            const run = node('run', 'failed', { start: at(0), end: at(30), children: [ended('grp', 'failed', { children: [ended('b', 'failed')] })] });

            render(<RunTree run={run} now={T0} onSteer={vi.fn()} />);
            fireEvent.click(button('b', 'Retry b'), { detail: 0 });
            await user.click(button('grp', /^Fold grp/));
            await user.click(button('grp', /^Unfold grp/));

            expect(within(card('b')).getByRole('button', { name: /^Retr/ })).toHaveAttribute('aria-label', 'Retrying b…');
            expect(within(card('b')).getByRole('button', { name: /^Retr/ })).toHaveAttribute('aria-disabled', 'true');
        });

        /* sec 9 (PG): data out of order brings a done gate back to needs-person on the same visit and attempt. */
        it('takes no second answer for a gate that a late poll brings back after it was done (PG)', () => {
            const onAnswer = vi.fn();
            const view = (shown: RunStatus) => (
                <RunTree run={node('run', 'running', { start: at(0), children: [live('gate', { status: shown, reason: 'Ship it?' })] })} now={T0} onAnswer={(gate, answer) => onAnswer(gate.id, answer)} />
            );
            const { rerender } = render(view('needs-person'));

            fireEvent.click(status('gate'), { detail: 0 });
            fireEvent.click(screen.getByRole('button', { name: 'Approve' }), { detail: 0 });
            rerender(view('done'));
            rerender(view('needs-person'));
            fireEvent.click(status('gate'), { detail: 0 });
            fireEvent.click(screen.getByRole('button', { name: 'Reject' }), { detail: 0 });

            expect(onAnswer.mock.calls).toEqual([['gate', 'approve']]);
        });

        /* code F5 */
        it('does not crash when a node pressed then has a status of NaN', () => {
            const run = (shown: unknown) => node('run', 'running', { start: at(0), children: [live('a', { status: shown as RunStatus })] });
            const { rerender } = render(<RunTree run={run('failed')} now={T0} onSteer={vi.fn()} />);

            fireEvent.click(button('a', 'Retry a'), { detail: 0 });

            expect(() => rerender(<RunTree run={run(Number.NaN)} now={T0} onSteer={vi.fn()} />)).not.toThrow();
        });

        /* sec 8 */
        it('keeps a node with id 5 apart from one with id "5"', () => {
            const onSteer = vi.fn();
            const five = (id: unknown, name: string) => ({ ...ended('x', 'failed'), id: id as string, name });

            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            render(
                <RunTree
                    run={node('run', 'failed', { start: at(0), end: at(30), children: [five(5, 'number'), five('5', 'text')] })}
                    now={T0}
                    onSteer={(steered, steer) => onSteer(steered.name, steer.type)}
                />,
            );
            fireEvent.click(screen.getByRole('button', { name: 'Retry number' }), { detail: 0 });
            fireEvent.click(screen.getByRole('button', { name: 'Retry text' }), { detail: 0 });

            expect(onSteer.mock.calls).toEqual([
                ['number', 'retry'],
                ['text', 'retry'],
            ]);
        });
    });

    /* sec 14 */
    it('names the links to the levels above by their names with the bidirectional controls left out', async () => {
        const user = userEvent.setup();
        let chain = node('n70', 'running', { start: at(0) });

        for (let level = 69; level >= 0; level -= 1) {
            chain = node(`n${level}`, 'running', { start: at(0), name: `n${level}\u202Eevil`, children: [chain] });
        }

        render(<RunTree run={chain} now={T0} />);
        await user.click(screen.getByRole('button', { name: /^Open from n64/ }));

        const levels = screen.getByRole('navigation', { name: /^Levels above/ });
        const names = within(levels)
            .getAllByRole('button')
            .map((link) => link.getAttribute('aria-label') ?? link.textContent);

        expect(names.slice(1)).toEqual(['n61evil', 'n62evil', 'n63evil']);
        expect(within(levels).getAllByRole('button')[1]).toHaveAttribute('title', 'n61evil');
    });

    /* D24: the tree drawn in a shadow root, which holds the CSS while the page holds none. */
    it('gives every border and outline a style of its own, and opens its dialog inside a shadow root', async () => {
        const user = userEvent.setup();
        const { shadow, mount } = inShadow();
        const run = node('run', 'running', {
            start: at(0),
            children: [live('a', { status: 'needs-person', reason: 'Ship it?' }), live('b')],
        });

        render(<RunTree run={run} now={T0} selectedId="b" onAnswer={vi.fn()} onSteer={vi.fn()} />, { container: mount });

        const cardIn = (id: string) => shadow.querySelector(`[data-node-id="${id}"] > [data-slot="run-tree-card"]`)!;

        expect(cardIn('a')).toHaveClass('border-solid');
        expect(cardIn('b')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');
        expect([...shadow.querySelectorAll('[data-part="drop"], [data-part="stub"], [data-part="bus-left"], [data-part="bus-right"]')].every((line) => line.classList.contains('border-solid'))).toBe(true);
        expect(shadow.querySelector('[data-part="steer"] button')).toHaveClass('border-solid');
        expect(shadow.querySelector('[data-node-id="a"]')).toHaveClass('[&:focus-visible>[data-slot=run-tree-card]]:outline-solid');

        await user.click(shadow.querySelector<HTMLElement>('[data-node-id="a"] [data-part="reason"]')!);

        expect(shadow.querySelector('[role="dialog"]')).not.toBeNull();
        expect(document.body.querySelector(':scope > [role="dialog"], :scope > div > [role="dialog"]')).toBeNull();
        /* The outline button's border, Reject's, has a style of its own. */
        expect(within(shadow.querySelector<HTMLElement>('[role="dialog"]')!).getByRole('button', { name: 'Reject' })).toHaveClass('border-solid');
    });

    /* A lit card's ring is a box-shadow of its own: inset-ring-* reads variables a shadow root never sets. */
    it('draws a lit card’s ring in a shadow root', () => {
        const { shadow, mount } = inShadow();
        const run = (handoff?: RunNode['handoff']) => node('run', 'running', { start: at(0), children: [live('plan'), live('ship', { handoff })] });
        const { rerender } = render(<RunTree run={run()} now={T0} />, { container: mount });

        rerender(<RunTree run={run({ from: 'plan', text: 'Ready' })} now={T0} />);

        const lit = shadow.querySelector('[data-node-id="ship"] > [data-slot="run-tree-card"]')!;

        expect(lit).toHaveAttribute('data-lit');
        expect(lit).toHaveClass('[box-shadow:inset_0_0_0_2px_var(--color-info-line)]');
        expect([...lit.classList].filter((name) => name.startsWith('inset-ring'))).toEqual([]);
    });
});

describe('RunTree review fixes, from the crew (#38)', () => {
    /* review #38 M2: the turns hook the crew shares. */
    it('holds a Retry sent while the host passes the run with no children for a moment, then the same run', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const full = node('run', 'running', { children: [node('gate', 'failed', { reason: 'Broke' })] });
        const { rerender } = render(<RunTree run={full} now={T0} onSteer={onSteer} />);

        await user.click(screen.getByRole('button', { name: 'Retry gate' }));
        rerender(<RunTree run={{ ...full, children: [] }} now={T0} onSteer={onSteer} />);
        rerender(<RunTree run={{ ...full }} now={T0} onSteer={onSteer} />);

        const retry = within(card('gate')).getByRole('button', { name: /^Retr/ });

        expect(retry).toHaveAccessibleName('Retrying gate…');
        await user.click(retry);
        expect(onSteer).toHaveBeenCalledTimes(1);
    });

    /* review #38, from its question 1: the tree compares run ids with Object.is, as the turns hook does. */
    it('draws a run whose id is NaN, with one Tab stop and no levels above, and does not throw', () => {
        const run = { ...node('run', 'running', { start: at(0), children: [node('a', 'failed', { start: at(0), end: at(5) })] }), id: Number.NaN as unknown as string };

        expect(() => render(<RunTree run={run} now={T0} onSteer={vi.fn()} />)).not.toThrow();
        expect(screen.getAllByRole('treeitem').filter((element) => element.tabIndex === 0)).toHaveLength(1);
        expect(screen.queryByRole('navigation', { name: /^Levels above/ })).toBeNull();
    });

    it('takes Retry again once the node ran and failed again across a reload', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const full = (status: RunStatus) => node('run', 'running', { children: [node('gate', status, { reason: 'Broke' })] });
        const { rerender } = render(<RunTree run={full('failed')} now={T0} onSteer={onSteer} />);

        await user.click(screen.getByRole('button', { name: 'Retry gate' }));
        rerender(<RunTree run={{ ...full('running'), children: [] }} now={T0} onSteer={onSteer} />);
        rerender(<RunTree run={full('running')} now={T0} onSteer={onSteer} />);
        rerender(<RunTree run={full('failed')} now={T0} onSteer={onSteer} />);
        await user.click(within(card('gate')).getByRole('button', { name: 'Retry gate' }));

        expect(onSteer).toHaveBeenCalledTimes(2);
    });

    describe('the reason dialog as a modal, in the page and in a shadow root', () => {
        /** The tree drawn in the page or in a shadow root, with the gate's reason open. */
        async function opened(where: 'light' | 'shadow') {
            const user = userEvent.setup();
            const shadowed = where === 'shadow' ? inShadow() : null;
            const root: Document | ShadowRoot = shadowed?.shadow ?? document;
            const run = node('run', 'running', { start: at(0), children: [node('gate', 'needs-person', { start: at(0), reason: 'Ship it?' }), node('b', 'running', { start: at(0) })] });

            render(<RunTree run={run} now={T0} onAnswer={vi.fn()} onSteer={vi.fn()} />, shadowed ? { container: shadowed.mount } : undefined);
            await user.click(root.querySelector<HTMLElement>('[data-node-id="gate"] [data-part="reason"]')!);

            return { root, details: root.querySelector<HTMLElement>('[role="dialog"]')!, done: () => shadowed?.host.remove() };
        }

        /* review #38 M3, which #26's reason dialog shares. */
        it.each(['light', 'shadow'] as const)('keeps Tab in the dialog (%s DOM): Tab on Close, the last, goes round to Approve, the first, and Shift+Tab back', async (where) => {
            const { root, details, done } = await opened(where);

            try {
                const close = within(details).getByRole('button', { name: 'Close' });
                const approve = within(details).getByRole('button', { name: 'Approve' });

                close.focus();
                fireEvent.keyDown(close, { key: 'Tab' });
                expect(root.activeElement).toBe(approve);

                fireEvent.keyDown(approve, { key: 'Tab', shiftKey: true });
                expect(root.activeElement).toBe(close);
            } finally {
                done();
            }
        });

        it.each(['light', 'shadow'] as const)('hides the tree behind the dialog from assistive technology, and keeps its live region (%s DOM)', async (where) => {
            const { root, done } = await opened(where);

            try {
                expect(hiddenFromAssistiveTech(root.querySelector('[role="tree"]'))).toBe(true);
                expect(hiddenFromAssistiveTech(root.querySelector('[data-slot="run-tree-announcer"]'))).toBe(false);
            } finally {
                done();
            }
        });
    });
});
