import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useTurns } from '../../components/runs/run-tree';
import { crewContext, crewCounts, crewDrawn, crewTarget, crewTools, targetParts } from './crew';
import { indexRun } from './tree';
import type { RunNode, RunStatus } from './types';

const node = (id: string, status: RunStatus, extra: Partial<RunNode> = {}): RunNode => ({ id, name: id, status, ...extra });

/*
 | lead
 | ├─ search          (done)
 | │  ├─ fetch        (done)
 | │  └─ read         (running)
 | ├─ compare         (running)
 | └─ review          (needs-person)
 |    └─ check        (failed)
 */
const crew = node('lead', 'running', {
    children: [
        node('search', 'done', { children: [node('fetch', 'done'), node('read', 'running')] }),
        node('compare', 'running'),
        node('review', 'needs-person', { children: [node('check', 'failed')] }),
    ],
});

/** A chain of `length` nodes, each under the one before. */
function chain(length: number): RunNode {
    let deepest: RunNode = node(`n${length - 1}`, 'running');

    for (let i = length - 2; i >= 0; i -= 1) {
        deepest = node(`n${i}`, 'running', { children: [deepest] });
    }

    return deepest;
}

describe('crewDrawn', () => {
    it('draws every member, breadth first from the lead, while the budget holds them all', () => {
        const drawn = crewDrawn(indexRun(crew), 2_000);

        expect(drawn.order).toEqual(['lead', 'search', 'compare', 'review', 'fetch', 'read', 'check']);
        expect([...drawn.drawn]).toEqual(drawn.order);
        expect(drawn.over.size).toBe(0);
        expect(drawn.nested.size).toBe(0);
        expect(drawn.more).toBe(0);
    });

    it('stops at the budget, breadth first, and counts under each member what was not drawn', () => {
        const drawn = crewDrawn(indexRun(crew), 5);

        expect(drawn.order).toEqual(['lead', 'search', 'compare', 'review', 'fetch']);
        // search's read, and review's check, are left out: one each.
        expect([...drawn.over]).toEqual([
            ['search', 1],
            ['review', 1],
        ]);
        expect(drawn.more).toBe(2);
    });

    it('counts a member left out with everything under it', () => {
        const drawn = crewDrawn(indexRun(crew), 2);

        expect(drawn.order).toEqual(['lead', 'search']);
        // compare (1), and review with check under it (2); under search, fetch and read.
        expect(drawn.over.get('lead')).toBe(3);
        expect(drawn.over.get('search')).toBe(2);
        expect(drawn.more).toBe(5);
    });

    it('draws the lead alone at least, whatever the budget', () => {
        expect(crewDrawn(indexRun(crew), 0).order).toEqual(['lead']);
        expect(crewDrawn(indexRun(crew), Number.NaN).order).toEqual(['lead']);
    });

    it('draws `maxDepth` levels at most, the deepest counting what is nested under it, which no budget draws', () => {
        const index = indexRun(chain(10));
        const drawn = crewDrawn(index, 2_000, 4);

        expect(drawn.order).toEqual(['n0', 'n1', 'n2', 'n3']);
        expect([...drawn.nested]).toEqual([['n3', 6]]);
        expect(drawn.more).toBe(0);
    });

    it('walks a chain 100,000 deep and a crew 100,000 wide without recursion, in about the time it draws', () => {
        const deep = crewDrawn(indexRun(chain(100_000)), 2_000);

        expect(deep.order).toHaveLength(64);
        expect(deep.nested.get('n63')).toBe(100_000 - 64);

        const wide = node('lead', 'running', { children: Array.from({ length: 100_000 }, (_, i) => node(`w${i}`, 'done')) });
        const drawn = crewDrawn(indexRun(wide), 2_000);

        expect(drawn.order).toHaveLength(2_000);
        expect(drawn.over.get('lead')).toBe(100_000 - 1_999);
        expect(drawn.more).toBe(100_000 - 1_999);
    });

    it('keeps the first node of an id, as the index does', () => {
        const twice = node('lead', 'running', { children: [node('a', 'done'), node('a', 'failed', { children: [node('b', 'done')] })] });

        expect(crewDrawn(indexRun(twice), 2_000).order).toEqual(['lead', 'a']);
    });
});

describe('crewCounts', () => {
    it('counts every member by its own status, the lead too', () => {
        const counts = crewCounts(indexRun(crew));

        expect(counts.total).toBe(7);
        expect(counts.running).toBe(3);
        expect(counts['needs-person']).toBe(1);
        expect(counts.failed).toBe(1);
        expect(counts.done).toBe(2);
    });

    it('counts a status the library does not know in the total only', () => {
        const counts = crewCounts(indexRun(node('lead', 'paused' as RunStatus, { children: [node('a', '__proto__' as RunStatus)] })));

        expect(counts.total).toBe(2);
        expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(2);
    });
});

