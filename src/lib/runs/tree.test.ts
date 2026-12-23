import { describe, expect, it } from 'vitest';
import {
    countStatuses,
    findNode,
    flattenRun,
    indexRun,
    pathBetween,
    rollUpSpan,
    rollUpTotals,
    runsLive,
    spanAt,
} from './tree';
import type { RunNode, RunStatus } from './types';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => T0 + seconds * 1_000;

const node = (
    id: string,
    status: RunStatus,
    extra: Partial<RunNode> = {},
): RunNode => ({ id, name: id, status, ...extra });

/*
 | run
 | ├─ plan                (done, 0s to 60s)
 | ├─ build  (group)      (running, from 60s)
 | │  ├─ write            (done, 60s to 100s)
 | │  └─ check            (running, from 100s)
 | └─ ship                (not started)
 */
const run = node('run', 'running', {
    start: at(0),
    children: [
        node('plan', 'done', { start: at(0), end: at(60) }),
        node('build', 'running', {
            start: at(60),
            children: [
                node('write', 'done', { start: at(60), end: at(100) }),
                node('check', 'running', { start: at(100) }),
            ],
        }),
        node('ship', 'not-started'),
    ],
});

describe('flattenRun and findNode', () => {
    it('lists the nodes depth first, the root first', () => {
        expect(flattenRun(run).map((n) => n.id)).toEqual([
            'run',
            'plan',
            'build',
            'write',
            'check',
            'ship',
        ]);
    });

    it('finds a node by id anywhere in the tree', () => {
        expect(findNode(run, 'check')?.status).toBe('running');
        expect(findNode(run, 'run')).toBe(run);
        expect(findNode(run, 'nowhere')).toBeNull();
    });
});

describe('rollUpSpan', () => {
    /*
     | A branch's whole time is the wall-clock span from its first start to
     | its last end, not a sum: parallel branches overlap, and a sum would
     | count the same minute twice.
     */
    it('spans a finished subtree from its first start to its last end', () => {
        const parallel = node('tests', 'done', {
            parallel: true,
            children: [
                node('unit', 'done', { start: at(10), end: at(70) }),
                node('lint', 'done', { start: at(12), end: at(30) }),
                node('types', 'done', { start: at(11), end: at(95) }),
            ],
        });

        expect(rollUpSpan(parallel, at(500))).toEqual({ start: at(10), end: at(95), live: false });
    });

    it('runs a subtree to now while any node in it is live', () => {
        expect(rollUpSpan(run, at(130))).toEqual({ start: at(0), end: at(130), live: true });
        expect(rollUpSpan(findNode(run, 'build')!, at(130))).toEqual({
            start: at(60),
            end: at(130),
            live: true,
        });
    });

    it('counts the node’s own times as well as its children’s', () => {
        const group = node('group', 'done', {
            start: at(5),
            end: at(200),
            children: [node('inner', 'done', { start: at(10), end: at(20) })],
        });

        expect(rollUpSpan(group, at(500))).toEqual({ start: at(5), end: at(200), live: false });
    });

    it('leaves out nodes not started', () => {
        const waiting = node('stage', 'done', {
            children: [
                node('first', 'done', { start: at(1), end: at(2) }),
                node('second', 'not-started', { start: at(50) }),
            ],
        });

        expect(rollUpSpan(waiting, at(500))).toEqual({ start: at(1), end: at(2), live: false });
    });

    it('has no span when nothing in the subtree has started', () => {
        expect(rollUpSpan(node('empty', 'not-started', { children: [node('a', 'not-started')] }), at(9))).toBeNull();
    });

    it('keeps the last known end when an ended node does not say when it ended', () => {
        const partly = node('stage', 'failed', {
            children: [
                node('a', 'done', { start: at(1), end: at(4) }),
                node('b', 'failed', { start: at(2) }),
            ],
        });

        expect(rollUpSpan(partly, at(500))).toEqual({ start: at(1), end: at(4), live: false });
    });

    /*
     | A node that started after the last known end ran at least until it
     | started, so the subtree's time does not end before it.
     */
    it('does not end before the latest start in the subtree', () => {
        const partly = node('stage', 'failed', {
            children: [
                node('a', 'done', { start: at(1), end: at(4) }),
                node('b', 'failed', { start: at(600) }),
            ],
        });

        expect(rollUpSpan(partly, at(999))).toEqual({ start: at(1), end: at(600), live: false });
    });

    /*
     | A branch between its commands is running but may carry no start of its
     | own; its time still runs from its subtree's first start to now.
     */
    it('runs to now while a live node in it has no start of its own', () => {
        const branch = node('links', 'running', {
            children: [node('command', 'done', { start: at(0), end: at(30) })],
        });

        expect(rollUpSpan(branch, at(600))).toEqual({ start: at(0), end: at(600), live: true });
        expect(rollUpSpan(node('run', 'done', { children: [branch] }), at(600))).toEqual({
            start: at(0),
            end: at(600),
            live: true,
        });
    });

    it('has an unknown end when no node in the subtree has one', () => {
        expect(rollUpSpan(node('a', 'stopped', { start: at(3) }), at(500))).toEqual({
            start: at(3),
            end: null,
            live: false,
        });
    });
});

