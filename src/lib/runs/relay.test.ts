import { act, renderHook } from '@testing-library/react';
import { useMemo } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HANDOFF_LIGHT_MS, handoffKey, HANDOFFS_LIT } from './handoffs';
import {
    countRelay,
    groupHandoffItems,
    indexRelay,
    placeHandoffs,
    relayHandoffKey,
    useRelayArrivals,
    useRelayRun,
} from './relay';
import type { RunHandoff, RunHandoffItemKind, RunPart, RunRelay } from './types';

/** The relay's arrivals as a view draws them: read once, its run worked out, the keys lit as a list. */
function useArrivals(data: RunRelay): string[] {
    const index = useMemo(() => indexRelay(data), [data]);
    const run = useRelayRun(index);

    return [...useRelayArrivals(index, run).lit];
}

const step = (id: string, extra: Partial<RunPart> = {}): RunPart => ({ id, name: id, status: 'done', ...extra });

/** A relay of plan, build, check and ship, with the handoffs given. */
const relay = (handoffs: RunHandoff[], extra: Partial<RunRelay> = {}): RunRelay => ({
    steps: [step('plan'), step('build'), step('check'), step('ship')],
    handoffs,
    ...extra,
});

/** Each gap's handoffs by text, from the gap before the first step to the one after the last. */
const gaps = (data: RunRelay) => placeHandoffs(data).gaps.map((gap) => gap.map((handoff) => handoff.text));
const unknown = (data: RunRelay) => placeHandoffs(data).unknown.map((handoff) => handoff.text);

describe('placeHandoffs', () => {
    it('puts a handoff between the step that gave it and the next one', () => {
        expect(gaps(relay([{ from: 'plan', to: 'build', text: 'a' }, { from: 'check', to: 'ship', text: 'b' }]))).toEqual([
            [],
            ['a'],
            [],
            ['b'],
            [],
        ]);
    });

    /*
     | A handoff that skips a step still sits right after its giver: the relay
     | reads left to right, and the card names the step it goes to.
     */
    it('puts a handoff that skips steps right after its giver', () => {
        expect(gaps(relay([{ from: 'plan', to: 'ship', text: 'a' }]))).toEqual([[], ['a'], [], [], []]);
    });

    it('keeps the handoffs between two steps in the order given', () => {
        expect(
            gaps(relay([
                { from: 'build', to: 'check', text: 'b' },
                { from: 'build', to: 'check', text: 'a' },
            ]))[2],
        ).toEqual(['b', 'a']);
    });

    it('puts a handoff from outside the relay right before the step it went to', () => {
        expect(gaps(relay([{ to: 'plan', text: 'a' }, { from: 'elsewhere', to: 'check', text: 'b' }]))).toEqual([
            ['a'],
            [],
            ['b'],
            [],
            [],
        ]);
    });

    it('puts a handoff not yet taken right after its giver, after the last step too', () => {
        expect(gaps(relay([{ from: 'ship', text: 'a' }, { from: 'build', to: 'nowhere', text: 'b' }]))).toEqual([
            [],
            [],
            ['b'],
            [],
            ['a'],
        ]);
    });

    /* A handoff back to an earlier step breaks the relay's order; it stays with its giver. */
    it('keeps a handoff back to an earlier step with its giver', () => {
        expect(gaps(relay([{ from: 'check', to: 'plan', text: 'a' }]))).toEqual([[], [], [], ['a'], []]);
    });

    /* One column at the end holds every handoff whose steps the relay does not list. */
    it('puts a handoff naming no step of the relay in the unknown step’s column', () => {
        expect(gaps(relay([{ text: 'a' }, { from: 'elsewhere', to: 'nowhere', text: 'b' }]))).toEqual([[], [], [], [], []]);
        expect(unknown(relay([{ text: 'a' }, { from: 'elsewhere', to: 'nowhere', text: 'b' }]))).toEqual(['a', 'b']);
    });

    it('has one gap, after no step, for a relay with no steps, and its handoffs in the unknown column', () => {
        expect(gaps({ steps: [], handoffs: [{ text: 'a' }] })).toEqual([[]]);
        expect(unknown({ steps: [], handoffs: [{ text: 'a' }] })).toEqual(['a']);
    });
});

