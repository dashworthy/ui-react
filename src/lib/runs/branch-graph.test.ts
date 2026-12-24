import { describe, expect, it } from 'vitest';
import { GROUP_ROWS, joinedForks, layoutBranches } from './branch-graph';
import type { BranchLayout } from './branch-graph';
import type { RunNode, RunStatus } from './types';
import { cpuMs, leastCpuMs } from '../../test-timing';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const SECOND = 1_000;
const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();

const node = (id: string, status: RunStatus, start?: number, end?: number, extra: Partial<RunNode> = {}): RunNode => ({
    id,
    name: id,
    status,
    start: start === undefined ? undefined : at(start),
    end: end === undefined ? undefined : at(end),
    ...extra,
});

/** A parallel stage from `start` to `end`, its branches under it. */
const fork = (id: string, status: RunStatus, start: number, end: number | undefined, ...children: RunNode[]): RunNode =>
    node(id, status, start, end, { parallel: true, children });

const group = (id: string, status: RunStatus, start: number, end: number | undefined, ...children: RunNode[]): RunNode =>
    node(id, status, start, end, { children });

const itemOf = (layout: BranchLayout, key: string) => layout.byKey.get(key)!;
const laneOf = (layout: BranchLayout, key: string) => layout.tracks[itemOf(layout, key).track].lane;

