import { describe, expect, it } from 'vitest';
import { cleanFleet, countFleet, drawnRuns, fleetLive, statusChanges } from './fleet';
import type { RunNode, RunStatus } from './types';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const run = (id: string, status: RunStatus, extra: Partial<RunNode> = {}): RunNode => ({ id, name: `Run ${id}`, status, ...extra });

describe('cleanFleet', () => {
    it('keeps the runs given, in order, each with its id as its key and its index', () => {
        const given = [run('a', 'running'), run('b', 'done')];
        const { runs, duplicates } = cleanFleet(given);

        expect(runs.map(({ key }) => key)).toEqual(['a', 'b']);
        expect(runs[0].run).toBe(given[0]);
        expect(runs[0].index.root).toBe(given[0]);
        expect(duplicates).toEqual([]);
    });

    it('keeps the first run of each id and names the later ones, a number id read as its text', () => {
        const first = run('a', 'running');
        const { runs, duplicates } = cleanFleet([
            first,
            run('a', 'failed'),
            { ...run('5', 'done'), id: 5 } as unknown as RunNode,
            run('5', 'failed'),
            run('b', 'done'),
            run('b', 'done'),
        ]);

        expect(runs.map(({ key }) => key)).toEqual(['a', '5', 'b']);
        expect(runs[0].run).toBe(first);
        expect(runs[1].run.id).toBe('5');
        expect(duplicates).toEqual(['a', '5', 'b']);
    });

    it('leaves out an entry that is not an object with a string or number id, and reads a list that is not one as none', () => {
        const kept = run('a', 'running');
        const { runs } = cleanFleet([
            null,
            undefined,
            'run',
            7,
            [],
            {},
            { id: null, name: 'x', status: 'done' },
            { id: { nested: true }, name: 'x', status: 'done' },
            { id: Symbol('x'), name: 'x', status: 'done' },
            kept,
        ] as unknown as RunNode[]);

        expect(runs.map(({ run: shown }) => shown)).toEqual([kept]);
        expect(cleanFleet(null).runs).toEqual([]);
        expect(cleanFleet('runs').runs).toEqual([]);
        expect(cleanFleet({ length: 2, 0: kept }).runs).toEqual([]);
    });

    it('indexes a run passed again unchanged once, giving the same entry, and a changed run afresh', () => {
        const same = run('a', 'running', { children: [run('s', 'running')] });
        const first = cleanFleet([same]).runs[0];
        const again = cleanFleet([run('b', 'done'), same]).runs[1];
        const changed = cleanFleet([{ ...same }]).runs[0];

        expect(again).toBe(first);
        expect(again.index).toBe(first.index);
        expect(changed).not.toBe(first);
        expect(changed.index).not.toBe(first.index);
    });

    it('indexes a run with a number id once while the host passes the same object', () => {
        const numbered = { ...run('x', 'running'), id: 9 } as unknown as RunNode;

        expect(cleanFleet([numbered]).runs[0].index).toBe(cleanFleet([numbered]).runs[0].index);
    });
});

