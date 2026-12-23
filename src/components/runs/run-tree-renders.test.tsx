import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDuration } from '../../lib/runs/format';
import { releaseRun } from './run-fixtures';
import { RunTree } from './run-tree';

/*
 | Every card writes its time through formatDuration, so the calls to it
 | count the cards drawn again.
 */
vi.mock('../../lib/runs/format', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../lib/runs/format')>();

    return { ...original, formatDuration: vi.fn(original.formatDuration) };
});

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const drawn = vi.mocked(formatDuration);

describe('RunTree’s work on a tick and on a focus move', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(T0);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /*
     | Each second, only the times that run to now change: the tree writes
     | those again, and leaves every other card alone.
     */
    it('writes only the live times again on a tick', () => {
        const { container } = render(<RunTree run={releaseRun(T0)} />);
        const live = container.querySelectorAll('[data-part="time"][data-live]').length;
        const times = container.querySelectorAll('[data-part="time"]').length;

        expect(live).toBeLessThan(times);
        drawn.mockClear();

        act(() => vi.advanceTimersByTime(1_000));

        expect(drawn).toHaveBeenCalledTimes(live);
    });

    /*
     | A focus move changes the Tab stop of two cards, the one it leaves and
     | the one it reaches: no other card is drawn again.
     */
    it('draws again only the two cards whose Tab stop moves', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        const root = screen.getByRole('treeitem', { name: /^Release notes for 4\.2,/ });

        act(() => root.focus());
        drawn.mockClear();

        fireEvent.keyDown(root, { key: 'ArrowDown' });

        expect(screen.getByRole('treeitem', { name: /^Collect,/ })).toHaveFocus();
        expect(drawn.mock.calls.length).toBeLessThanOrEqual(2);
    });

    /*
     | Folding is decided as each card draws, but what folds a branch by
     | default stays the same object while it holds the same branches, so a
     | fold draws again only the card folded.
     */
    it('draws again only the card whose branch is folded', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} />);

        drawn.mockClear();
        fireEvent.click(screen.getByRole('button', { name: /^Fold Draft,/ }));

        expect(screen.getByRole('treeitem', { name: /^Draft,/ })).toHaveAttribute('aria-expanded', 'false');
        expect(drawn.mock.calls.length).toBeLessThanOrEqual(1);
    });
});
