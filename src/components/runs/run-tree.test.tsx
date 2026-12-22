import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { releaseRun, researchRun } from './run-fixtures';
import { RunTree } from './run-tree';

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
    within(item(name).querySelector<HTMLElement>(':scope > [role="group"]')!)
        .queryAllByRole('treeitem')
        .filter((child) => child.parentElement?.parentElement === item(name))
        .map((child) => child.getAttribute('aria-label')!.split(',')[0]);

afterEach(() => {
    vi.useRealTimers();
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

        expect(within(card('Collect')).getByText('Listed 23 merged changes')).toHaveAttribute(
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
     | Loom's events carry no cost, tokens or context, so a run mapped from
     | them shows none: no $0.00, no empty bar.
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
        expect(tools).toHaveAttribute('title', 'search, fetch, read, notes, table');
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

        expect(summary(container)).toHaveAttribute('role', 'status');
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

    it('totals the run’s cost and tokens only when it has them', () => {
        const { container } = render(<RunTree run={releaseRun(T0)} now={T0} />);

        expect(count(container, 'usage')).toBeNull();

        const { container: research } = render(<RunTree run={researchRun(T0)} now={T0} />);

        expect(count(research, 'usage')).toHaveTextContent(/^\$0\.69 · 109k tokens$/);
    });
});