describe('countFleet', () => {
    it('counts the runs, and the runs running, needing a person and failed, by each run’s own status', () => {
        const counts = countFleet(
            cleanFleet([
                run('a', 'running', { children: [run('a1', 'failed'), run('a2', 'needs-person')] }),
                run('b', 'needs-person'),
                run('c', 'needs-person'),
                run('d', 'failed'),
                run('e', 'done'),
                run('f', 'paused' as RunStatus),
            ]).runs,
        );

        expect(counts.runs).toBe(6);
        expect(counts.running).toBe(1);
        expect(counts['needs-person']).toBe(2);
        expect(counts.failed).toBe(1);
        expect(counts.done).toBe(1);
    });

    it('sums the runs’ costs and tokens, each run’s whole tree, and gives none when no run has them', () => {
        const withUsage = countFleet(
            cleanFleet([
                run('a', 'running', { cost: 0.5, children: [run('a1', 'done', { cost: 0.25, tokens: 1_000 })] }),
                run('b', 'done', { tokens: 500, cost: Number.NaN }),
                run('c', 'done'),
            ]).runs,
        );
        const without = countFleet(cleanFleet([run('a', 'done'), run('b', 'running')]).runs);

        expect(withUsage.cost).toBeCloseTo(0.75);
        expect(withUsage.tokens).toBe(1_500);
        expect(without.cost).toBeNull();
        expect(without.tokens).toBeNull();
    });

    it('counts a status that is no text, or a key of Object’s own, as no known status', () => {
        const counts = countFleet(
            cleanFleet([run('a', { status: 1 } as unknown as RunStatus), run('b', 'constructor' as RunStatus), run('c', '__proto__' as RunStatus)]).runs,
        );

        expect(counts.runs).toBe(3);
        expect(counts.running + counts['needs-person'] + counts.failed + counts.done).toBe(0);
    });
});

describe('fleetLive', () => {
    it('is true while a run has started and something in it runs to now', () => {
        expect(fleetLive(cleanFleet([run('a', 'done', { start: at(0), end: at(10) }), run('b', 'running', { start: at(5) })]).runs)).toBe(true);
        expect(
            fleetLive(cleanFleet([run('a', 'running', { children: [run('a1', 'running', { start: at(5) })] })]).runs),
        ).toBe(true);
    });

    it('is false when every run has ended, or a live one has not started', () => {
        expect(fleetLive(cleanFleet([run('a', 'done', { start: at(0), end: at(10) })]).runs)).toBe(false);
        expect(fleetLive(cleanFleet([run('a', 'running')]).runs)).toBe(false);
        expect(fleetLive([])).toBe(false);
    });
});

describe('drawnRuns', () => {
    const runs = cleanFleet(Array.from({ length: 10 }, (_, index) => run(`r${index}`, 'done'))).runs;

    it('draws the first runs up to the budget', () => {
        expect(drawnRuns(runs, 3, null).map(({ key }) => key)).toEqual(['r0', 'r1', 'r2']);
        expect(drawnRuns(runs, 30, null)).toHaveLength(10);
    });

    it('draws the open run too, after them, when the budget leaves it out', () => {
        expect(drawnRuns(runs, 3, 'r7').map(({ key }) => key)).toEqual(['r0', 'r1', 'r2', 'r7']);
        expect(drawnRuns(runs, 3, 'r1').map(({ key }) => key)).toEqual(['r0', 'r1', 'r2']);
        expect(drawnRuns(runs, 3, 'gone').map(({ key }) => key)).toEqual(['r0', 'r1', 'r2']);
    });
});

describe('statusChanges', () => {
    const fleet = (...runs: RunNode[]) => cleanFleet(runs).runs;

    it('seeds from the first data, and from the first data after none, saying nothing', () => {
        const first = statusChanges(null, fleet(run('a', 'running'), run('b', 'done')));

        expect(first.changed).toEqual([]);
        expect([...first.statuses]).toEqual([
            ['a', 'running'],
            ['b', 'done'],
        ]);

        expect(statusChanges(new Map(), fleet(run('a', 'running'))).changed).toEqual([]);
    });

    it('names the runs whose status changed, and the runs new since, in order', () => {
        const before = statusChanges(null, fleet(run('a', 'running'), run('b', 'running'))).statuses;
        const after = statusChanges(before, fleet(run('c', 'running'), run('a', 'needs-person'), run('b', 'running')));

        expect(after.changed).toEqual(['c', 'a']);
    });

    it('reads a status that is no text as none, so a new object each time is no change', () => {
        const odd = () => run('a', { odd: true } as unknown as RunStatus);
        const before = statusChanges(null, fleet(odd(), run('b', 'done'))).statuses;

        expect(statusChanges(before, fleet(odd(), run('b', 'done'))).changed).toEqual([]);
    });
});