/*
 | A relay's JSON is a host's. The relay reads it once: what is not an
 | object is left out, a list that is not an array is none, and each id
 | keeps its first step or handoff, as #26's index keeps its first node.
 */
describe('indexRelay', () => {
    it('leaves out entries that are not objects, and reads a list that is not an array as none', () => {
        const index = indexRelay({
            id: 'r',
            steps: [null, 'a', 7, [], step('a'), { name: 'No id', status: 'done' }, step('b')],
            handoffs: [
                null,
                'x',
                { from: 'a', to: 'b', items: [null, 'abc', { label: 'x.md', kind: 'file' }, []] },
                { from: 'a', to: 'b', items: 'abc' },
                { from: 'a', to: 'b', items: { label: 'one' } },
            ],
        } as unknown as RunRelay);

        expect(index.steps.map(({ id }) => id)).toEqual(['a', 'b']);
        expect(index.handoffs.map(({ items }) => items)).toEqual([1, 0, 0]);
        expect(index.counts).toEqual({ steps: 2, handoffs: 3, items: 1, lost: 0 });
        expect(indexRelay({ steps: null, handoffs: undefined } as unknown as RunRelay).empty).toBe(true);
    });

    it('keeps the first step and the first handoff of each id, and names those left out', () => {
        const index = indexRelay({
            steps: [step('edit', { name: 'Edit' }), step('verify'), step('edit', { name: 'Edit again' })],
            handoffs: [
                { id: 'h1', from: 'edit', to: 'verify', text: 'first' },
                { id: 'h1', from: 'verify', to: 'edit', text: 'again' },
                { id: 7, from: 'edit', to: 'verify' },
            ],
        } as unknown as RunRelay);

        expect(index.steps.map(({ step: one }) => one.name)).toEqual(['Edit', 'verify']);
        expect(index.handoffs.map(({ key }) => key)).toEqual(['id:h1', 'id:7']);
        expect(index.duplicates).toEqual({ steps: ['edit'], handoffs: ['h1'] });
    });

    /* A key is built from ids and moments, never from the host's objects: a cycle or a symbol cannot break it. */
    it('builds keys from ids and moments only, so cyclic or odd values in a handoff never throw', () => {
        const cycle: Record<string, unknown> = {};

        cycle.self = cycle;

        expect(() =>
            indexRelay({
                steps: [step('a'), step('b')],
                handoffs: [
                    { from: cycle, to: 'b', text: cycle, at: cycle },
                    { from: 'a', to: Symbol('b'), items: [{ label: Symbol('x') }] },
                ] as unknown as RunHandoff[],
            }),
        ).not.toThrow();
    });
});

describe('relayHandoffKey', () => {
    it('tells handoffs apart by id when they have one', () => {
        expect(relayHandoffKey({ id: 'h1', text: 'a' })).toBe(relayHandoffKey({ id: 'h1', text: 'b' }));
        expect(relayHandoffKey({ id: 'h1' })).not.toBe(relayHandoffKey({ id: 'h2' }));
    });

    /* A fan-out hands work to each branch at once: who took it tells them apart. */
    it('tells them apart by giver, taker, moment and occurrence without one, never by text', () => {
        const base = { from: 'plan', to: 'build', at: '2026-12-22T14:00:00Z', text: 'Go' };

        expect(relayHandoffKey(base)).toBe(relayHandoffKey({ ...base, at: Date.parse('2026-12-22T14:00:00Z') }));
        expect(relayHandoffKey(base)).not.toBe(relayHandoffKey({ ...base, to: 'check' }));
        expect(relayHandoffKey(base)).not.toBe(relayHandoffKey({ ...base, from: 'check' }));
        expect(relayHandoffKey(base)).not.toBe(relayHandoffKey({ ...base, at: '2026-12-22T14:00:01Z' }));
        expect(relayHandoffKey(base)).not.toBe(relayHandoffKey(base, 1));
        // A giver that writes its handoff as it goes sends a longer text each time: the same handoff.
        expect(relayHandoffKey(base)).toBe(relayHandoffKey({ ...base, text: 'Go on, and on' }));
    });

    /* #26's handoffKey takes the receiver and the occurrence: the relay's key is the same key, with its taker as the receiver. */
    it('keys a handoff with no id as #26’s handoffKey does, its taker the receiver', () => {
        const base = { from: 'plan', to: 'build', at: '2026-12-22T14:00:00Z', text: 'Go' };

        expect(relayHandoffKey(base, 2)).toBe(handoffKey(base, 'build', 2));
        expect(relayHandoffKey({ ...base, id: 'h1' })).toBe(handoffKey({ ...base, id: 'h1' }));
    });

    it('counts two handoffs alike in giver, taker and moment apart by their order', () => {
        const index = indexRelay(relay([
            { from: 'plan', to: 'build', text: 'one' },
            { from: 'plan', to: 'build', text: 'two' },
        ]));

        expect(index.handoffs.map(({ key }) => key)).toEqual([
            relayHandoffKey({ from: 'plan', to: 'build' }, 0),
            relayHandoffKey({ from: 'plan', to: 'build' }, 1),
        ]);
    });

    /* A JSON API may send a null id: that is no id. */
    it('takes a null id for none', () => {
        const base = { from: 'plan', to: 'build', at: '2026-12-22T14:00:00Z', text: 'Go' };

        expect(relayHandoffKey({ ...base, id: null })).toBe(relayHandoffKey(base));
        expect(relayHandoffKey({ ...base, id: null })).not.toBe(relayHandoffKey({ ...base, id: null, to: 'check' }));
    });
});

