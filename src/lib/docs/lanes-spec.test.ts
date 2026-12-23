import { describe, expect, it } from 'vitest';

import { parseLanes } from './lanes-spec';

describe('parseLanes', () => {
    it('reads the lanes, then each call and note in turn', () => {
        expect(
            parseLanes(
                [
                    'lanes: you=You | agent=Your coding agent | loom=Loom',
                    'you -> agent: Run the factory on "Add a --version flag"',
                    'note agent: a subagent does the stage',
                    'loom -> agent: r-0001 ended: done',
                ].join('\n'),
            ),
        ).toEqual({
            caption: null,
            lanes: ['You', 'Your coding agent', 'Loom'],
            steps: [
                { type: 'message', from: 0, to: 1, text: 'Run the factory on "Add a --version flag"' },
                { type: 'note', lane: 1, text: 'a subagent does the stage' },
                { type: 'message', from: 2, to: 1, text: 'r-0001 ended: done' },
            ],
        });
    });

    it('names a lane by its short name, its label or its first word, in any case', () => {
        const spec = parseLanes(
            'lanes: agent=Your coding agent | Loom\nyour -> loom: one\nYour coding agent -> LOOM: two\nAGENT -> agent: three',
        );

        expect(spec?.steps).toEqual([
            { type: 'message', from: 0, to: 1, text: 'one' },
            { type: 'message', from: 0, to: 1, text: 'two' },
            { type: 'message', from: 0, to: 0, text: 'three' },
        ]);
    });

    it('reads a call from a lane to itself', () => {
        expect(parseLanes('lanes: a=r-0001 | b=r-0002\na -> a: plan, build, then open-pr')?.steps[0]).toEqual({
            type: 'message',
            from: 0,
            to: 0,
            text: 'plan, build, then open-pr',
        });
    });

    it('reads a caption, and skips comments and blank lines', () => {
        const spec = parseLanes(
            'caption: fig. 1 — r-0002 waits for r-0001\n# the runs\nlanes: a=r-0001 | b=r-0002\n\nnote b: waits before build',
        );

        expect(spec?.caption).toBe('fig. 1 — r-0002 waits for r-0001');
        expect(spec?.steps).toHaveLength(1);
    });

    it('keeps a colon in the text of a call', () => {
        expect(parseLanes('lanes: agent | loom\nloom -> agent: working directory: .loom/worktrees/r-0001')?.steps[0]).toEqual(
            { type: 'message', from: 1, to: 0, text: 'working directory: .loom/worktrees/r-0001' },
        );
    });

    it('reads lanes with no steps', () => {
        expect(parseLanes('lanes: agent | loom')?.steps).toEqual([]);
    });

    it('gives back null without a lanes line first', () => {
        expect(parseLanes('agent -> loom: loom next r-0001\nlanes: agent | loom')).toBeNull();
        expect(parseLanes('')).toBeNull();
    });

    it('gives back null for fewer than two lanes', () => {
        expect(parseLanes('lanes: agent')).toBeNull();
    });

    it('gives back null for a lane it does not know', () => {
        expect(parseLanes('lanes: agent | loom\nagent -> git: commit')).toBeNull();
        expect(parseLanes('lanes: agent | loom\nnote git: commits')).toBeNull();
    });

    it('gives a short name or label to its own lane, and a first word only to a lane that leaves it free', () => {
        const hooks = parseLanes('lanes: git=git | loom=Loom | hooks=git hooks\nloom -> git: commit\ngit hooks -> loom: check');

        expect(hooks?.steps).toEqual([
            { type: 'message', from: 1, to: 0, text: 'commit' },
            { type: 'message', from: 2, to: 1, text: 'check' },
        ]);
        expect(parseLanes('lanes: loom=Loom | agent=loom agent\nloom -> agent: next')?.steps[0]).toEqual({
            type: 'message',
            from: 0,
            to: 1,
            text: 'next',
        });
    });

    it('splits a lane at its first =, so a label may hold one', () => {
        expect(parseLanes('lanes: a=x = y | b\na -> b: go')?.lanes).toEqual(['x = y', 'b']);
    });

    it('names no lane by a key of Object, such as constructor or __proto__', () => {
        expect(parseLanes('lanes: agent | loom\nconstructor -> loom: go')).toBeNull();
        expect(parseLanes('lanes: agent | loom\nnote __proto__: go')).toBeNull();
    });

    it('reads CRLF line endings', () => {
        expect(parseLanes('lanes: agent | loom\r\nagent -> loom: next\r\n')?.steps).toEqual([
            { type: 'message', from: 0, to: 1, text: 'next' },
        ]);
    });

    it('reads long hostile lines in time that grows with their length', () => {
        const hostile = {
            'spaces round an arrow, and no colon': `lanes: agent | loom\nagent${' '.repeat(200)}->${' '.repeat(200)}loom`,
            'arrows and no colon': `lanes: agent | loom\n${'a->'.repeat(8_000)}`,
            'a note and no colon': `lanes: agent | loom\nnote${' '.repeat(20_000)}x`,
            'spaces inside a line': `lanes: agent | loom\nagent${' '.repeat(20_000)}x: y`,
            'a long call': `lanes: agent | loom\nagent ->${' '.repeat(200_000)}loom: ${'x'.repeat(200_000)}`,
        };

        for (const [name, code] of Object.entries(hostile)) {
            const start = performance.now();
            parseLanes(code);

            expect.soft(performance.now() - start, name).toBeLessThan(1000);
        }
    });

    it('gives back null for a line that is not a call or a note', () => {
        expect(parseLanes('lanes: agent | loom\nagent calls loom')).toBeNull();
        expect(parseLanes('lanes: agent | loom\nagent -> loom')).toBeNull();
    });
});
