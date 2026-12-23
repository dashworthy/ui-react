import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HANDOFF_LIGHT_MS, handoffKey, lightHandoffs, useHandoffArrivals } from './handoffs';
import { indexRun } from './tree';
import type { RunHandoff, RunNode, RunStatus } from './types';

const node = (id: string, extra: Partial<RunNode> = {}, status: RunStatus = 'done'): RunNode => ({
    id,
    name: id,
    status,
    ...extra,
});

/*
 | run
 | ├─ plan
 | ├─ build
 | │  ├─ write
 | │  └─ check
 | └─ ship
 */
const tree = (handoffs: Record<string, RunHandoff> = {}): RunNode => {
    const at = (id: string, extra: Partial<RunNode> = {}) => node(id, { ...extra, handoff: handoffs[id] });

    return at('run', {
        children: [at('plan'), at('build', { children: [at('write'), at('check')] }), at('ship')],
    });
};

describe('handoffKey', () => {
    it('tells handoffs apart by id when they have one', () => {
        expect(handoffKey({ id: 'h1', text: 'a' })).toBe(handoffKey({ id: 'h1', text: 'b' }));
        expect(handoffKey({ id: 'h1' })).not.toBe(handoffKey({ id: 'h2' }));
    });

    it('tells them apart by giver, moment and text without one', () => {
        const base = { from: 'plan', at: '2026-12-22T14:00:00Z', text: 'Go' };

        expect(handoffKey(base)).toBe(handoffKey({ ...base, at: new Date('2026-12-22T14:00:00Z') }));
        expect(handoffKey(base)).not.toBe(handoffKey({ ...base, text: 'Stop' }));
        expect(handoffKey(base)).not.toBe(handoffKey({ ...base, from: 'build' }));
        expect(handoffKey(base)).not.toBe(handoffKey({ ...base, at: '2026-12-22T14:00:01Z' }));
    });

    /*
     | A JSON API often sends `"id": null` for a handoff with no id. That is
     | no id: it must not make every such handoff the same one.
     */
    it('tells handoffs with a null id apart as it does those with none', () => {
        const base = { id: null, from: 'plan', at: '2026-12-22T14:00:00Z', text: 'Go' };

        expect(handoffKey(base)).toBe(handoffKey({ from: 'plan', at: '2026-12-22T14:00:00Z', text: 'Go' }));
        expect(handoffKey(base)).not.toBe(handoffKey({ ...base, text: 'Stop' }));
    });
});

describe('lightHandoffs', () => {
    /*
     | Between siblings the light runs along their parent's bus, from one to
     | the other, and down into both; it does not climb to the parent's card.
     */
    it('lights the bus between siblings and the drops into both', () => {
        const lights = lightHandoffs(indexRun(tree({ ship: { from: 'plan' } })), ['ship']);

        expect([...lights.cards]).toEqual(['ship']);
        expect([...lights.drops].sort()).toEqual(['plan', 'ship']);
        expect([...lights.stubs]).toEqual([]);
        expect(Object.fromEntries(lights.buses)).toEqual({ run: { from: 0, to: 2 } });
    });

    it('lights the stub from a parent down its bus to the child it handed to', () => {
        const lights = lightHandoffs(indexRun(tree({ check: { from: 'build' } })), ['check']);

        expect([...lights.drops]).toEqual(['check']);
        expect([...lights.stubs]).toEqual(['build']);
        expect(Object.fromEntries(lights.buses)).toEqual({ build: { from: 'center', to: 1 } });
    });

    it('lights the way up from a child to the parent it handed to', () => {
        const lights = lightHandoffs(indexRun(tree({ build: { from: 'write' } })), ['build']);

        expect([...lights.drops]).toEqual(['write']);
        expect([...lights.stubs]).toEqual(['build']);
        expect(Object.fromEntries(lights.buses)).toEqual({ build: { from: 0, to: 'center' } });
    });

    /*
     | Between cousins the light passes every card between them: up out of
     | the giver's branch through its parent, along the shared bus, and down.
     */
    it('lights the whole way between cousins through the cards between them', () => {
        const lights = lightHandoffs(indexRun(tree({ plan: { from: 'check' } })), ['plan']);

        expect([...lights.drops].sort()).toEqual(['build', 'check', 'plan']);
        expect([...lights.stubs]).toEqual(['build']);
        expect(Object.fromEntries(lights.buses)).toEqual({
            build: { from: 1, to: 'center' },
            run: { from: 1, to: 0 },
        });
    });

    it('lights only the drop into a card whose giver is not in the tree, or not named', () => {
        for (const handoff of [{ from: 'elsewhere' }, { text: 'Go' }]) {
            const lights = lightHandoffs(indexRun(tree({ write: handoff })), ['write']);

            expect([...lights.cards]).toEqual(['write']);
            expect([...lights.drops]).toEqual(['write']);
            expect(lights.buses.size + lights.stubs.size).toBe(0);
        }
    });

    /*
     | Nothing travelled to a card that handed work to itself, so no
     | connector lights: only the card.
     */
    it('lights only the card for a handoff a node gave itself', () => {
        const lights = lightHandoffs(indexRun(tree({ check: { from: 'check' } })), ['check']);

        expect([...lights.cards]).toEqual(['check']);
        expect(lights.drops.size + lights.buses.size + lights.stubs.size).toBe(0);
    });

    it('lights the root card alone when the root is handed work from outside', () => {
        const lights = lightHandoffs(indexRun(tree({ run: { from: 'elsewhere' } })), ['run']);

        expect([...lights.cards]).toEqual(['run']);
        expect(lights.drops.size + lights.buses.size + lights.stubs.size).toBe(0);
    });

    it('lights several arrivals at once, and skips an id not in the tree', () => {
        const lights = lightHandoffs(indexRun(tree({ ship: { from: 'plan' }, check: { from: 'write' } })),
            ['ship', 'check', 'gone'],
        );

        expect([...lights.cards].sort()).toEqual(['check', 'ship']);
        expect(Object.fromEntries(lights.buses)).toEqual({
            run: { from: 0, to: 2 },
            build: { from: 0, to: 1 },
        });
    });

    it('lights nothing for no arrivals', () => {
        const lights = lightHandoffs(indexRun(tree()), []);

        expect(lights.cards.size + lights.drops.size + lights.stubs.size + lights.buses.size).toBe(0);
    });
});

