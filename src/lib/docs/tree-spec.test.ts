import { describe, expect, it } from 'vitest';

import { parseTree } from './tree-spec';

describe('parseTree', () => {
    it('reads a row a line, two spaces a level', () => {
        expect(parseTree('loom/\n  flows/\n    default.yaml\n  config.yaml')).toEqual({
            caption: null,
            rows: [
                { depth: 0, name: 'loom/' },
                { depth: 1, name: 'flows/' },
                { depth: 2, name: 'default.yaml' },
                { depth: 1, name: 'config.yaml' },
            ],
        });
    });

    it('reads a note after #', () => {
        expect(parseTree('.loom/\n  store/  # the run store: one SQLite file')?.rows[1]).toEqual({
            depth: 1,
            name: 'store/',
            note: 'the run store: one SQLite file',
        });
    });

    it('keeps a # in a note, and spaces inside a name', () => {
        expect(parseTree('.gitignore  # holds *, so git ignores the runs')?.rows[0].note).toBe(
            'holds *, so git ignores the runs',
        );
        expect(parseTree('my notes.md  # a file # with a hash')?.rows[0]).toEqual({
            depth: 0,
            name: 'my notes.md',
            note: 'a file # with a hash',
        });
    });

    it('reads a caption, and skips blank lines', () => {
        const spec = parseTree('caption: fig. 2 — the .loom folder\n.loom/\n\n  runs/\n');

        expect(spec?.caption).toBe('fig. 2 — the .loom folder');
        expect(spec?.rows.map((row) => row.name)).toEqual(['.loom/', 'runs/']);
    });

    it('gives back null for an odd indent', () => {
        expect(parseTree('loom/\n   flows/')).toBeNull();
    });

    it('gives back null for a row more than one level below the row before', () => {
        expect(parseTree('loom/\n    flows/')).toBeNull();
        expect(parseTree('  loom/')).toBeNull();
    });

    it('gives back null for a tab indent', () => {
        expect(parseTree('loom/\n\tflows/')).toBeNull();
    });

    it('reads CRLF line endings and spaces at the end of a line', () => {
        const rows = [
            { depth: 0, name: 'loom/' },
            { depth: 1, name: 'flows/', note: 'one file a flow' },
        ];

        expect(parseTree('loom/ \n  flows/')?.rows).toEqual([rows[0], { depth: 1, name: 'flows/' }]);
        expect(parseTree('loom/\r\n  flows/  # one file a flow  \r\n')?.rows).toEqual(rows);
    });

    it('skips # comment lines', () => {
        expect(parseTree('# the project\nloom/\n  # its flows\n  flows/')?.rows).toEqual([
            { depth: 0, name: 'loom/' },
            { depth: 1, name: 'flows/' },
        ]);
    });

    it('reads a bare caption: as no caption, and keeps the next line a row', () => {
        expect(parseTree('caption:\nloom/')).toEqual({ caption: null, rows: [{ depth: 0, name: 'loom/' }] });
    });

    it('reads long hostile specs in time that grows with their length', () => {
        const hostile = {
            'blank lines and no caption': `${'\n'.repeat(20_000)}loom/`,
            "' #' notes before a lone CR": `${'a #'.repeat(16_000)}\rx`,
            'spaces inside a name': `a${' '.repeat(20_000)}b`,
        };

        for (const [name, code] of Object.entries(hostile)) {
            const start = performance.now();
            parseTree(code);

            expect.soft(performance.now() - start, name).toBeLessThan(1000);
        }
    });

    it('gives back null for a spec with no rows', () => {
        expect(parseTree('')).toBeNull();
        expect(parseTree('caption: an empty folder\n\n')).toBeNull();
    });
});