describe('crewContext', () => {
    it('takes a context of finite tokens with a limit over 0', () => {
        expect(crewContext({ used: 41_000, limit: 200_000 })).toEqual({ used: 41_000, limit: 200_000 });
        expect(crewContext({ used: 0, limit: 1 })).toEqual({ used: 0, limit: 1 });
        // Over the limit is kept: the bar is full.
        expect(crewContext({ used: 250_000, limit: 200_000 })).toEqual({ used: 250_000, limit: 200_000 });
    });

    it.each([
        ['nothing', undefined],
        ['null', null],
        ['a list', [1, 2]],
        ['text', '41k of 200k'],
        ['no limit', { used: 5 }],
        ['a limit of 0', { used: 5, limit: 0 }],
        ['a limit below 0', { used: 5, limit: -1 }],
        ['tokens below 0', { used: -5, limit: 10 }],
        ['NaN', { used: Number.NaN, limit: 10 }],
        ['infinity', { used: 1, limit: Number.POSITIVE_INFINITY }],
        ['numbers as text', { used: '5', limit: '10' }],
    ])('leaves out %s', (_name, value) => {
        expect(crewContext(value)).toBeNull();
    });
});

describe('crewTools', () => {
    it('keeps the tools that are text, a number written out, and leaves out the rest', () => {
        expect(crewTools(['search', 7, null, '', { name: 'x' }, 'read'])).toEqual(['search', '7', 'read']);
    });

    it('takes anything but a list as none', () => {
        expect(crewTools('search')).toEqual([]);
        expect(crewTools(undefined)).toEqual([]);
        expect(crewTools({ length: 2, 0: 'a', 1: 'b' })).toEqual([]);
    });
});

describe('crewTarget and targetParts', () => {
    it('names what is sent to a member by its id as it is, what is sent, its attempt and visit, and the turn', () => {
        const target = crewTarget(node('5', 'failed', { attempt: 2 }), 'retry', 3);

        expect(target).toBe('["5","retry",2,1,3]');
        expect(targetParts(target)).toEqual({ id: '5', sent: 'retry' });
    });

    it('keeps a number id apart from the same id as text', () => {
        const asNumber = crewTarget({ id: 5 as unknown as string, name: 'a', status: 'failed' }, 'retry', 0);

        expect(asNumber).not.toBe(crewTarget(node('5', 'failed'), 'retry', 0));
        expect(targetParts(asNumber).id).toBe(5);
    });

    it('reads an attempt or visit that is not a finite number as the first', () => {
        expect(crewTarget(node('a', 'failed', { attempt: Number.NaN, visit: '2' as unknown as number }), 'answer', 0)).toBe('["a","answer",1,1,0]');
    });
});

/* The run tree's turns hook, which the crew shares for Retry's target. */
describe('useTurns, as the crew counts a Retry’s turns', () => {
    const run = (status: RunStatus, id = 'run') => indexRun(node(id, 'running', { children: [node('chart', status)] }));
    const chartOf = (index: ReturnType<typeof run>) => index.nodes.get('chart')!.node;

    it('counts a turn each time a member retried moves from Retry to Stop or back', () => {
        const { result, rerender } = renderHook(({ index }) => useTurns(index, index.root.id), { initialProps: { index: run('failed') } });

        let turn = -1;

        act(() => {
            turn = result.current.note(chartOf(run('failed')));
        });
        expect(turn).toBe(0);

        rerender({ index: run('running') });
        expect(result.current.turnOf(chartOf(run('running')))).toBe(1);

        rerender({ index: run('failed') });
        expect(result.current.turnOf(chartOf(run('failed')))).toBe(2);
    });

    it('counts no turn between failed and stopped, or running and waiting', () => {
        const { result, rerender } = renderHook(({ index }) => useTurns(index, index.root.id), { initialProps: { index: run('failed') } });

        act(() => {
            result.current.note(chartOf(run('failed')));
        });
        rerender({ index: run('stopped') });
        expect(result.current.turnOf(chartOf(run('stopped')))).toBe(0);
    });

    it('follows only the members sent to, and starts afresh for another run', () => {
        const { result, rerender } = renderHook(({ index }) => useTurns(index, index.root.id), { initialProps: { index: run('failed') } });

        expect(result.current.turnOf(chartOf(run('failed')))).toBe(0);

        act(() => {
            result.current.note(chartOf(run('failed')));
        });
        rerender({ index: run('running') });
        expect(result.current.turnOf(chartOf(run('running')))).toBe(1);

        rerender({ index: run('running', 'other') });
        expect(result.current.turnOf(chartOf(run('running', 'other')))).toBe(0);
    });

    it('follows what the groupOf in its options gives, as an answer follows the question asked', () => {
        const asks = (reason: string) => indexRun(node('run', 'running', { children: [node('chart', 'needs-person', { reason })] }));
        const question = (member: RunNode) => (member.status === 'needs-person' ? String(member.reason) : null);
        const { result, rerender } = renderHook(({ index }) => useTurns(index, index.root.id, { groupOf: question }), { initialProps: { index: asks('Ship it?') } });

        act(() => {
            result.current.note(chartOf(asks('Ship it?')));
        });
        rerender({ index: asks('Ship it?') });
        expect(result.current.turnOf(chartOf(asks('Ship it?')))).toBe(0);

        rerender({ index: asks('Ship it now?') });
        expect(result.current.turnOf(chartOf(asks('Ship it now?')))).toBe(1);
    });

    it('keeps its turns for a lead whose id is NaN, as the same run drawn again', () => {
        const nan = (status: RunStatus) => indexRun(node(Number.NaN as unknown as string, 'running', { children: [node('chart', status)] }));
        const { result, rerender } = renderHook(({ index }) => useTurns(index, index.root.id), { initialProps: { index: nan('failed') } });

        act(() => {
            result.current.note(chartOf(nan('failed')));
        });
        rerender({ index: nan('running') });
        expect(result.current.turnOf(chartOf(nan('running')))).toBe(1);
    });
});
