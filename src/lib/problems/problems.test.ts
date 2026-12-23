import { describe, expect, it } from 'vitest';
import { countProblems, groupProblems, problemLineMarkers, problemsFromErrors, problemsSummary, severityOf } from './problems';
import type { Problem, ProblemErrorBag, ProblemLocation, ProblemTarget } from './types';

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

    describe('a bag that is not flat, or holds what is not a message', () => {
        const none = () => null;
        const nest = (depth: number, leaf: unknown) => {
            let bag: unknown = leaf;

            for (let level = 0; level < depth; level += 1) bag = { a: bag };

            return bag as ProblemErrorBag;
        };

        it('walks a named error bag into dotted paths, as Inertia nests it', () => {
            const paths: string[] = [];

            expect(
                problemsFromErrors({ createFlow: { name: 'Required.' } }, (path) => {
                    paths.push(path);

                    return null;
                }),
            ).toEqual([{ id: '["createFlow.name",0]', path: 'createFlow.name', severity: 'error', message: 'Required.' }]);
            expect(paths).toEqual(['createFlow.name']);
        });

        it('keeps the bag’s order through the nesting', () => {
            const bag = { a: 'A.', b: { c: 'C.', d: ['D1.', 'D2.'], e: { f: 'F.' } }, g: 'G.' };

            expect(problemsFromErrors(bag, none).map((problem) => [problem.path, problem.message])).toEqual([
                ['a', 'A.'],
                ['b.c', 'C.'],
                ['b.d', 'D1.'],
                ['b.d', 'D2.'],
                ['b.e.f', 'F.'],
                ['g', 'G.'],
            ]);
        });

        it('keeps only messages that are text, and never throws on another value', () => {
            const bag = { a: 5, b: true, c: null, d: ['x', null, 3, '', { y: 'z' }], e: undefined, f: new Date(0), g: new Map([['h', 'i']]) };

            expect(problemsFromErrors(bag as unknown as ProblemErrorBag, none).map((problem) => [problem.path, problem.message])).toEqual([
                ['d', 'x'],
                ['d.4.y', 'z'],
            ]);
        });

        it('walks an object or array inside an array, with its index as a segment of the path', () => {
            expect(problemsFromErrors({ stages: [{ name: 'Required.' }, { to: 'Bad.' }] }, none).map((problem) => [problem.path, problem.message])).toEqual([
                ['stages.0.name', 'Required.'],
                ['stages.1.to', 'Bad.'],
            ]);
            expect(problemsFromErrors({ a: ['x', { b: 'y' }, [['w']], 'z'] }, none).map((problem) => [problem.id, problem.message])).toEqual([
                ['["a",0]', 'x'],
                ['["a.1.b",0]', 'y'],
                ['["a.2.0",0]', 'w'],
                ['["a",1]', 'z'],
            ]);
        });

        it('says that a bag holding only what it cannot show was refused, rather than give no problem', () => {
            const refused = [{ id: '["refused"]', severity: 'error', message: 'The server refused this, with errors that cannot be shown.' }];

            for (const bag of [{ a: 5 }, { a: '' }, { a: [null, 3] }, { a: { b: true } }, { a: new Date(0) }]) {
                expect(problemsFromErrors(bag as unknown as ProblemErrorBag, none)).toEqual(refused);
            }
        });

        it('gives no problem for a bag with nothing in it', () => {
            for (const bag of [{}, { a: null }, { a: undefined }, { a: {} }, { a: [] }]) {
                expect(problemsFromErrors(bag as unknown as ProblemErrorBag, none)).toEqual([]);
            }
        });

        // Round 1 gave nothing for these. No error is dropped, so a refused save never says No problems.
        it('keeps the messages of a bag that is an array, and says a bag of other text was refused', () => {
            expect(problemsFromErrors(['The flow could not be saved.'] as unknown as ProblemErrorBag, none)).toEqual([
                { id: '["",0]', path: '', severity: 'error', message: 'The flow could not be saved.' },
            ]);
            expect(problemsFromErrors('Server error.' as unknown as ProblemErrorBag, none).map((problem) => problem.id)).toEqual(['["refused"]']);
        });

        it('walks the objects in a bag that is an array, as a GraphQL error list holds them', () => {
            expect(problemsFromErrors([{ message: 'Name is taken.' }] as unknown as ProblemErrorBag, none).map((problem) => [problem.path, problem.message])).toEqual([
                ['0.message', 'Name is taken.'],
            ]);
            expect(problemsFromErrors([{ message: 5 }] as unknown as ProblemErrorBag, none).map((problem) => problem.id)).toEqual(['["refused"]']);
        });

        it('says that any other bag that is not empty was refused, and gives nothing for null, undefined or an empty array', () => {
            for (const bag of [5, 0, true, false, '', new Date(0)]) {
                expect(problemsFromErrors(bag as unknown as ProblemErrorBag, none).map((problem) => problem.id)).toEqual(['["refused"]']);
            }

            for (const bag of [null, undefined, []]) {
                expect(problemsFromErrors(bag as unknown as ProblemErrorBag, none)).toEqual([]);
            }
        });

        it('keeps an array of messages 32 segments deep, as it keeps one message there', () => {
            expect(problemsFromErrors(nest(31, { m: ['A.'] }), none).map((problem) => problem.path?.split('.').length)).toEqual([32]);
            expect(problemsFromErrors(nest(31, { m: ['A.', { n: 'B.' }, 'C.'] }), none).map((problem) => [problem.path?.split('.').length, problem.message])).toEqual([
                [32, 'A.'],
                [32, 'C.'],
                [undefined, '1 more error is nested too deep to show.'],
            ]);
        });

        it('walks 32 levels deep, and counts the messages deeper than that in one problem', () => {
            const tooDeep = (message: string) => [{ id: '["too-deep"]', severity: 'error', message }];

            expect(problemsFromErrors(nest(31, { m: 'Deep.' }), none).map((problem) => problem.path?.split('.').length)).toEqual([32]);
            expect(problemsFromErrors(nest(32, { m: 'Too deep.' }), none)).toEqual(tooDeep('1 more error is nested too deep to show.'));
            expect(problemsFromErrors(nest(32, { m: 'Too deep.', n: ['A.', { o: 'B.' }], p: 5 }), none)).toEqual(tooDeep('3 more errors are nested too deep to show.'));
            expect(problemsFromErrors(nest(10_000, { m: 'Far too deep.' }), none)).toEqual(tooDeep('1 more error is nested too deep to show.'));
            expect(problemsFromErrors({ a: 'A.', b: nest(32, { m: 'Too deep.' }) } as unknown as ProblemErrorBag, none).map((problem) => problem.message)).toEqual([
                'A.',
                '1 more error is nested too deep to show.',
            ]);
        });

        it('walks an object shared under two keys once, under the first', () => {
            const shared = { name: 'Required.' };

            expect(problemsFromErrors({ createFlow: shared, editFlow: shared }, none).map((problem) => problem.path)).toEqual(['createFlow.name']);
        });

        it('walks an object it meets again, as in a cycle, only once', () => {
            const bag: Record<string, unknown> = { m: 'M.' };
            const child: Record<string, unknown> = { n: 'N.', back: bag };

            bag.self = bag;
            bag.child = child;

            expect(problemsFromErrors(bag as ProblemErrorBag, none).map((problem) => problem.path)).toEqual(['m', 'child.n']);
        });

        it('gives each message its own id when a flat and a nested path are the same', () => {
            expect(problemsFromErrors({ 'a.b': 'X.', a: { b: 'Y.' } }, none).map((problem) => problem.id)).toEqual(['["a.b",0]', '["a.b",1]']);
        });
    });

    it('takes the severity the resolver gives, and error otherwise', () => {
        expect(problemsFromErrors({ 'stages.1': 'deploy is never reached.' }, resolve)[0].severity).toBe('warning');
    });

    it('takes only the target, field, line and severity from the resolver, so its other keys cannot replace the bag’s', () => {
        const wider = { target: review, field: 'Name', line: 2, severity: 'warning', message: undefined, id: 'x', path: 'p', extra: true };

        expect(problemsFromErrors({ a: 'Real.' }, () => wider as unknown as ProblemLocation)).toEqual([
            { id: '["a",0]', path: 'a', severity: 'warning', message: 'Real.', target: review, field: 'Name', line: 2 },
        ]);
        expect(problemsFromErrors({ a: 'Real.' }, () => ({ message: 'Other.' }) as unknown as ProblemLocation)[0].message).toBe('Real.');
    });

    it('takes a level the resolver gives that it does not know as an error', () => {
        expect(problemsFromErrors({ a: 'A.' }, () => ({ severity: 'notice' }) as unknown as ProblemLocation)[0].severity).toBe('error');
    });

    it('skips an empty message, says a bag of only empty messages was refused, and gives nothing for no errors', () => {
        expect(problemsFromErrors({ 'stages.0': '', 'stages.1': 'deploy is never reached.' }, resolve).map((problem) => problem.path)).toEqual(['stages.1']);
        expect(problemsFromErrors({ 'stages.0': '', 'stages.1': [] }, resolve)).toEqual([
            { id: '["refused"]', severity: 'error', message: 'The server refused this, with errors that cannot be shown.' },
        ]);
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

    it('gives each target whose id is not a string a group of its own', () => {
        const groups = groupProblems([
            { severity: 'error', message: 'A', target: { kind: 'Stage', label: 'alpha' } as unknown as ProblemTarget },
            { severity: 'error', message: 'B', target: { kind: 'Stage', label: 'beta' } as unknown as ProblemTarget },
            { severity: 'error', message: 'C', target: { id: 7, kind: 'Stage', label: 'seven' } as unknown as ProblemTarget },
            { severity: 'error', message: 'D', target: { id: 7, kind: 'Stage', label: 'seven' } as unknown as ProblemTarget },
        ]);

        expect(groups.map((group) => group.problems.map((problem) => problem.message))).toEqual([['A'], ['B'], ['C'], ['D']]);
        expect(new Set(groups.map((group) => group.key)).size).toBe(4);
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

    it('says how many problems there are, by their kind when there is one kind, and of which kinds when both', () => {
        expect(problemsSummary({ total: 0, errors: 0, warnings: 0 })).toBe('No problems');
        expect(problemsSummary({ total: 1, errors: 1, warnings: 0 })).toBe('1 error');
        expect(problemsSummary({ total: 3, errors: 3, warnings: 0 })).toBe('3 errors');
        expect(problemsSummary({ total: 1, errors: 0, warnings: 1 })).toBe('1 warning');
        expect(problemsSummary({ total: 2, errors: 0, warnings: 2 })).toBe('2 warnings');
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

    it('gives markers only for whole lines from 1', () => {
        const lines = [0, -1, NaN, 1.5, null, '__proto__', '3', Infinity, 2 ** 53, 2];

        expect(problemLineMarkers(lines.map((line) => ({ severity: 'error', message: 'm', line }) as unknown as Problem))).toEqual([
            { line: 2, severity: 'error', message: 'm' },
        ]);
    });

    it('shows the characters that draw as nothing as marks, as the list does, and keeps the message short', () => {
        const [marker] = problemLineMarkers([{ severity: 'error', message: 'No stage is named x\u202E.devas eb nac', field: 'To\u200B\u200B', line: 2 }]);

        expect(marker.message).toBe('To⟨U+200B ×2⟩: No stage is named x⟨U+202E⟩.devas eb nac');
        expect(problemLineMarkers([{ severity: 'error', message: 'm'.repeat(100_000), line: 2 }])[0].message.length).toBeLessThanOrEqual(500);
    });

    it('leaves alone a joiner that shapes a word', () => {
        expect(problemLineMarkers([{ severity: 'error', message: 'نمی\u200Cشود', line: 2 }])[0].message).toBe('نمی\u200Cشود');
    });

    it('builds a message from text only, and gives no marker for a problem with neither', () => {
        const odd = JSON.parse('{"toString":0}');
        const entries = [
            { severity: 'error', message: 'A.', field: odd, line: 2 },
            { severity: 'error', message: { text: 'x' }, field: 7, line: 3 },
            { severity: 'error', message: 'B.', field: [], line: 4 },
            { severity: 'error', message: odd, field: NaN, line: 5 },
            { severity: 'error', line: 6 },
            { severity: 'error', message: 8, field: 'Count', line: 7 },
        ];

        expect(problemLineMarkers(entries as unknown as Problem[])).toEqual([
            { line: 2, severity: 'error', message: 'A.' },
            { line: 3, severity: 'error', message: '7' },
            { line: 4, severity: 'error', message: 'B.' },
            { line: 7, severity: 'error', message: 'Count: 8' },
        ]);
    });

    it('leaves out an entry that is not a problem', () => {
        // eslint-disable-next-line no-sparse-arrays
        const entries = [null, undefined, 5, 'm', , { severity: 'warning', message: 'm', line: 2 }];

        expect(problemLineMarkers(entries as unknown as Problem[])).toEqual([{ line: 2, severity: 'warning', message: 'm' }]);
    });

    it('marks a line whose problem has a level it does not know as an error', () => {
        expect(problemLineMarkers([{ severity: 'notice', message: 'm', line: 2 } as unknown as Problem])[0].severity).toBe('error');
    });
});
