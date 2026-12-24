import { describe, expect, it } from 'vitest';

import { flowProblem, parseFlow, readFlow } from './flow-spec';
import type { FlowSpec } from './flow-spec';
import { cpuMs } from '../../test-timing';

describe('parseFlow', () => {
    it('reads routes, and makes start and end terminals', () => {
        expect(parseFlow('start -> plan\nplan -> end')).toEqual({
            caption: null,
            nodes: [
                { id: 'start', kind: 'end', terminal: true },
                { id: 'plan', kind: 'agent', terminal: false },
                { id: 'end', kind: 'end', terminal: true },
            ],
            edges: [
                { from: 'start', to: 'plan', loop: false },
                { from: 'plan', to: 'end', loop: false },
            ],
            groups: [],
        });
    });

    it('reads a caption, and skips comments and blank lines', () => {
        const spec = parseFlow('caption: fig. 1 — the flow on this page\n# the stages\n\nstart -> plan\n');

        expect(spec?.caption).toBe('fig. 1 — the flow on this page');
        expect(spec?.edges).toHaveLength(1);
    });

    it('reads a route label, and loop as a dashed loop', () => {
        const spec = parseFlow('plan-ok -> build [approve]\nplan-ok -> plan [reject, loop]\nreview -> build [loop]');

        expect(spec?.edges).toEqual([
            { from: 'plan-ok', to: 'build', loop: false, label: 'approve' },
            { from: 'plan-ok', to: 'plan', loop: true, label: 'reject' },
            { from: 'review', to: 'build', loop: true },
        ]);
    });

    it('keeps the commas of a label that has several parts', () => {
        expect(parseFlow('reviews -> implement [failed or changed, loop]')?.edges[0].label).toBe('failed or changed');
        expect(parseFlow('a -> b [x, y]')?.edges[0].label).toBe('x, y');
    });

    it("reads a node's kind and note", () => {
        const spec = parseFlow('start -> tests\ntests [command] "npm test"\nplan-ok [gate]\nplan "writes PLAN.md"');

        expect(spec?.nodes).toEqual([
            { id: 'start', kind: 'end', terminal: true },
            { id: 'tests', kind: 'command', terminal: false, note: 'npm test' },
            { id: 'plan-ok', kind: 'gate', terminal: false },
            { id: 'plan', kind: 'agent', terminal: false, note: 'writes PLAN.md' },
        ]);
    });

    it('keeps start and end terminals whatever kind a line gives them', () => {
        expect(parseFlow('end [gate]')?.nodes).toEqual([{ id: 'end', kind: 'end', terminal: true }]);
    });

    it('keeps the nodes in the order the spec first names them', () => {
        const spec = parseFlow('start -> triage\ntriage -> build [small fix]\ntriage -> end [blocked]\nbuild -> review');

        expect(spec?.nodes.map((n) => n.id)).toEqual(['start', 'triage', 'build', 'end', 'review']);
    });

    it('reads a group of stages', () => {
        const spec = parseFlow('start -> code\ngroup build { code, tests }');

        expect(spec?.groups).toEqual([{ name: 'build', members: ['code', 'tests'] }]);
        expect(spec?.nodes.map((n) => n.id)).toEqual(['start', 'code', 'tests']);
    });

    it('reads a parallel stage as a box round its branches', () => {
        const spec = parseFlow(
            'start -> implement\nimplement -> reviews\nparallel reviews { code-review, security-review }\nreviews -> end',
        );

        expect(spec?.groups).toEqual([
            { name: 'reviews', members: ['code-review', 'security-review'], parallel: true },
        ]);
        expect(spec?.nodes.filter((n) => n.parent === 'reviews').map((n) => n.id)).toEqual([
            'code-review',
            'security-review',
        ]);
        expect(spec?.nodes.find((n) => n.id === 'reviews')?.parent).toBeUndefined();
    });

    it('reads names with dots, dashes and underscores', () => {
        expect(parseFlow('v1.2_check -> end')?.edges[0].from).toBe('v1.2_check');
    });

    it('gives back null for a line that fits no statement', () => {
        expect(parseFlow('start -> plan\nplan then build')).toBeNull();
        expect(parseFlow('start --> plan')).toBeNull();
        expect(parseFlow('plan [reviewer]')).toBeNull();
        expect(parseFlow('group build code, tests')).toBeNull();
    });

    it('does not read group or parallel as a node', () => {
        expect(parseFlow('group')).toBeNull();
        expect(parseFlow('parallel [gate]')).toBeNull();
    });

    it('gives back null for a spec with no nodes', () => {
        expect(parseFlow('')).toBeNull();
        expect(parseFlow('caption: an empty flow\n# nothing yet')).toBeNull();
    });
});

