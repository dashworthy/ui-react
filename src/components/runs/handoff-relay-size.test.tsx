import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { RunHandoff, RunPart, RunRelay } from '../../lib/runs/types';
import { HandoffRelay, RELAY_CARD_BUDGET, RelayCardBudgetContext } from './handoff-relay';
import { CARD_BUDGET } from './run-tree';

/*
 | A host's relay may hold any number of steps and handoffs. The relay draws
 | at most 2,000 cards, as #26's tree draws at most 2,000, and 2,000 more on
 | each "Show more"; it lights at most 100 of the handoffs that arrive
 | together, so a render while they are lit costs what the cards drawn
 | cost, not handoffs × arrivals (#30 sec M1 and L3, code L5).
 */

const steps = (count: number): RunPart[] =>
    Array.from({ length: count }, (_, i) => ({ id: `s${i}`, name: `Step ${i}`, status: 'done' as const }));

const cards = () => document.querySelectorAll('[data-slot="handoff-relay-step"], [data-slot="handoff-card"]');

/*
 | jsdom draws a card in a few milliseconds, so one test draws the real
 | budget, and the rest draw under a budget of 20 with the same code.
 */
const BUDGET = 20;
const small = { wrapper: ({ children }: { children: ReactNode }) => <RelayCardBudgetContext.Provider value={BUDGET}>{children}</RelayCardBudgetContext.Provider> };

describe('HandoffRelay at size', () => {
    it('draws at most 2,000 cards by default', () => {
        const loose = Array.from({ length: 2_001 }, (_, i): RunHandoff => ({ id: `h${i}`, from: 'elsewhere', text: `H${i}` }));

        render(<HandoffRelay relay={{ id: 'r', steps: [], handoffs: loose }} />);

        expect(cards()).toHaveLength(2_000);
        expect(RELAY_CARD_BUDGET).toBe(2_000);
        expect(screen.getByRole('button', { name: 'Show 1 more of 1' })).toBeInTheDocument();
    });

    it('takes its budget from #26’s CARD_BUDGET, as the run tree draws its cards', () => {
        expect(RELAY_CARD_BUDGET).toBe(CARD_BUDGET);
    });

    it('shows the next cards on "Show more", with focus on the first, says what it added, and stays while more remain', () => {
        render(<HandoffRelay relay={{ id: 'r', steps: steps(45), handoffs: [] }} />, small);

        expect(cards()).toHaveLength(BUDGET);

        fireEvent.click(screen.getByRole('button', { name: 'Show 20 more of 25' }));

        expect(cards()).toHaveLength(40);
        expect(document.activeElement).toBe(document.querySelector('[data-card="20"]'));
        expect(document.activeElement).toHaveTextContent('Step 20');
        expect(document.querySelector('[data-slot="handoff-relay-shown"]')).toHaveTextContent(
            'Showing 20 more cards, 21 to 40 of 45.',
        );

        fireEvent.click(screen.getByRole('button', { name: 'Show 5 more of 5' }));

        expect(cards()).toHaveLength(45);
        expect(document.activeElement).toHaveTextContent('Step 40');
        expect(screen.queryByRole('button', { name: /^Show \d/ })).toBeNull();
    });

    it('counts handoffs as cards, in reading order', () => {
        const relay: RunRelay = {
            id: 'r',
            steps: steps(10),
            handoffs: steps(10).flatMap(({ id }, i) => [
                { id: `${id}-a`, from: id, to: `s${i + 1}` },
                { id: `${id}-b`, from: id, to: `s${i + 1}` },
            ]),
        };

        render(<HandoffRelay relay={relay} />, small);

        expect(cards()).toHaveLength(BUDGET);
        // Step 0, its two handoffs, step 1, its two, and so on: 7 steps and 13 handoffs make 20.
        expect(document.querySelectorAll('[data-slot="handoff-relay-step"]')).toHaveLength(7);
        expect(screen.getByRole('button', { name: 'Show 10 more of 10' })).toBeInTheDocument();
    });

    it('lights at most 100 handoffs when many arrive at once', () => {
        const ten = steps(10);
        const make = (round: number): RunRelay => ({
            id: 'run',
            steps: ten,
            handoffs: Array.from({ length: 300 }, (_, i) => ({ id: `g${round}-${i}`, from: `s${i % 10}`, to: `s${(i + 1) % 10}` })),
        });
        const { rerender } = render(<HandoffRelay relay={make(0)} />);

        rerender(<HandoffRelay relay={make(1)} />);

        // All 310 cards are drawn, within the budget, and the 100 most recent arrivals are lit.
        expect(document.querySelectorAll('[data-slot="handoff-card"]')).toHaveLength(300);
        expect(document.querySelectorAll('[data-slot="handoff-card"][data-lit]')).toHaveLength(100);
    });

    it('costs no more than about linearly in the arrivals to draw while they are lit', () => {
        const ten = steps(10);
        const make = (count: number, round: number): RunRelay => ({
            id: 'run',
            steps: ten,
            handoffs: Array.from({ length: count }, (_, i) => ({ id: `g${round}-${i}`, from: `s${i % 10}`, to: `s${(i + 1) % 10}` })),
        });
        const timed = (count: number) => {
            const { rerender, unmount } = render(<HandoffRelay relay={make(count, 0)} />, small);
            const lit = make(count, 1);

            rerender(<HandoffRelay relay={lit} />);

            let took = Number.POSITIVE_INFINITY;

            for (let round = 0; round < 3; round += 1) {
                const start = performance.now();

                rerender(<HandoffRelay relay={{ ...lit }} />);
                took = Math.min(took, performance.now() - start);
            }

            unmount();

            return took;
        };

        timed(1_000);

        const fewer = timed(4_000);
        const more = timed(16_000);

        expect(more / fewer).toBeLessThan(6);
    });
});
