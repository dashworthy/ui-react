import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { INBOX_CARD_BUDGET, InboxCardBudgetContext, RunInbox } from './inbox';
import { CARD_BUDGET } from './run-tree';

/*
 | A host may pass any number of runs, though the inbox is for a few
 | dozen. It draws at most 2,000 cards at first, as #26's tree draws at most
 | 2,000, shared out between its columns, and each column's "Show more"
 | draws 2,000 more of it.
 */

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

const runs = (count: number, status: RunStatus, prefix: string): RunNode[] =>
    Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, name: `${prefix} ${i}`, status }));

const cards = (column?: string) =>
    document.querySelectorAll(
        column === undefined
            ? '[data-slot="run-inbox-card"]'
            : `[data-slot="run-inbox-column"][data-column="${column}"] [data-slot="run-inbox-card"]`,
    );

/*
 | jsdom draws a card in about a millisecond, so one test draws the real
 | budget, and the rest draw under a budget of 20 with the same code.
 */
const BUDGET = 20;
const small = { wrapper: ({ children }: { children: ReactNode }) => <InboxCardBudgetContext.Provider value={BUDGET}>{children}</InboxCardBudgetContext.Provider> };

describe('RunInbox at size', () => {
    it('draws at most 2,000 cards by default, and takes its budget from #26’s CARD_BUDGET', () => {
        render(<RunInbox runs={runs(2_001, 'done', 'r')} now={T0} />);

        expect(cards()).toHaveLength(2_000);
        expect(INBOX_CARD_BUDGET).toBe(2_000);
        expect(INBOX_CARD_BUDGET).toBe(CARD_BUDGET);
        expect(screen.getByRole('button', { name: 'Show 1 more of 1' })).toBeInTheDocument();
    });

    it('shares the budget between the columns, a column with fewer leaving the rest to the others', () => {
        render(<RunInbox runs={[...runs(30, 'running', 'run'), ...runs(3, 'needs-person', 'gate'), ...runs(30, 'done', 'end')]} now={T0} />, small);

        expect(cards('running')).toHaveLength(9);
        expect(cards('needs-person')).toHaveLength(3);
        expect(cards('ended')).toHaveLength(8);
        expect(within(screen.getByRole('group', { name: 'Running, 30 runs' })).getByRole('button', { name: 'Show 20 more of 21' })).toBeInTheDocument();
        expect(within(screen.getByRole('group', { name: 'Ended, 30 runs' })).getByRole('button', { name: 'Show 20 more of 22' })).toBeInTheDocument();
        expect(within(screen.getByRole('group', { name: 'Needs you, 3 runs' })).queryByRole('button', { name: /^Show/ })).toBeNull();
    });

    it('shows a column’s next cards on its "Show more", with focus on the first, says what it added, and stays while more remain', () => {
        render(<RunInbox runs={runs(45, 'done', 'r')} now={T0} />, small);

        expect(cards('ended')).toHaveLength(BUDGET);

        fireEvent.click(screen.getByRole('button', { name: 'Show 20 more of 25' }));

        expect(cards('ended')).toHaveLength(40);
        expect(document.activeElement).toBe(document.querySelector('[data-run-key="r20"]'));
        expect(document.querySelector('[data-slot="run-inbox-shown"]')).toHaveTextContent('Showing 20 more in Ended, 21 to 40 of 45.');

        fireEvent.click(screen.getByRole('button', { name: 'Show 5 more of 5' }));

        expect(cards('ended')).toHaveLength(45);
        expect(document.activeElement).toBe(document.querySelector('[data-run-key="r40"]'));
        expect(screen.queryByRole('button', { name: /^Show \d/ })).toBeNull();
    });

    it('shows an answerError over the inbox when its run is not drawn', () => {
        render(<RunInbox runs={runs(30, 'needs-person', 'g')} now={T0} answerError="Not taken." />, small);

        expect(screen.getByRole('alert').closest('[data-slot="run-inbox-card"]')).toBeNull();
    });

    it('draws a run’s last steps 20 at most, however many it holds', () => {
        const steps = Array.from({ length: 10_000 }, (_, i) => ({ label: `Step ${i}` }));

        render(<RunInbox runs={[{ id: 'busy', name: 'Busy', status: 'running', steps }]} now={T0} />);
        fireEvent.click(screen.getByRole('button', { name: 'Last 20 steps of Busy' }));

        expect(document.querySelectorAll('[data-part="step"]')).toHaveLength(20);
        expect(screen.getByText('9,980 earlier steps not shown.')).toBeInTheDocument();
    });
});
