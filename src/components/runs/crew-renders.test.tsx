import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crewTools } from '../../lib/runs/crew';
import { RunCrew } from './crew';
import { crewRun } from './crew-fixtures';

/*
 | A member's tree item and its card each read its tools through crewTools
 | as they draw, as do its details: the calls to it count what is drawn
 | again.
 */
vi.mock('../../lib/runs/crew', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../lib/runs/crew')>();

    return { ...original, crewTools: vi.fn(original.crewTools) };
});

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const drawn = vi.mocked(crewTools);

describe('RunCrew’s work on a tick and on a move', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(T0);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /* No card shows a time: a tick, each second while the crew is live, draws none of them again. */
    it('draws no card again on a tick', () => {
        render(<RunCrew run={crewRun(T0)} />);

        drawn.mockClear();
        act(() => vi.advanceTimersByTime(3_000));

        expect(drawn).not.toHaveBeenCalled();
    });

    /* With a member's details open, a tick draws its time again, and still no card. */
    it('draws only the open details again on a tick', () => {
        render(<RunCrew run={crewRun(T0)} />);

        fireEvent.click(document.querySelector('[data-node-id="compare"] [data-part="name"]')!);
        drawn.mockClear();
        act(() => vi.advanceTimersByTime(1_000));

        expect(drawn).toHaveBeenCalledTimes(1);
    });

    /* A focus move changes the Tab stop of two cards, the one it leaves and the one it reaches. */
    it('draws again only the two members whose Tab stop moves', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        const lead = screen.getByRole('treeitem', { name: /^Lead,/ });

        act(() => lead.focus());
        drawn.mockClear();
        fireEvent.keyDown(lead, { key: 'ArrowDown' });

        expect(screen.getByRole('treeitem', { name: /^Research,/ })).toHaveFocus();
        // Each of the two tree items reads its tools for its description; their cards, unchanged, are not drawn again.
        expect(drawn.mock.calls.length).toBeLessThanOrEqual(2);
    });

    /* A handoff that arrives lights its card and the lines to it: the cards of members whose data is the same are not drawn again. */
    it('draws again only the cards whose member or light changed when a handoff arrives', () => {
        const first = crewRun(T0);
        const { rerender } = render(<RunCrew run={first} now={T0} />);
        const children = first.children!.map((child) => (child.id === 'publish' ? { ...child, handoff: { id: 'h-new', from: 'compare', text: 'Three plans' } } : child));
        const unchanged = ['research', 'compare', 'chart'].map((id) => first.children!.find((child) => child.id === id)!);

        drawn.mockClear();
        rerender(<RunCrew run={{ ...first, children }} now={T0} />);

        expect(document.querySelector('[data-node-id="publish"] > [data-slot="crew-card"]')).toHaveAttribute('data-lit', 'true');

        // Each reads its tools once more, for its tree item's description: its card, the same, is not drawn again.
        for (const member of unchanged) {
            expect(drawn.mock.calls.filter(([tools]) => tools === member.tools)).toHaveLength(member.id === 'compare' ? 2 : 1);
        }
    });
});
