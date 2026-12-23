import { describe, expect, it } from 'vitest';

import { parseTerminal } from './terminal-spec';

describe('parseTerminal', () => {
    it('reads each mark as its kind of line', () => {
        const spec = parseTerminal(
            [
                '> Run the factory on "Add a --version flag"',
                '$ loom next r-0001',
                '⎿ r-0001 waits at the gate plan-ok on plan',
                '⏺ planner › wrote a plan in PLAN.md',
                '! Stopped at gate plan-ok.',
                'you $ loom gate approve r-0001',
            ].join('\n'),
        );

        expect(spec?.windows[0].items).toEqual([
            { type: 'line', kind: 'u', text: 'Run the factory on "Add a --version flag"' },
            { type: 'line', kind: 'c', text: 'loom next r-0001' },
            { type: 'line', kind: 'o', text: 'r-0001 waits at the gate plan-ok on plan' },
            { type: 'line', kind: 'a', text: 'planner › wrote a plan in PLAN.md' },
            { type: 'line', kind: 's', text: 'Stopped at gate plan-ok.' },
            { type: 'line', kind: 'y', text: 'loom gate approve r-0001' },
        ]);
    });

    it('puts lines before any title in one window named terminal', () => {
        expect(parseTerminal('$ loom next r-0001')).toEqual({
            caption: null,
            windows: [{ title: 'terminal', items: [{ type: 'line', kind: 'c', text: 'loom next r-0001' }] }],
        });
    });

    it('starts a window at each window: line', () => {
        const spec = parseTerminal('window: agent — my-app\n$ loom next r-0001\nwindow:\n$ loom status');

        expect(spec?.windows.map((window) => window.title)).toEqual(['agent — my-app', 'terminal']);
        expect(spec?.windows[1].items).toHaveLength(1);
    });

    it("prints a line that starts with --- as output, such as a diff's or a table's rule", () => {
        expect(parseTerminal('$ git diff\n--- a/x.ts\n+++ b/x.ts\n-----  -----\n---')).toEqual({
            caption: null,
            windows: [
                {
                    title: 'terminal',
                    items: [
                        { type: 'line', kind: 'c', text: 'git diff' },
                        { type: 'output', lines: ['--- a/x.ts', '+++ b/x.ts', '-----  -----', '---'] },
                    ],
                },
            ],
        });
    });

    it('prints a line that starts with \\ as output, without the \\', () => {
        expect(parseTerminal('$ loom status\n\\window: 3\n\\$ 5\n\\# a heading\n\\caption: none')?.windows[0].items).toEqual([
            { type: 'line', kind: 'c', text: 'loom status' },
            { type: 'output', lines: ['window: 3', '$ 5', '# a heading', 'caption: none'] },
        ]);
    });

    it('reads CRLF line endings', () => {
        expect(parseTerminal('? Build to this plan?\r\n1. Approve\r\n❯ 2. Reject\r\n')?.windows[0].items).toEqual([
            { type: 'question', text: 'Build to this plan?', choices: ['Approve', 'Reject'], chosen: 1 },
        ]);
    });

    it('reads long hostile lines in time that grows with their length', () => {
        const hostile = {
            'spaces in a choice before a lone CR': `? q\n1.${' '.repeat(20_000)}x\ry`,
            'spaces inside a line': `x${' '.repeat(20_000)}y`,
        };

        for (const [name, code] of Object.entries(hostile)) {
            const start = performance.now();
            parseTerminal(code);

            expect.soft(performance.now() - start, name).toBeLessThan(1000);
        }
    });

    it('reads a question and its numbered choices, the first chosen', () => {
        expect(parseTerminal('? Build to this plan?\n1. Approve\n2. Reject, back to plan')?.windows[0].items).toEqual([
            { type: 'question', text: 'Build to this plan?', choices: ['Approve', 'Reject, back to plan'], chosen: 0 },
        ]);
    });

    it('chooses the choice marked ❯', () => {
        const item = parseTerminal('? Build to this plan?\n  1. Approve\n❯ 2. Reject, back to plan')?.windows[0].items[0];

        expect(item).toMatchObject({ choices: ['Approve', 'Reject, back to plan'], chosen: 1 });
    });

    it('prints a numbered line with no question before it as output', () => {
        expect(parseTerminal('1. Approve')?.windows[0].items).toEqual([{ type: 'output', lines: ['1. Approve'] }]);
    });

    it('joins unmarked lines that follow each other into one output', () => {
        expect(parseTerminal('$ loom end r-0002\nr-0002 ended: abandoned\nreason:\n$ loom next r-0002')?.windows[0].items).toEqual([
            { type: 'line', kind: 'c', text: 'loom end r-0002' },
            { type: 'output', lines: ['r-0002 ended: abandoned', 'reason:'] },
            { type: 'line', kind: 'c', text: 'loom next r-0002' },
        ]);
    });

    it('reads a caption, and skips comments and blank lines', () => {
        const spec = parseTerminal('caption: fig. 2 — the run stops at the gate\n# a session\n\n$ loom next r-0001');

        expect(spec?.caption).toBe('fig. 2 — the run stops at the gate');
        expect(spec?.windows[0].items).toHaveLength(1);
    });

    it('gives back null for a spec with no lines', () => {
        expect(parseTerminal('')).toBeNull();
        expect(parseTerminal('caption: fig. 2 — the run stops at the gate')).toBeNull();
    });

    it('gives back null for a spec whose windows have no lines, and keeps an empty window beside one with lines', () => {
        expect(parseTerminal('caption: fig. 2 — the run stops at the gate\nwindow: agent — my-app')).toBeNull();
        expect(parseTerminal('window: agent — my-app\nwindow: terminal')).toBeNull();
        expect(parseTerminal('window: agent — my-app\nwindow: terminal\n$ loom next r-0001')?.windows.map((window) => window.items.length)).toEqual([0, 1]);
    });
});
