import { describe, expect, it } from 'vitest';
import {
    arrivalText,
    cleanInbox,
    INBOX_COLUMNS,
    inboxArrivals,
    inboxColumn,
    inboxLive,
    inboxSteps,
    shareBudget,
    STEPS_SHOWN,
} from './inbox';
import type { RunNode, RunStatus, RunStep } from './types';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const run = (id: string, status: RunStatus, extra: Partial<RunNode> = {}): RunNode => ({ id, name: id, status, ...extra });

describe('the inbox’s columns', () => {
    it('are Running, Needs you and Ended, in that order', () => {
        expect(INBOX_COLUMNS.map(({ id, title }) => [id, title])).toEqual([
            ['running', 'Running'],
            ['needs-person', 'Needs you'],
            ['ended', 'Ended'],
        ]);
    });

    it('puts a run waiting on a person in Needs you, an ended one in Ended, and the rest in Running', () => {
        expect(
            (['not-started', 'running', 'needs-person', 'waiting', 'done', 'failed', 'stopped'] as const).map(inboxColumn),
        ).toEqual(['running', 'running', 'needs-person', 'running', 'ended', 'ended', 'ended']);
    });

    it('puts a status it does not know, or one that is not text, in Running', () => {
        expect(['paused', '__proto__', 'constructor', 7, null, undefined, {}].map(inboxColumn)).toEqual(
            Array.from({ length: 7 }, () => 'running'),
        );
    });
});

describe('cleanInbox', () => {
    it('keeps each run, in the order given, in its column, and the host’s own object', () => {
        const runs = [run('a', 'running'), run('b', 'needs-person'), run('c', 'done'), run('d', 'waiting')];
        const inbox = cleanInbox(runs);

        expect(inbox.entries.map(({ key, column }) => [key, column])).toEqual([
            ['a', 'running'],
            ['b', 'needs-person'],
            ['c', 'ended'],
            ['d', 'running'],
        ]);
        expect(inbox.entries[1].run).toBe(runs[1]);
        expect(inbox.columns.running.map(({ key }) => key)).toEqual(['a', 'd']);
        expect(inbox.columns['needs-person'].map(({ key }) => key)).toEqual(['b']);
        expect(inbox.columns.ended.map(({ key }) => key)).toEqual(['c']);
        expect(inbox.duplicates).toEqual([]);
    });

    it('keeps the first run of each id, and names the later ones', () => {
        const inbox = cleanInbox([run('a', 'running'), run('b', 'done'), run('a', 'failed'), run('a', 'done'), run('b', 'done')]);

        expect(inbox.entries.map(({ key, run: kept }) => [key, kept.status])).toEqual([
            ['a', 'running'],
            ['b', 'done'],
        ]);
        expect(inbox.duplicates).toEqual(['a', 'a', 'b']);
    });

    it('reads a numeric id as its text, so 5 and "5" are one id', () => {
        const inbox = cleanInbox([{ ...run('x', 'done'), id: 5 as unknown as string }, run('5', 'running')]);

        expect(inbox.entries.map(({ key }) => key)).toEqual(['5']);
        expect(inbox.duplicates).toEqual(['5']);
    });

    it('leaves out an entry that is not an object, a list, or one with no string or finite number id', () => {
        const inbox = cleanInbox([
            null,
            'run',
            7,
            [run('in-a-list', 'done')],
            { name: 'No id', status: 'done' },
            { id: null, name: 'Null id', status: 'done' },
            { id: Number.NaN, name: 'NaN id', status: 'done' },
            { id: {}, name: 'Object id', status: 'done' },
            run('kept', 'done'),
        ] as unknown as RunNode[]);

        expect(inbox.entries.map(({ key }) => key)).toEqual(['kept']);
    });

    it('reads runs that are not a list as none', () => {
        for (const runs of [null, undefined, {}, 'runs', 3]) {
            expect(cleanInbox(runs as unknown as RunNode[]).entries).toEqual([]);
        }
    });
});

describe('inboxSteps', () => {
    it('gives a run’s steps oldest first, as given', () => {
        const steps: RunStep[] = [{ label: 'Started' }, { label: 'Drafted', at: at(30), status: 'done' }];

        expect(inboxSteps(run('a', 'running', { steps }))).toEqual({ steps, earlier: 0 });
    });

    it('gives the last of many, and counts the earlier ones', () => {
        const steps = Array.from({ length: STEPS_SHOWN + 7 }, (_, i): RunStep => ({ label: `Step ${i}` }));
        const shown = inboxSteps(run('a', 'running', { steps }));

        expect(STEPS_SHOWN).toBe(20);
        expect(shown.steps).toHaveLength(STEPS_SHOWN);
        expect(shown.steps[0].label).toBe('Step 7');
        expect(shown.earlier).toBe(7);
    });

    it('leaves out a step that is not an object, or has no label as text, and reads steps that are not a list as none', () => {
        const steps = [null, 'Started', [], { label: '' }, { label: null }, { label: {} }, { label: 3 }, { label: 'Drafted' }];

        expect(inboxSteps(run('a', 'running', { steps: steps as unknown as RunStep[] })).steps.map(({ label }) => label)).toEqual([
            3,
            'Drafted',
        ]);
        expect(inboxSteps(run('a', 'running', { steps: 'many' as unknown as RunStep[] }))).toEqual({ steps: [], earlier: 0 });
        expect(inboxSteps(run('a', 'running'))).toEqual({ steps: [], earlier: 0 });
    });
});

