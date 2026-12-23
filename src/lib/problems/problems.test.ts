import { describe, expect, it } from 'vitest';
import { countProblems, groupProblems, problemLineMarkers, problemsFromErrors, problemsSummary, severityOf } from './problems';
import type { Problem, ProblemLocation, ProblemTarget } from './types';

const review: ProblemTarget = { id: 'stages.0', kind: 'Stage', label: 'review' };
const deploy: ProblemTarget = { id: 'stages.1', kind: 'Stage', label: 'deploy' };
const route: ProblemTarget = { id: 'stages.0.routes.0', kind: 'Route', label: 'review → ship' };

/** Resolves a stage's and a route's paths, as a host's resolver would; anything else is unknown. */
function resolve(path: string): ProblemLocation | null {
    if (path === 'stages.0.routes.0.to') return { target: route, field: 'To' };
    if (path === 'stages.0') return { target: review };
    if (path === 'stages.0.prompt') return { target: review, field: 'Prompt', line: 14 };
    if (path === 'stages.1') return { target: deploy, severity: 'warning' };

    return null;
}

describe('problemsFromErrors', () => {
    it('turns each error into a problem at the place its path resolves to, in the order the errors came', () => {
        expect(
            problemsFromErrors(
                {
                    'stages.0.routes.0.to': 'No stage is named ship.',
                    'stages.0': 'No route reaches review from start.',
                    'stages.0.prompt': 'The prompt uses {{plan.summary}}, which no earlier stage records.',
                },
                resolve,
            ),
        ).toEqual([
            { id: '["stages.0.routes.0.to",0]', path: 'stages.0.routes.0.to', severity: 'error', message: 'No stage is named ship.', target: route, field: 'To' },
            { id: '["stages.0",0]', path: 'stages.0', severity: 'error', message: 'No route reaches review from start.', target: review },
            {
                id: '["stages.0.prompt",0]',
                path: 'stages.0.prompt',
                severity: 'error',
                message: 'The prompt uses {{plan.summary}}, which no earlier stage records.',
                target: review,
                field: 'Prompt',
                line: 14,
            },
        ]);
    });

    it('keeps an error whose path the resolver does not know, about the whole, rather than dropping it', () => {
        expect(problemsFromErrors({ 'meta.version': 'The format version must be 1.' }, resolve)).toEqual([
            { id: '["meta.version",0]', path: 'meta.version', severity: 'error', message: 'The format version must be 1.' },
        ]);
        expect(problemsFromErrors({ name: 'The name is required.' }, () => undefined)).toEqual([
            { id: '["name",0]', path: 'name', severity: 'error', message: 'The name is required.' },
        ]);
    });

    it('makes one problem of each message when a path holds several', () => {
        expect(problemsFromErrors({ 'stages.0': ['First.', 'Second.'] }, resolve)).toEqual([
            { id: '["stages.0",0]', path: 'stages.0', severity: 'error', message: 'First.', target: review },
            { id: '["stages.0",1]', path: 'stages.0', severity: 'error', message: 'Second.', target: review },
        ]);
    });

    it('gives each message an id no other message of the bag can have', () => {
        const ids = problemsFromErrors({ x: ['a', 'b'], 'x#0': 'c', 'x#1': ['d'], '["x",0]': 'e' }, () => null).map((problem) => problem.id);

        expect(ids).toEqual(['["x",0]', '["x",1]', '["x#0",0]', '["x#1",0]', '["[\\"x\\",0]",0]']);
        expect(new Set(ids).size).toBe(5);
    });

    it('takes the severity the resolver gives, and error otherwise', () => {
        expect(problemsFromErrors({ 'stages.1': 'deploy is never reached.' }, resolve)[0].severity).toBe('warning');
    });

    it('takes a level the resolver gives that it does not know as an error', () => {
        expect(problemsFromErrors({ a: 'A.' }, () => ({ severity: 'notice' }) as unknown as ProblemLocation)[0].severity).toBe('error');
    });

    it('skips an empty message, and gives nothing for no errors', () => {
        expect(problemsFromErrors({ 'stages.0': '', 'stages.1': [] }, resolve)).toEqual([]);
        expect(problemsFromErrors({}, resolve)).toEqual([]);
    });
});

