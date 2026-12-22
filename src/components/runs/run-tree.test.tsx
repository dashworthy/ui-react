import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { releaseRun } from './run-fixtures';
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
