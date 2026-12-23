import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HANDOFF_LIGHT_MS, handoffKey, lightHandoffs, useHandoffArrivals } from './handoffs';
import { FOLD_DEPTH, indexRun, pathBetween } from './tree';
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

    /*
     | A handoff whose text grows as its giver writes is the same handoff:
     | the text is left out of the key, or each word would announce it again.
     */
    it('tells them apart by giver, receiver, moment and occurrence without one, never by text', () => {
        const base = { from: 'plan', at: '2026-12-22T14:00:00Z', text: 'Go' };

        expect(handoffKey(base, 'ship')).toBe(handoffKey({ ...base, at: new Date('2026-12-22T14:00:00Z') }, 'ship'));
        expect(handoffKey(base, 'ship')).toBe(handoffKey({ ...base, text: 'Go now, with the build' }, 'ship'));
        expect(handoffKey(base, 'ship')).toBe(handoffKey({ ...base, text: undefined }, 'ship'));
        expect(handoffKey(base, 'ship')).not.toBe(handoffKey({ ...base, from: 'build' }, 'ship'));
        expect(handoffKey(base, 'ship')).not.toBe(handoffKey({ ...base, at: '2026-12-22T14:00:01Z' }, 'ship'));
        expect(handoffKey(base, 'ship')).not.toBe(handoffKey(base, 'check'));
        expect(handoffKey(base, 'ship', 0)).not.toBe(handoffKey(base, 'ship', 1));
        expect(handoffKey(base, 'ship')).toBe(handoffKey(base, 'ship', 0));
        expect(handoffKey({ ...base, to: 'ship' })).toBe(handoffKey(base, 'ship'));
        expect(handoffKey({ ...base, to: 'ship' })).not.toBe(handoffKey({ ...base, to: 'check' }));
    });

    /*
     | A key is built from the giver's id and the moment as text, never from
     | the host's objects: one that cannot be written as JSON does not throw.
     */
    it('builds a key from a giver or an id that is not a string without throwing', () => {
        const cyclic: Record<string, unknown> = {};

        cyclic.self = cyclic;

        expect(() => handoffKey({ from: cyclic, at: 1n } as unknown as RunHandoff, 'ship')).not.toThrow();
        expect(() => handoffKey({ id: Object.create(null) } as unknown as RunHandoff, 'ship')).not.toThrow();
        expect(handoffKey({ from: 7 } as unknown as RunHandoff, 'ship')).toBe(handoffKey({ from: '7' }, 'ship'));
        expect(handoffKey({ id: 7 } as unknown as RunHandoff)).toBe(handoffKey({ id: '7' }));
    });

    /*
     | A JSON API often sends `"id": null` for a handoff with no id. That is
     | no id: it must not make every such handoff the same one.
     */
    it('tells handoffs with a null id apart as it does those with none', () => {
        const base = { id: null, from: 'plan', at: '2026-12-22T14:00:00Z', text: 'Go' };

        expect(handoffKey(base, 'ship')).toBe(handoffKey({ from: 'plan', at: '2026-12-22T14:00:00Z', text: 'Go' }, 'ship'));
        expect(handoffKey(base, 'ship')).not.toBe(handoffKey({ ...base, from: 'build' }, 'ship'));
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

/*
 | One update can hand work to every node of a deep run. Lighting climbs
 | the index by depth, so a path costs its own length, and one update
 | lights at most 100 handoffs, and the whole way only for a path no longer
 | than FOLD_DEPTH: past that, a tree draws neither end with the other.
 */
describe('lightHandoffs on a run deep or wide', () => {
    /** A chain `depth` nodes under its root, `n0`, each handed work by the node `giver` names. */
    const chain = (depth: number, giver: (level: number) => string | undefined = () => undefined): RunNode => {
        let current = node(`n${depth}`, { handoff: { from: giver(depth) } });

        for (let level = depth - 1; level >= 0; level -= 1) {
            current = node(`n${level}`, { handoff: level === 0 ? undefined : { from: giver(level) }, children: [current] });
        }

        return current;
    };
    const ids = (depth: number) => Array.from({ length: depth }, (_, i) => `n${i + 1}`);

    /** Counts the index's lookups while `work` runs, and stops it past `most`. */
    const lookups = (most: number, work: () => void): number => {
        const get = Map.prototype.get;
        let count = 0;
        const guard = vi.spyOn(Map.prototype, 'get').mockImplementation(function (this: Map<unknown, unknown>, key) {
            if (++count > most) {
                throw new Error(`Over ${most} lookups`);
            }

            return get.call(this, key);
        });

        try {
            work();
        } finally {
            guard.mockRestore();
        }

        return count;
    };

    it('climbs by depth, so each parent hands to its child in a step or two', () => {
        const index = indexRun(chain(16_000));

        expect(lookups(8 * 16_000, () => ids(16_000).forEach((id, i) => pathBetween(index, `n${i}`, id)))).toBeLessThanOrEqual(
            8 * 16_000,
        );
        expect(pathBetween(index, 'n100', 'n101')).toEqual(['n100', 'n101']);
    });

    it.each([
        ['each from its parent', (level: number) => `n${level - 1}`],
        ['each from the root', () => 'n0'],
    ])('lights every handoff of a chain 16,000 deep, %s, in time linear in its depth', (_case, giver) => {
        const index = indexRun(chain(16_000, giver));

        expect(lookups(8 * 16_000, () => lightHandoffs(index, ids(16_000)))).toBeLessThanOrEqual(8 * 16_000);

        const started = performance.now();

        lightHandoffs(index, ids(16_000));
        expect(performance.now() - started).toBeLessThan(200);
    });

    it('lights at most the 100 most recent arrivals', () => {
        const at = (i: number) => new Date(Date.UTC(2026, 11, 22, 14, 0, (i * 37) % 150)).toISOString();
        const run = node('run', {
            children: Array.from({ length: 150 }, (_, i) => node(`c${i}`, { handoff: { from: 'run', at: at(i) } })),
        });
        const lights = lightHandoffs(indexRun(run), run.children!.map((child) => child.id));
        const latest = run.children!.filter((_, i) => (i * 37) % 150 >= 50).map((child) => child.id);

        expect(lights.cards.size).toBe(100);
        expect([...lights.cards].sort()).toEqual(latest.sort());
    });

    it('lights only the two end cards of a path longer than FOLD_DEPTH, and the whole way of one no longer', () => {
        const run = (from: string) => chain(200, (level) => (level === 150 ? from : undefined));
        const long = lightHandoffs(indexRun(run('n85')), ['n150']);
        const near = lightHandoffs(indexRun(run('n86')), ['n150']);

        expect([...long.cards].sort()).toEqual(['n150', 'n85']);
        expect(long.drops.size + long.stubs.size + long.buses.size).toBe(0);
        expect([...near.cards]).toEqual(['n150']);
        expect(near.drops.size).toBe(FOLD_DEPTH);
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

    /*
     | A giver that writes its handoff as it goes sends a longer text in each
     | update. It is one handoff: it lights once, when it first arrives.
     */
    it('lights a handoff once while its text grows over 20 updates', () => {
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: tree() },
        });
        const lit: (readonly string[])[] = [];
        let text = 'Ready';

        rerender({ run: tree({ ship: { from: 'plan', at: '2026-12-22T14:00:00Z', text } }) });
        lit.push(result.current);

        for (let update = 0; update < 20; update += 1) {
            act(() => vi.advanceTimersByTime(update % 2 === 0 ? 300 : HANDOFF_LIGHT_MS + 600));
            text += ' and more';
            rerender({ run: tree({ ship: { from: 'plan', at: '2026-12-22T14:00:00Z', text } }) });
            lit.push(result.current);
        }

        expect(lit.filter((ids, step) => ids.length > 0 && ids !== lit[step - 1])).toEqual([['ship']]);
    });

    /*
     | A page often draws the run before its stages load: a root with no
     | children. The data that fills it is the run's history, not news.
     */
    it('takes the first data that holds anything as history, after a run drawn empty', () => {
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: node('run', { children: [] }) },
        });

        rerender({ run: node('run') });
        rerender({ run: tree({ ship: { from: 'plan' }, check: { from: 'write' } }) });
        expect(result.current).toEqual([]);

        rerender({ run: tree({ ship: { from: 'plan' }, check: { from: 'write' }, plan: { from: 'run' } }) });
        expect(result.current).toEqual(['plan']);
    });

    it('takes nothing as new when a run is drawn empty in between, as while it reloads', () => {
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: tree({ ship: { from: 'plan' } }) },
        });

        rerender({ run: node('run', { children: [] }) });
        rerender({ run: tree({ ship: { from: 'plan' } }) });
        expect(result.current).toEqual([]);

        rerender({ run: node('run', { children: [] }) });
        rerender({ run: tree({ ship: { from: 'plan' }, check: { from: 'write' } }) });
        expect(result.current).toEqual(['check']);
    });

    it('takes the first data that holds anything as history, after a switch to a run drawn empty', () => {
        const other = (handoffs: Record<string, RunHandoff> = {}): RunNode => ({ ...tree(handoffs), id: 'other' });
        const { result, rerender } = renderHook(({ run }) => useHandoffArrivals(run), {
            initialProps: { run: tree({ ship: { from: 'plan' } }) },
        });

        rerender({ run: node('other', { children: [] }) });
        rerender({ run: other({ ship: { from: 'build' }, check: { from: 'write' } }) });
        expect(result.current).toEqual([]);

        rerender({ run: other({ ship: { from: 'build' }, check: { from: 'write' }, plan: { from: 'run' } }) });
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