describe('layoutBranches', () => {
    it('draws a run of steps on one lane, under the run’s bracket', () => {
        const layout = layoutBranches(group('run', 'done', 0, 30, node('a', 'done', 0, 10), node('b', 'done', 10, 30)));

        expect(layout.items.map((item) => [item.key, item.kind, item.track, item.depth, item.row])).toEqual([
            ['run', 'group', 0, 0, 0],
            ['a', 'step', 0, 1, null],
            ['b', 'step', 0, 1, null],
        ]);
        expect(layout.tracks).toHaveLength(1);
        expect(layout.tracks[0]).toMatchObject({ owner: 'run', parent: null, fork: null, lane: 0 });
        expect(layout.laneCount).toBe(1);
        expect(layout.bracketRows).toEqual([1]);
    });

    it('draws a run with no children as one step, with no bracket', () => {
        const layout = layoutBranches(node('run', 'running', 0));

        expect(layout.items.map((item) => [item.key, item.kind])).toEqual([['run', 'step']]);
        expect(layout.bracketRows).toEqual([0]);
    });

    it('forks a lane for each branch of a parallel stage, which stays on its parent’s lane', () => {
        const layout = layoutBranches(
            group(
                'run',
                'done',
                0,
                60,
                node('plan', 'done', 0, 10),
                fork('verify', 'done', 10, 40, node('lint', 'done', 10, 25), node('tests', 'done', 12, 40)),
                node('ship', 'done', 40, 60),
            ),
        );

        expect(itemOf(layout, 'verify')).toMatchObject({ kind: 'fork', track: 0, size: 2 });
        expect(layout.tracks.map((track) => [track.owner, track.parent, track.fork, track.position, track.siblings, track.lane])).toEqual([
            ['run', null, null, 0, 1, 0],
            ['lint', 0, 'verify', 0, 2, 1],
            ['tests', 0, 'verify', 1, 2, 2],
        ]);
        expect(itemOf(layout, 'tests')).toMatchObject({ kind: 'step', track: 2, depth: 0, parent: 'verify' });
        expect(layout.laneCount).toBe(3);
        expect(layout.bracketRows).toEqual([1, 0, 0]);
    });

    it('draws a branch with children as a bracket over its own steps, on its own lane', () => {
        const layout = layoutBranches(
            fork('run', 'done', 0, 30, group('docs', 'done', 0, 30, node('write', 'done', 0, 20), node('check', 'done', 20, 30)), node('code', 'done', 0, 25)),
        );

        expect(itemOf(layout, 'run')).toMatchObject({ kind: 'fork', track: 0 });
        expect(itemOf(layout, 'docs')).toMatchObject({ kind: 'group', depth: 0, row: 0 });
        expect([laneOf(layout, 'docs'), laneOf(layout, 'write'), laneOf(layout, 'check'), laneOf(layout, 'code')]).toEqual([1, 1, 1, 2]);
        expect(layout.bracketRows).toEqual([0, 1, 0]);
    });

    it('takes back a lane once its branch has joined, so the graph is as tall as the most branches at once', () => {
        const layout = layoutBranches(
            group(
                'run',
                'done',
                0,
                100,
                fork('one', 'done', 0, 20, node('a', 'done', 0, 20), node('b', 'done', 0, 15)),
                fork('two', 'done', 40, 100, node('c', 'done', 40, 60), node('d', 'done', 40, 70), node('e', 'done', 40, 100)),
            ),
        );

        expect(['a', 'b', 'c', 'd', 'e'].map((key) => laneOf(layout, key))).toEqual([1, 2, 1, 2, 3]);
        expect(layout.laneCount).toBe(4);
    });

    it('keeps a lane for a branch that starts within a fiftieth of the run after another joined, so the two do not seem one', () => {
        // The run is 100 s long, so a lane is free 2 s after its branch joined.
        const layout = layoutBranches(
            group(
                'run',
                'done',
                0,
                100,
                fork('one', 'done', 0, 20, node('a', 'done', 0, 20)),
                fork('two', 'done', 21, 30, node('b', 'done', 21, 30)),
                fork('three', 'done', 33, 100, node('c', 'done', 33, 100)),
            ),
        );

        expect(['a', 'b', 'c'].map((key) => laneOf(layout, key))).toEqual([1, 2, 1]);
    });

    it('takes back a lane for a fan-out’s later items, each holding its lane from its own start', () => {
        // Six items, two at a time: each pair starts once the pair before has ended.
        const items = [0, 0, 30, 30, 60, 60].map((start, i) => node(`i${i}`, 'done', start, start + 20));
        const layout = layoutBranches(fork('run', 'done', 0, 80, ...items));

        expect(items.map((item) => laneOf(layout, item.id))).toEqual([1, 2, 1, 2, 1, 2]);
        expect(layout.laneCount).toBe(3);
    });

    it('keeps a live branch’s lane to now, so a later fork does not take it', () => {
        const layout = layoutBranches(
            group(
                'run',
                'running',
                0,
                undefined,
                fork('one', 'running', 0, undefined, node('slow', 'running', 0), node('quick', 'done', 0, 5)),
                fork('two', 'running', 10, undefined, node('next', 'running', 10)),
            ),
        );

        expect(['slow', 'quick', 'next'].map((key) => laneOf(layout, key))).toEqual([1, 2, 2]);
    });

    it('lays a fork inside a branch on lanes below the branch', () => {
        const layout = layoutBranches(
            fork(
                'run',
                'done',
                0,
                50,
                fork('inner', 'done', 0, 40, node('x', 'done', 0, 30), node('y', 'done', 5, 40)),
                node('other', 'done', 0, 50),
            ),
        );

        expect(layout.tracks.map((track) => [track.owner, track.parent, track.lane])).toEqual([
            ['run', null, 0],
            ['inner', 0, 1],
            ['x', 1, 2],
            ['y', 1, 3],
            ['other', 0, 4],
        ]);
    });

    it(`gives nested groups a bracket row each, ${GROUP_ROWS} at most, and lists a deeper one undrawn`, () => {
        const layout = layoutBranches(
            group('run', 'done', 0, 40, group('g1', 'done', 0, 40, group('g2', 'done', 0, 40, group('g3', 'done', 0, 40, node('leaf', 'done', 0, 40))))),
        );

        expect(['run', 'g1', 'g2', 'g3'].map((key) => itemOf(layout, key).row)).toEqual([0, 1, 2, null]);
        expect(itemOf(layout, 'g3').depth).toBe(3);
        expect(layout.bracketRows).toEqual([GROUP_ROWS]);
    });

    it('reads only `parallel: true` as a fork', () => {
        const layout = layoutBranches({ ...group('run', 'done', 0, 10, node('a', 'done', 0, 10)), parallel: 'yes' as unknown as boolean });

        expect(itemOf(layout, 'run').kind).toBe('group');
        expect(layout.tracks).toHaveLength(1);
    });

    it('leaves a branch that has not started off the lanes, and its fork on them', () => {
        const layout = layoutBranches(fork('run', 'running', 0, undefined, node('going', 'running', 0), node('queued', 'not-started')));

        expect(laneOf(layout, 'going')).toBe(1);
        expect(laneOf(layout, 'queued')).toBeNull();
        expect(laneOf(layout, 'run')).toBe(0);
        expect(layout.laneCount).toBe(2);
    });

    it('keeps the first node of an id, a number and its text being one id, and names the rest', () => {
        const layout = layoutBranches(
            group(
                'run',
                'done',
                0,
                30,
                node('a', 'done', 0, 10),
                group('a', 'done', 10, 20, node('hidden', 'done', 10, 20)),
                { ...node('5', 'done', 20, 25) },
                { ...node('x', 'done', 25, 30), id: 5 as unknown as string, children: [node('under', 'done', 25, 30)] },
            ),
        );

        expect(layout.items.map((item) => item.key)).toEqual(['run', 'a', '5']);
        expect(layout.duplicates).toEqual(['a', '5']);
    });

    it('leaves out an entry that is not a node, and reads children that are not a list as none', () => {
        const layout = layoutBranches(
            group('run', 'done', 0, 30, null as unknown as RunNode, 'text' as unknown as RunNode, {} as RunNode, [] as unknown as RunNode, {
                ...node('a', 'done', 0, 30),
                children: 'none' as unknown as RunNode[],
            }),
        );

        expect(layout.items.map((item) => [item.key, item.kind])).toEqual([
            ['run', 'group'],
            ['a', 'step'],
        ]);
    });

    it('draws nothing of a run that is not a node', () => {
        for (const run of [null, undefined, 'run', {}, []]) {
            const layout = layoutBranches(run as unknown as RunNode);

            expect(layout.items).toEqual([]);
            expect(layout.tracks).toEqual([]);
            expect(layout.laneCount).toBe(0);
        }
    });

    it('lays out a run nested 20,000 deep without overflowing the stack', () => {
        let deep: RunNode = node('leaf', 'done', 0, 10);

        for (let level = 0; level < 20_000; level += 1) {
            deep = level % 2 === 0 ? fork(`f${level}`, 'done', 0, 10, deep) : group(`g${level}`, 'done', 0, 10, deep);
        }

        const layout = layoutBranches(deep);

        expect(layout.items).toHaveLength(20_001);
        expect(layout.tracks).toHaveLength(10_001);
    });

    it('lays out a fork of 10,000 branches in well under a second', () => {
        const branches = Array.from({ length: 10_000 }, (_, i) => node(`b${i}`, 'done', 0, 10 + (i % 7)));
        let layout!: BranchLayout;

        expect(cpuMs(() => (layout = layoutBranches(fork('run', 'done', 0, 20, ...branches))))).toBeLessThan(1_000);
        expect(layout.laneCount).toBe(10_001);
    });

    const wide = (count: number): RunNode =>
        fork('run', 'running', 0, undefined, ...Array.from({ length: count }, (_, i) => node(`b${i}`, 'running', 0)));

    it('lays out 80,000 branches running at once in under a second', () => {
        layoutBranches(wide(1_000));

        const run = wide(80_000);
        let layout!: BranchLayout;
        const took = cpuMs(() => (layout = layoutBranches(run)));

        expect(layout.laneCount).toBe(80_001);
        expect(took).toBeLessThan(1_000);
    }, 120_000);

    /*
     | Timed in CPU time, the least of five rounds that take turns, as a count
     | cannot see this cost: the lanes are a typed array inside placeTracks, and
     | the run's nodes are read once each, whichever way the lanes are searched.
     */
    it('takes about four times as long for four times the branches running at once, not sixteen', () => {
        const [fewer, more] = [wide(20_000), wide(80_000)];

        layoutBranches(fewer);
        layoutBranches(more);

        const [small, large] = leastCpuMs(5, () => layoutBranches(fewer), () => layoutBranches(more));

        // n log n gives about 4.6 times, and 5 measured; a scan of the lanes gives about 16, and 15 measured.
        expect(large / small).toBeLessThan(8);
    }, 120_000);

    it('measures the run’s time without now: its first start, its last end, and the last start of what is live', () => {
        const layout = layoutBranches(
            fork('run', 'running', 0, undefined, node('a', 'done', 5, 40), node('b', 'running', 30), node('c', 'not-started', 50)),
        );

        expect(layout.extent).toEqual({ first: T0, lastEnded: T0 + 40 * SECOND, lastLive: T0 + 30 * SECOND, hasLive: true });
    });

    it('counts the run’s statuses as the run model does', () => {
        const layout = layoutBranches(fork('run', 'failed', 0, 10, node('a', 'failed', 0, 10), node('b', 'done', 0, 5)));

        expect(layout.counts).toMatchObject({ total: 2, failed: 1, done: 1 });
    });
});

describe('joinedForks', () => {
    it('says of each fork whether it has ended, all its branches back', () => {
        const layout = layoutBranches(
            group(
                'run',
                'running',
                0,
                undefined,
                fork('one', 'done', 0, 10, node('a', 'done', 0, 10)),
                fork('two', 'running', 10, undefined, node('b', 'running', 10)),
                fork('three', 'failed', 10, 20, node('c', 'failed', 10, 20)),
            ),
        );

        expect([...joinedForks(layout)]).toEqual([
            ['one', true],
            ['two', false],
            ['three', true],
        ]);
    });
});