describe('groupHandoffItems', () => {
    it('groups items by kind: files, sources, facts, decisions, notes, then the rest', () => {
        const groups = groupHandoffItems([
            { label: 'n', kind: 'note' },
            { label: 'x' },
            { label: 'f1', kind: 'file' },
            { label: 'd', kind: 'decision' },
            { label: 'fact', kind: 'fact' },
            { label: 'f2', kind: 'file' },
            { label: 's', kind: 'source' },
        ]);

        expect(groups.map((group) => [group.kind, group.items.map((item) => item.label)])).toEqual([
            ['file', ['f1', 'f2']],
            ['source', ['s']],
            ['fact', ['fact']],
            ['decision', ['d']],
            ['note', ['n']],
            ['other', ['x']],
        ]);
    });

    /* A newer server may send a kind this library does not know, or a host a key of a plain object: none is dropped. */
    it('lists an item of a kind it does not know with the rest, in its order', () => {
        const groups = groupHandoffItems([
            { label: 'x', kind: 'image' as RunHandoffItemKind },
            { label: 'f', kind: 'file' },
            { label: 'p', kind: '__proto__' as RunHandoffItemKind },
            { label: 'y' },
        ]);

        expect(groups.map((group) => [group.kind, group.items.map((item) => item.label)])).toEqual([
            ['file', ['f']],
            ['other', ['x', 'p', 'y']],
        ]);
    });

    it('leaves out the kinds a handoff did not pass on', () => {
        expect(groupHandoffItems([{ label: 'a', kind: 'fact' }]).map((group) => group.kind)).toEqual(['fact']);
        expect(groupHandoffItems([])).toEqual([]);
        expect(groupHandoffItems(undefined)).toEqual([]);
    });
});

describe('countRelay', () => {
    it('counts the steps, the handoffs, the items passed on and those lost', () => {
        expect(
            countRelay(relay([
                { from: 'plan', to: 'build', items: [{ label: 'a' }, { label: 'b', lost: true }] },
                { from: 'build', to: 'check', items: [{ label: 'c', lost: true, reason: 'Too big' }] },
                { from: 'check', to: 'ship' },
            ])),
        ).toEqual({ steps: 4, handoffs: 3, items: 3, lost: 2 });
    });
});