describe('rollUpTotals', () => {
    it('sums cost and tokens over the node and everything under it', () => {
        const crew = node('lead', 'running', {
            cost: 0.5,
            tokens: 1_000,
            children: [
                node('a', 'done', { cost: 0.25, tokens: 500 }),
                node('b', 'running', { children: [node('c', 'done', { cost: 1, tokens: 2_500 })] }),
            ],
        });

        expect(rollUpTotals(crew)).toEqual({ cost: 1.75, tokens: 4_000 });
        expect(rollUpTotals(findNode(crew, 'b')!)).toEqual({ cost: 1, tokens: 2_500 });
    });

    /*
     | A host whose events carry no cost or tokens maps a tree with none, and
     | a view must show none rather than $0.00.
     */
    it('has no total of what no node carries', () => {
        expect(rollUpTotals(run)).toEqual({ cost: null, tokens: null });
        expect(rollUpTotals(node('a', 'done', { cost: 0 }))).toEqual({ cost: 0, tokens: null });
    });
});

describe('countStatuses', () => {
    it('counts the nodes under the root, not the root itself', () => {
        const counts = countStatuses(run);

        expect(counts.total).toBe(5);
        expect(counts.done).toBe(2);
        expect(counts['not-started']).toBe(1);
    });

    /*
     | A group runs because its inner stage runs: that is one thing running,
     | not two. A node counts under its status unless a node under it has
     | the same status, which is counted instead.
     */
    it('counts a status once on each branch, at the deepest node that has it', () => {
        expect(countStatuses(run).running).toBe(1);
    });

    it('still counts a parent whose status no child shares', () => {
        const gated = node('run', 'needs-person', {
            children: [
                node('review', 'needs-person', {
                    children: [node('inner', 'not-started')],
                }),
                node('tests', 'failed', {
                    parallel: true,
                    children: [
                        node('unit', 'failed'),
                        node('lint', 'failed'),
                        node('types', 'stopped'),
                    ],
                }),
            ],
        });

        const counts = countStatuses(gated);

        expect(counts['needs-person']).toBe(1);
        expect(counts.failed).toBe(2);
        expect(counts.stopped).toBe(1);
        expect(counts.total).toBe(6);
    });

    it('counts nothing for a run with no nodes yet', () => {
        expect(countStatuses(node('run', 'not-started'))).toEqual({
            total: 0,
            'not-started': 0,
            running: 0,
            'needs-person': 0,
            waiting: 0,
            done: 0,
            failed: 0,
            stopped: 0,
        });
    });
});

describe('runsLive', () => {
    it('is true while any started node runs to now', () => {
        expect(runsLive(run)).toBe(true);
    });

    it('is true while a live node with no start of its own has started work under it', () => {
        expect(
            runsLive(node('links', 'running', { children: [node('command', 'done', { start: at(0), end: at(30) })] })),
        ).toBe(true);
    });

    it('is false when every node has ended, or the live ones have not started', () => {
        expect(runsLive(node('a', 'done', { start: at(0), end: at(1) }))).toBe(false);
        expect(runsLive(node('a', 'running'))).toBe(false);
        expect(runsLive(node('a', 'waiting', { start: at(0), end: at(4) }))).toBe(false);
    });
});