describe('inboxLive', () => {
    it('is true while a run has started and runs to now', () => {
        const live = cleanInbox([run('a', 'done', { start: at(0), end: at(9) }), run('b', 'needs-person', { start: at(5) })]);

        expect(inboxLive(live.entries)).toBe(true);
    });

    it('is false when every run has ended, not started, or gives no start', () => {
        const still = cleanInbox([
            run('a', 'done', { start: at(0), end: at(9) }),
            run('b', 'not-started', { start: at(5) }),
            run('c', 'running'),
            run('d', 'running', { start: at(0), end: at(4) }),
        ]);

        expect(inboxLive(still.entries)).toBe(false);
    });
});

describe('shareBudget', () => {
    it('draws every card when they fit', () => {
        expect(shareBudget([3, 0, 9], 20)).toEqual([3, 0, 9]);
    });

    it('shares what is over the budget evenly, a column with fewer giving the rest to the others', () => {
        expect(shareBudget([3_000, 5, 10], 2_000)).toEqual([1_985, 5, 10]);
        expect(shareBudget([3_000, 3_000, 3_000], 2_000)).toEqual([667, 667, 666]);
        expect(shareBudget([10, 1, 30], 20)).toEqual([10, 1, 9]);
        expect(shareBudget([0, 0, 0], 20)).toEqual([0, 0, 0]);
        expect(shareBudget([5, 5], 0)).toEqual([0, 0]);
    });

    it('never gives a column more than it holds, nor more than the budget in all', () => {
        for (const counts of [
            [1, 1, 1],
            [7, 0, 2],
            [100, 50, 3],
            [19, 21, 0],
        ]) {
            for (const budget of [0, 1, 2, 5, 20, 1_000]) {
                const shares = shareBudget(counts, budget);

                expect(shares.every((share, i) => share >= 0 && share <= counts[i])).toBe(true);
                expect(shares.reduce((sum, share) => sum + share, 0)).toBe(Math.min(budget, counts.reduce((sum, count) => sum + count, 0)));
            }
        }
    });
});

describe('inboxArrivals', () => {
    const statuses = (...pairs: [string, RunStatus][]) => new Map<string, unknown>(pairs);

    it('names the runs that came to need a person or ended since, in the order given', () => {
        const inbox = cleanInbox([
            run('a', 'needs-person'),
            run('b', 'running'),
            run('c', 'failed'),
            run('d', 'done'),
            run('e', 'stopped'),
            run('f', 'needs-person'),
        ]);
        const before = statuses(['a', 'running'], ['b', 'not-started'], ['c', 'running'], ['d', 'done'], ['e', 'needs-person'], ['f', 'needs-person']);

        expect(inboxArrivals(before, inbox.entries).map(({ key }) => key)).toEqual(['a', 'c', 'e']);
    });

    it('names a run new to the inbox that needs a person or has ended, but not one that is running', () => {
        const inbox = cleanInbox([run('new-gate', 'needs-person'), run('new-run', 'running'), run('new-end', 'done')]);

        expect(inboxArrivals(new Map(), inbox.entries).map(({ key }) => key)).toEqual(['new-gate', 'new-end']);
    });

    it('names a run that ended another way, as one retried that failed again does', () => {
        const inbox = cleanInbox([run('a', 'failed'), run('b', 'done')]);

        expect(inboxArrivals(statuses(['a', 'done'], ['b', 'done']), inbox.entries).map(({ key }) => key)).toEqual(['a']);
    });
});

describe('arrivalText', () => {
    it('says what came of each run, in words', () => {
        expect(['needs-person', 'done', 'failed', 'stopped'].map((status) => arrivalText(run('Nightly build', status as RunStatus)))).toEqual([
            'Nightly build needs you.',
            'Nightly build is done.',
            'Nightly build failed.',
            'Nightly build stopped.',
        ]);
    });

    it('names a run with no name by its id, without bidirectional controls, cut to 200 characters', () => {
        expect(arrivalText({ id: 'run-7', name: '', status: 'done' })).toBe('run-7 is done.');
        expect(arrivalText(run('\u202Egnihton\u202C', 'failed'))).toBe('gnihton failed.');
        expect(Array.from(arrivalText(run('x'.repeat(400), 'done')))).toHaveLength(200);
        expect(arrivalText(run('x'.repeat(400), 'done')).endsWith('…')).toBe(true);
    });
});