describe('groupProblems', () => {
    const problems: Problem[] = [
        { severity: 'error', message: 'A', target: route },
        { severity: 'warning', message: 'B' },
        { severity: 'error', message: 'C', target: review },
        { severity: 'error', message: 'D', target: route },
        { severity: 'error', message: 'E' },
    ];

    it('groups by the element each is about, in the order each element first appears, keeping the order within', () => {
        const groups = groupProblems(problems);

        expect(groups.map((group) => group.target?.id ?? null)).toEqual(['stages.0.routes.0', null, 'stages.0']);
        expect(groups.map((group) => group.problems.map((problem) => problem.message))).toEqual([['A', 'D'], ['B', 'E'], ['C']]);
    });

    it('gives each group a key that stays the same when its problems change', () => {
        expect(groupProblems(problems).map((group) => group.key)).toEqual(['target:["Route","stages.0.routes.0"]', 'whole', 'target:["Stage","stages.0"]']);
        expect(groupProblems([{ severity: 'error', message: 'X', target: route }])[0].key).toBe('target:["Route","stages.0.routes.0"]');
    });

    it('groups by the kind and the id, so a node and an edge with one id stay apart', () => {
        const node: ProblemTarget = { id: '7', kind: 'Node', label: 'Start' };
        const edge: ProblemTarget = { id: '7', kind: 'Edge', label: 'Start → End' };
        const groups = groupProblems([
            { severity: 'error', message: 'A', target: node },
            { severity: 'error', message: 'B', target: edge },
            { severity: 'error', message: 'C', target: { id: '7', label: 'Seven' } },
            { severity: 'error', message: 'D', target: node },
        ]);

        expect(groups.map((group) => group.target?.kind ?? null)).toEqual(['Node', 'Edge', null]);
        expect(groups.map((group) => group.problems.map((problem) => problem.message))).toEqual([['A', 'D'], ['B'], ['C']]);
    });

    it('keeps two groups apart when a colon in a kind would join their kind and id the same', () => {
        expect(
            groupProblems([
                { severity: 'error', message: 'A', target: { id: 'b:c', kind: 'a', label: 'one' } },
                { severity: 'error', message: 'B', target: { id: 'c', kind: 'a:b', label: 'two' } },
            ]),
        ).toHaveLength(2);
    });

    it('gives no groups for no problems', () => {
        expect(groupProblems([])).toEqual([]);
    });
});

describe('severityOf', () => {
    it('reads warning as a warning, and any other level, or none, as an error, as an error stops a save', () => {
        expect(severityOf({ severity: 'warning' })).toBe('warning');
        expect(severityOf({ severity: 'error' })).toBe('error');

        for (const severity of ['info', 'Warning', undefined, null, '__proto__', 'constructor', 'toString']) {
            expect(severityOf({ severity } as unknown as Problem)).toBe('error');
        }
    });
});

describe('countProblems and problemsSummary', () => {
    it('counts the problems and each severity', () => {
        expect(
            countProblems([
                { severity: 'error', message: 'A' },
                { severity: 'warning', message: 'B' },
                { severity: 'error', message: 'C' },
            ]),
        ).toEqual({ total: 3, errors: 2, warnings: 1 });
    });

    it('counts a level it does not know, or none, as an error, not a warning', () => {
        const problems = [
            { severity: 'error', message: 'A' },
            { severity: 'info', message: 'B' },
            { severity: 'warning', message: 'C' },
            { message: 'D' },
            { severity: 'constructor', message: 'E' },
        ] as unknown as Problem[];

        expect(countProblems(problems)).toEqual({ total: 5, errors: 4, warnings: 1 });
        expect(problemsSummary(countProblems(problems))).toBe('5 problems: 4 errors, 1 warning');
    });

    it('says how many problems there are, and of which kinds when both', () => {
        expect(problemsSummary({ total: 0, errors: 0, warnings: 0 })).toBe('No problems');
        expect(problemsSummary({ total: 1, errors: 1, warnings: 0 })).toBe('1 problem');
        expect(problemsSummary({ total: 3, errors: 3, warnings: 0 })).toBe('3 problems');
        expect(problemsSummary({ total: 2, errors: 0, warnings: 2 })).toBe('2 problems');
        expect(problemsSummary({ total: 3, errors: 2, warnings: 1 })).toBe('3 problems: 2 errors, 1 warning');
        expect(problemsSummary({ total: 3, errors: 1, warnings: 2 })).toBe('3 problems: 1 error, 2 warnings');
    });
});

describe('problemLineMarkers', () => {
    it('gives a line marker for each problem with a line, its field before its message', () => {
        expect(
            problemLineMarkers([
                { severity: 'error', message: 'Uses {{plan.summary}}.', target: review, field: 'Prompt', line: 14 },
                { severity: 'warning', message: 'No line.' },
                { severity: 'warning', message: 'Never reached.', line: 3 },
            ]),
        ).toEqual([
            { line: 14, severity: 'error', message: 'Prompt: Uses {{plan.summary}}.' },
            { line: 3, severity: 'warning', message: 'Never reached.' },
        ]);
    });

    it('marks a line whose problem has a level it does not know as an error', () => {
        expect(problemLineMarkers([{ severity: 'notice', message: 'm', line: 2 } as unknown as Problem])[0].severity).toBe('error');
    });
});