describe('parseFlow on a flow it cannot draw', () => {
    it.each([
        ['a parallel stage inside itself', 'start -> p\nparallel p { p }\np -> end'],
        ['a parallel stage inside another, the outer first', 'start -> outer\nparallel outer { inner }\nparallel inner { x, y }'],
        ['a parallel stage inside another, the inner first', 'start -> outer\nparallel inner { x, y }\nparallel outer { inner }'],
        ['an empty parallel stage', 'start -> p\nparallel p { }\np -> end'],
        ['an empty group', 'start -> plan\ngroup g { }'],
        ['a member that is no name', 'start -> plan\ngroup g { "x", a b }'],
        ['a branch of two parallel stages', 'parallel p { a }\nparallel q { a }'],
        ['a parallel stage written twice', 'parallel p { a }\nparallel p { b }'],
        ['a route from a parallel stage to its own branch', 'start -> p\nparallel p { a, b }\np -> a'],
        ['start as a branch', 'parallel p { start, a }'],
    ])('gives back null for %s', (_, source) => {
        expect(parseFlow(source)).toBeNull();
        expect(readFlow(source).problem).not.toBeNull();
    });

    it('says which line fits no statement', () => {
        expect(readFlow('start -> build\nbuild => review')).toEqual({
            spec: null,
            problem: 'This line fits no statement: build => review',
        });
    });

    it('reads lines that end in \\r\\n or \\r as lines that end in \\n', () => {
        const flow = parseFlow('start -> plan\nplan -> end');

        expect(parseFlow('start -> plan\r\nplan -> end')).toEqual(flow);
        expect(parseFlow('start -> plan\rplan -> end')).toEqual(flow);
    });

    it('reads long hostile lines in linear time', () => {
        const lines = [
            `a${' '.repeat(50_000)}-`,
            `a -> b [${'['.repeat(50_000)}`,
            `a${' '.repeat(25_000)}"${'"'.repeat(25_000)}`,
            `group g {${' a,'.repeat(20_000)}`,
            `${'a'.repeat(50_000)}\u2028x`,
        ];
        const took = cpuMs(() => {
            for (const line of lines) {
                expect(parseFlow(`start -> a\n${line}`)).toBeNull();
            }
        });

        expect(took).toBeLessThan(1000);
    });
});

describe('flowProblem', () => {
    const flow = (change: Partial<FlowSpec>): FlowSpec => ({ ...parseFlow('start -> plan\nplan -> end')!, ...change });

    it('finds nothing wrong with a flow it can draw', () => {
        expect(flowProblem(flow({}))).toBeNull();
    });

    it("checks a host's flow as it checks a spec", () => {
        expect(flowProblem(flow({ edges: [{ from: 'plan', to: 'nowhere', loop: false }] }))).toBe(
            'The route plan -> nowhere joins nowhere, which is not a stage',
        );
        expect(flowProblem(flow({ nodes: [] }))).toBe('The flow has no stages');
        expect(flowProblem(flow({ groups: [{ name: 'g', members: ['ghost'] }] }))).toBe('ghost in g is not a stage');
        expect(flowProblem(flow({ nodes: [...flow({}).nodes, { id: 'a b', kind: 'agent', terminal: false }] }))).toBe(
            'a b is not a name',
        );
    });
});