describe('useHandoffArrivals', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /*
     | Handoffs already there when the view first draws are history, not
     | news: only one that arrives later lights up.
     */
    it('lights nothing for the handoffs there at first', () => {
        const { result } = renderHook(() => useHandoffArrivals(tree({ ship: { from: 'plan' } })));

        expect(result.current).toEqual([]);
    });

    it('lights a new handoff for a while, then lets it go', () => {
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: tree() },
        });

        rerender({ run: tree({ ship: { from: 'plan', text: 'Ready' } }) });
        expect(result.current).toEqual(['ship']);

        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS - 1));
        expect(result.current).toEqual(['ship']);

        act(() => vi.advanceTimersByTime(1));
        expect(result.current).toEqual([]);
    });

    it('lights a node that arrives already holding a handoff', () => {
        const before = node('run', { children: [node('plan')] });
        const after = node('run', { children: [node('plan'), node('ship', { handoff: { from: 'plan' } })] });
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: before },
        });

        rerender({ run: after });

        expect(result.current).toEqual(['ship']);
    });

    /*
     | An app rebuilds its data from the server on every change; the same
     | handoff in a fresh object is not a new one.
     */
    it('does not light the same handoff again in fresh data', () => {
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: tree({ ship: { from: 'plan', text: 'Ready' } }) },
        });

        rerender({ run: tree({ ship: { from: 'plan', text: 'Ready' } }) });

        expect(result.current).toEqual([]);
    });

    it('holds the light from the latest arrival', () => {
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: tree() },
        });

        rerender({ run: tree({ ship: { from: 'plan' } }) });
        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS / 2));
        rerender({ run: tree({ ship: { from: 'plan' }, check: { from: 'write' } }) });

        expect(result.current).toEqual(['check']);

        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS - 1));
        expect(result.current).toEqual(['check']);

        act(() => vi.advanceTimersByTime(1));
        expect(result.current).toEqual([]);
    });

    /*
     | An app that shows one run at a time swaps in another (or a placeholder
     | for the run still loading). The handoffs the new run holds are its
     | history, and a light from the run before belongs to that run.
     */
    it('takes another run’s handoffs as history, and drops the light of the one before', () => {
        const other = (handoffs: Record<string, RunHandoff> = {}): RunNode => ({ ...tree(handoffs), id: 'other' });
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: tree() },
        });

        rerender({ run: tree({ ship: { from: 'plan' } }) });
        expect(result.current).toEqual(['ship']);

        rerender({ run: other({ ship: { from: 'build' }, check: { from: 'write' } }) });
        expect(result.current).toEqual([]);

        rerender({ run: other({ ship: { from: 'build' }, check: { from: 'write' }, plan: { text: 'Again' } }) });
        expect(result.current).toEqual(['plan']);
    });

    it('keeps the light when data with no new handoff comes in meanwhile', () => {
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: tree() },
        });

        rerender({ run: tree({ ship: { from: 'plan' } }) });
        rerender({ run: tree({ ship: { from: 'plan' } }) });

        expect(result.current).toEqual(['ship']);

        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS));
        expect(result.current).toEqual([]);
    });
});