describe('pathBetween', () => {
    it('goes between siblings through their parent', () => {
        expect(pathBetween(indexRun(run), 'plan', 'ship')).toEqual(['plan', 'run', 'ship']);
    });

    it('goes down from a node to one under it', () => {
        expect(pathBetween(indexRun(run), 'run', 'check')).toEqual(['run', 'build', 'check']);
    });

    it('goes up from a node to one over it', () => {
        expect(pathBetween(indexRun(run), 'write', 'run')).toEqual(['write', 'build', 'run']);
    });

    it('goes between cousins through their nearest shared ancestor', () => {
        expect(pathBetween(indexRun(run), 'check', 'plan')).toEqual(['check', 'build', 'run', 'plan']);
    });

    it('is the node alone from a node to itself', () => {
        expect(pathBetween(indexRun(run), 'ship', 'ship')).toEqual(['ship']);
    });

    it('has no path to a node not in the tree', () => {
        expect(pathBetween(indexRun(run), 'plan', 'nowhere')).toBeNull();
        expect(pathBetween(indexRun(run), 'nowhere', 'plan')).toBeNull();
    });

    /*
     | A view that lights a path asks for none longer than it draws: past
     | that many steps there is no path, and the climb stops there.
     */
    it('has no path longer than the most steps asked for', () => {
        expect(pathBetween(indexRun(run), 'check', 'plan', 3)).toEqual(['check', 'build', 'run', 'plan']);
        expect(pathBetween(indexRun(run), 'check', 'plan', 2)).toBeNull();
        expect(pathBetween(indexRun(run), 'run', 'check', 1)).toBeNull();
        expect(pathBetween(indexRun(run), 'ship', 'ship', 0)).toEqual(['ship']);
    });
});

/*
 | Ids are meant to be unique, but a run's data comes from a host, and an id
 | given twice must neither hang nor crash a view. Each id keeps its first
 | node, depth first; a later node with the same id is left out, with what
 | is under it, so a node that holds itself ends too.
 */
describe('a run whose ids repeat', () => {
    const repeated = node('r', 'running', {
        children: [
            node('a', 'done', { children: [node('a', 'failed', { children: [node('x', 'done')] })] }),
            node('b', 'done'),
            node('a', 'failed'),
        ],
    });

    it('keeps the first node of an id and leaves out a later one, with what is under it', () => {
        expect(flattenRun(repeated).map((part) => `${part.id}:${part.status}`)).toEqual([
            'r:running',
            'a:done',
            'b:done',
        ]);
        expect(countStatuses(repeated)).toMatchObject({ total: 2, done: 2, failed: 0 });
        expect(findNode(repeated, 'x')).toBeNull();
    });

    it('indexes each id once, its parent the first node’s, and names the ids given twice', () => {
        const index = indexRun(repeated);

        expect([...index.nodes.keys()]).toEqual(['r', 'a', 'b']);
        expect(index.nodes.get('a')).toMatchObject({ parent: 'r', depth: 1, position: 0, size: 0 });
        expect(index.nodes.get('b')).toMatchObject({ parent: 'r', depth: 1, position: 1 });
        expect(index.nodes.get('r')!.children.map((child) => child.id)).toEqual(['a', 'b']);
        expect(index.duplicates).toEqual(['a', 'a']);
    });

    it('ends on a node that holds itself', () => {
        const looped = { id: 'a', name: 'a', status: 'running' as const, children: [] as RunNode[] };

        looped.children.push(looped);

        expect(flattenRun(looped)).toEqual([looped]);
        expect(countStatuses(looped).total).toBe(0);
        expect(rollUpTotals(looped)).toEqual({ cost: null, tokens: null });
        expect(rollUpSpan(looped, at(10))).toBeNull();
    });
});

/** A chain `depth` nodes under its root, each the only child of the one over it, the last running. */
const chain = (depth: number): RunNode => {
    let current = node(`n${depth}`, 'running', { start: at(depth), cost: 1 });

    for (let level = depth - 1; level >= 0; level -= 1) {
        current = node(`n${level}`, 'running', { start: at(level), children: [current] });
    }

    return current;
};