describe('useRelayArrivals', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const given = { from: 'plan', to: 'build', text: 'Plan done', at: '2026-12-22T14:00:00Z' };
    const next = { from: 'build', to: 'check', text: 'Built', at: '2026-12-22T14:05:00Z' };

    it('lights none of the handoffs a relay holds when first drawn', () => {
        const { result } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([given]) },
        });

        expect(result.current).toEqual([]);
    });

    it('lights a handoff that arrives, for a while', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([given]) },
        });

        rerender({ data: relay([given, next]) });

        expect(result.current).toEqual([relayHandoffKey(next)]);

        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS));

        expect(result.current).toEqual([]);
    });

    it('does not light the same handoff again in fresh data', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([given]) },
        });

        rerender({ data: relay([{ ...given }]) });

        expect(result.current).toEqual([]);
    });

    /* Another run is drawn afresh: its handoffs are history, and the light of the run before goes out. */
    it('lights nothing when the relay is another run, by its id', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([given], { id: 'run-1' }) },
        });

        rerender({ data: relay([given, next], { id: 'run-1' }) });
        expect(result.current).toEqual([relayHandoffKey(next)]);

        rerender({ data: relay([given, next, { from: 'check', to: 'ship', text: 'Checked' }], { id: 'run-2' }) });
        expect(result.current).toEqual([]);
    });

    it('takes a null id for none, telling runs apart by their steps', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([given], { id: null }) },
        });

        rerender({ data: relay([given, next]) });
        expect(result.current).toEqual([relayHandoffKey(next)]);

        rerender({
            data: { id: null, steps: [step('a'), step('b')], handoffs: [{ from: 'a', to: 'b', text: 'New run' }] },
        });
        expect(result.current).toEqual([]);
    });

    it('takes a relay with no id and no step in common for another run', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([given]) },
        });

        rerender({
            data: { steps: [step('a'), step('b')], handoffs: [{ from: 'a', to: 'b', text: 'New run' }] },
        });

        expect(result.current).toEqual([]);
    });

    /* An app may draw an empty relay while it loads: the run that replaces it is history too. */
    it('takes the first steps after an empty relay for the run itself, not news', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: { steps: [], handoffs: [] } as RunRelay },
        });

        rerender({ data: relay([given, next]) });

        expect(result.current).toEqual([]);
    });

    it('lets a later arrival take the light from an earlier one', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([]) },
        });

        rerender({ data: relay([given]) });
        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS / 2));
        rerender({ data: relay([given, next]) });

        expect(result.current).toEqual([relayHandoffKey(next)]);

        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS / 2));
        expect(result.current).toEqual([relayHandoffKey(next)]);

        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS / 2));
        expect(result.current).toEqual([]);
    });

    /* A relay drawn empty while it loads, with its run's id from the route: the data that fills it is history. */
    it('lights nothing when the first data that holds anything comes after an empty relay of the same id', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: { id: 'run-81', steps: [], handoffs: [] } as RunRelay },
        });

        rerender({ data: relay([given, next], { id: 'run-81' }) });
        expect(result.current).toEqual([]);

        rerender({ data: relay([given, next, { from: 'check', to: 'ship', text: 'Checked' }], { id: 'run-81' }) });
        expect(result.current).toEqual([relayHandoffKey({ from: 'check', to: 'ship' })]);
    });

    it('takes an empty relay between two of one run as no change', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([given]) },
        });

        rerender({ data: { steps: [], handoffs: [] } });
        rerender({ data: relay([given, next]) });

        expect(result.current).toEqual([relayHandoffKey(next)]);
    });

    it('does not light a handoff again when only its text grows', () => {
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([given]) },
        });

        rerender({ data: relay([given, next]) });
        act(() => vi.advanceTimersByTime(HANDOFF_LIGHT_MS));

        for (let word = 1; word <= 20; word += 1) {
            rerender({ data: relay([given, { ...next, text: `Built ${'more '.repeat(word)}` }]) });
            expect(result.current).toEqual([]);
        }
    });

    it(`lights at most ${HANDOFFS_LIT} of the handoffs that arrive together, the most recent`, () => {
        const many = (ids: string) =>
            Array.from({ length: 300 }, (_, i): RunHandoff => ({
                id: `${ids}-${i}`,
                from: 'plan',
                to: 'build',
                at: Date.UTC(2026, 11, 22, 14, 0, 300 - i),
            }));
        const { result, rerender } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay(many('a'), { id: 'r' }) },
        });

        rerender({ data: relay(many('b'), { id: 'r' }) });

        expect(result.current).toHaveLength(HANDOFFS_LIT);
        // The handoffs are listed newest first: the hundred most recent are the first hundred.
        expect(result.current).toEqual(Array.from({ length: HANDOFFS_LIT }, (_, i) => `id:b-${i}`));
    });

    it('clears its timer when the view goes', () => {
        const { rerender, unmount } = renderHook(({ data }) => useArrivals(data), {
            initialProps: { data: relay([]) },
        });

        const before = vi.getTimerCount();

        rerender({ data: relay([given]) });
        expect(vi.getTimerCount()).toBe(before + 1);

        unmount();
        expect(vi.getTimerCount()).toBe(before);
    });
});