/** A run `count` children wide, each finished, a second long. */
const wide = (count: number): RunNode =>
    node('root', 'running', {
        start: at(0),
        children: Array.from({ length: count }, (_, i) =>
            node(`n${i}`, 'done', { start: at(i % 1_000), end: at((i % 1_000) + 1), cost: 1 }),
        ),
    });

/*
 | A run's JSON can nest as deep as a host sends it, so no helper recurses
 | over run data or spreads its moments into one call: either overflows the
 | stack on a run deep or wide enough.
 */
describe('a run deep or wide', () => {
    it('walks a chain 100,000 deep without overflowing the stack', () => {
        const deep = chain(100_000);

        expect(flattenRun(deep)).toHaveLength(100_001);
        expect(countStatuses(deep)).toMatchObject({ total: 100_000, running: 1 });
        expect(rollUpSpan(deep, at(200_000))).toEqual({ start: at(0), end: at(200_000), live: true });
        expect(rollUpTotals(deep)).toEqual({ cost: 1, tokens: null });
        expect(runsLive(deep)).toBe(true);
        expect(pathBetween(indexRun(deep), 'n100000', 'n0')).toHaveLength(100_001);
    });

    it('rolls up a run 100,000 wide', () => {
        const flat = wide(100_000);

        expect(rollUpSpan(flat, at(5_000))).toEqual({ start: at(0), end: at(5_000), live: true });
        expect(rollUpSpan(flat.children![0], at(5_000))).toEqual({ start: at(0), end: at(1), live: false });
        expect(rollUpTotals(flat)).toEqual({ cost: 100_000, tokens: null });
        expect(countStatuses(flat)).toMatchObject({ total: 100_000, done: 100_000 });
    });

    /*
     | A view takes every card's span on each tick. From the index that is
     | one pass over the run, so a chain four times as long costs about four
     | times as much, not sixteen. Timed as the best of five, on a machine
     | that may be busy, so the bound is loose: under ten times.
     */
    it('indexes a run, and spans every node in it, in time linear in its size', () => {
        const tick = (run: RunNode) => {
            const best = { ms: Number.POSITIVE_INFINITY };

            for (let round = 0; round < 5; round += 1) {
                const started = performance.now();
                const index = indexRun(run);

                index.nodes.forEach((entry) => spanAt(entry.span, at(10_000)));
                best.ms = Math.min(best.ms, performance.now() - started);
            }

            return best.ms;
        };
        const [t500, t1000, t2000] = [tick(chain(500)), tick(chain(1_000)), tick(chain(2_000))];

        console.info(`index and spans: chain 500 ${t500.toFixed(2)} ms, 1000 ${t1000.toFixed(2)} ms, 2000 ${t2000.toFixed(2)} ms`);
        expect(t2000).toBeLessThan(Math.max(t500, 0.5) * 10);

        const started = performance.now();
        const index = indexRun(wide(100_000));

        index.nodes.forEach((entry) => spanAt(entry.span, at(10_000)));
        console.info(`index and spans: flat 100,000 ${(performance.now() - started).toFixed(2)} ms`);
        expect(index.nodes.size).toBe(100_001);
    });

    /*
     | Counted rather than timed: indexing reads each node a fixed number of
     | times, however deep it sits.
     */
    it('reads each node of a chain a fixed number of times to index it and span every node', () => {
        const reads = new Map<string, number>();
        const counted = (part: RunNode): RunNode =>
            new Proxy(part, {
                get(target, key, receiver) {
                    reads.set(target.id, (reads.get(target.id) ?? 0) + 1);

                    return Reflect.get(target, key, receiver);
                },
            });
        let current = counted(node('n2000', 'running', { start: at(2_000) }));

        for (let level = 1_999; level >= 0; level -= 1) {
            current = counted(node(`n${level}`, 'running', { start: at(level), children: [current] }));
        }

        reads.clear();

        const index = indexRun(current);

        index.nodes.forEach((entry) => spanAt(entry.span, at(10_000)));

        expect(Math.max(...reads.values())).toBeLessThanOrEqual(30);
    });
});
