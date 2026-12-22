import { describe, expect, it } from 'vitest';
import type { DiffLine } from './line-diff';
import { diffLines, diffSequence, diffWords, foldUnchanged, pairChanges } from './line-diff';

/** A seeded pseudo-random generator, so every run checks the same cases. */
function random(seed: number) {
    let state = seed;

    return () => {
        state = (state * 1103515245 + 12345) & 0x7fffffff;

        return state / 0x7fffffff;
    };
}

/** The longest common subsequence's length, by dynamic programming: the slow, sure answer. */
function lcsLength(a: string[], b: string[]): number {
    const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));

    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            table[i][j] = a[i - 1] === b[j - 1] ? table[i - 1][j - 1] + 1 : Math.max(table[i - 1][j], table[i][j - 1]);
        }
    }

    return table[a.length][b.length];
}

/** A line as `kind old new text`, for comparing whole diffs at a glance. */
function show(line: DiffLine): string {
    const old = line.kind === 'added' ? '-' : String(line.oldNumber);
    const now = line.kind === 'removed' ? '-' : String(line.newNumber);
    const mark = line.kind === 'equal' ? ' ' : line.kind === 'added' ? '+' : '-';

    return `${mark} ${old} ${now} ${line.text}${'noNewline' in line && line.noNewline ? ' (no newline)' : ''}`;
}

describe('diffSequence', () => {
    it('finds a shortest edit for random sequences, and rebuilds both sides from it', () => {
        const next = random(7);
        const wrong: string[] = [];

        for (let round = 0; round < 400; round++) {
            const pick = () => Array.from({ length: Math.floor(next() * 14) }, () => 'abc'[Math.floor(next() * 3)]);
            const a = pick();
            const b = pick();
            const edits = diffSequence(a, b);
            const oldSide = edits.filter((edit) => edit.kind !== 'added').map((edit) => a[edit.oldIndex!]).join('');
            const newSide = edits.filter((edit) => edit.kind !== 'removed').map((edit) => b[edit.newIndex!]).join('');
            const kept = edits.filter((edit) => edit.kind === 'equal').length;

            if (oldSide !== a.join('') || newSide !== b.join('') || kept !== lcsLength(a, b)) {
                wrong.push(`${a.join('')} → ${b.join('')}`);
            }
        }

        expect(wrong).toEqual([]);
    });

    it('puts every removal of a change before its additions', () => {
        const edits = diffSequence(['a', 'x', 'y', 'b'], ['a', 'p', 'q', 'b']);

        expect(edits.map((edit) => edit.kind)).toEqual(['equal', 'removed', 'removed', 'added', 'added', 'equal']);
    });
});

describe('diffLines', () => {
    it('answers no lines and no changes for two empty texts', () => {
        expect(diffLines('', '')).toMatchObject({ lines: [], added: 0, removed: 0, identical: true });
    });

    it('marks every line added when the old side is empty', () => {
        const diff = diffLines('', 'one\ntwo\n');

        expect(diff.lines.map(show)).toEqual(['+ - 1 one', '+ - 2 two']);
        expect(diff).toMatchObject({ added: 2, removed: 0, identical: false });
    });

    it('marks every line removed when the new side is empty', () => {
        const diff = diffLines('one\ntwo', '');

        expect(diff.lines.map(show)).toEqual(['- 1 - one', '- 2 - two (no newline)']);
        expect(diff).toMatchObject({ added: 0, removed: 2 });
    });

    it('answers identical texts as equal lines with no changes', () => {
        const diff = diffLines('a\nb\n', 'a\nb\n');

        expect(diff.lines.map(show)).toEqual(['  1 1 a', '  2 2 b']);
        expect(diff.identical).toBe(true);
    });

    it('numbers each side on its own around a change', () => {
        expect(diffLines('a\nb\nc\nd\n', 'a\nB\nc\nx\nd\n').lines.map(show)).toEqual([
            '  1 1 a',
            '- 2 - b',
            '+ - 2 B',
            '  3 3 c',
            '+ - 4 x',
            '  4 5 d',
        ]);
    });

    it('shows a moved block as removed in one place and added in the other', () => {
        const diff = diffLines('a\nb\nc\nd\ne\n', 'd\ne\na\nb\nc\n');

        // The shortest edit keeps the larger block (a, b, c) and moves the smaller (d, e).
        expect(diff.lines.map(show)).toEqual(['+ - 1 d', '+ - 2 e', '  1 3 a', '  2 4 b', '  3 5 c', '- 4 - d', '- 5 - e']);
        expect(diff).toMatchObject({ added: 2, removed: 2 });
    });

    it('reads CRLF and LF lines as the same, and says the line endings differ', () => {
        const diff = diffLines('a\r\nb\r\n', 'a\nb\n');

        expect(diff.identical).toBe(true);
        expect(diff.lines.map(show)).toEqual(['  1 1 a', '  2 2 b']);
        expect(diff.endings).toEqual({ old: 'crlf', new: 'lf' });
    });

    it('names mixed line endings, and none for a single line', () => {
        expect(diffLines('a\r\nb\nc', 'one line').endings).toEqual({ old: 'mixed', new: 'none' });
    });

    it('shows a last line that gains or loses its final newline as changed', () => {
        expect(diffLines('a\nb', 'a\nb\n').lines.map(show)).toEqual(['  1 1 a', '- 2 - b (no newline)', '+ - 2 b']);
        expect(diffLines('a\nb\n', 'a\nb').lines.map(show)).toEqual(['  1 1 a', '- 2 - b', '+ - 2 b (no newline)']);
        expect(diffLines('a\nb', 'a\nb').identical).toBe(true);
    });

    it('keeps an empty last line when the text ends in a blank line', () => {
        expect(diffLines('a\n\n', 'a\n').lines.map(show)).toEqual(['  1 1 a', '- 2 - ']);
    });

    it('diffs very long lines', () => {
        const long = 'x'.repeat(50_000);
        const diff = diffLines(`${long}\nend\n`, `${long}y\nend\n`);

        expect(diff).toMatchObject({ added: 1, removed: 1 });
    });

    it('diffs 5,000 lines with scattered edits quickly', () => {
        const next = random(11);
        const old = Array.from({ length: 5000 }, (_, i) => `  line ${i}: ${Math.floor(next() * 1e6)}`);
        const changed = old.map((line, i) => (i % 97 === 0 ? `${line} changed` : line)).filter((_, i) => i % 211 !== 5);
        changed.splice(2500, 0, 'inserted one', 'inserted two');

        const started = performance.now();
        const diff = diffLines(old.join('\n'), changed.join('\n'));
        const took = performance.now() - started;

        expect(diff.added).toBe(Math.ceil(5000 / 97) + 2);
        expect(diff.removed).toBe(Math.ceil(5000 / 97) + old.filter((_, i) => i % 211 === 5 && i % 97 !== 0).length);
        // A loose bound that only catches a quadratic blow-up; the real timings are measured apart.
        expect(took).toBeLessThan(5000);
    });

    it('diffs 5,000 lines with nothing in common quickly', () => {
        const old = Array.from({ length: 5000 }, (_, i) => `old ${i}`).join('\n');
        const now = Array.from({ length: 5000 }, (_, i) => `new ${i}`).join('\n');

        const started = performance.now();
        const diff = diffLines(old, now);

        expect(diff).toMatchObject({ added: 5000, removed: 5000 });
        expect(performance.now() - started).toBeLessThan(5000);
    });
});

describe('diffWords', () => {
    it('marks the words that changed inside a changed line', () => {
        expect(diffWords('  model: opus # big', '  model: sonnet # big')).toEqual({
            old: [
                { text: '  model: ', changed: false },
                { text: 'opus', changed: true },
                { text: ' # big', changed: false },
            ],
            new: [
                { text: '  model: ', changed: false },
                { text: 'sonnet', changed: true },
                { text: ' # big', changed: false },
            ],
        });
    });

    it('joins changed words separated only by spaces into one stretch', () => {
        expect(diffWords('run: npm test', 'run: pnpm lint')).toEqual({
            old: [
                { text: 'run: ', changed: false },
                { text: 'npm test', changed: true },
            ],
            new: [
                { text: 'run: ', changed: false },
                { text: 'pnpm lint', changed: true },
            ],
        });
    });

    it('reads letters beyond ASCII as words', () => {
        expect(diffWords('name: café crème', 'name: café brûlée')?.new).toEqual([
            { text: 'name: café ', changed: false },
            { text: 'brûlée', changed: true },
        ]);
    });

    it('answers null when the lines have too little in common to be worth marking', () => {
        expect(diffWords('stages:', '# a completely different comment line')).toBeNull();
    });

    it('answers null for a line too long to diff by word', () => {
        expect(diffWords('x '.repeat(6000), 'y '.repeat(6000))).toBeNull();
    });
});

describe('pairChanges', () => {
    it('pairs each removed line with the added line in the same place in its change', () => {
        const rows = pairChanges(diffLines('a\nb\nc\nz\n', 'a\nB\nC\nD\nz\n').lines);

        expect(rows.map((row) => `${row.old ? show(row.old) : '·'} | ${row.new ? show(row.new) : '·'}`)).toEqual([
            '  1 1 a |   1 1 a',
            '- 2 - b | + - 2 B',
            '- 3 - c | + - 3 C',
            '· | + - 4 D',
            '  4 5 z |   4 5 z',
        ]);
    });

    it('leaves the added side empty for a removed line with no partner', () => {
        const rows = pairChanges(diffLines('a\nb\n', 'a\n').lines);

        expect(rows.map((row) => [row.old?.kind, row.new?.kind])).toEqual([
            ['equal', 'equal'],
            ['removed', undefined],
        ]);
    });
});

describe('foldUnchanged', () => {
    const lines = (count: number, changeAt: number[]) => {
        const old = Array.from({ length: count }, (_, i) => `line ${i + 1}`);
        const now = old.map((line, i) => (changeAt.includes(i + 1) ? `${line}!` : line));

        return diffLines(old.join('\n'), now.join('\n')).lines;
    };

    const summary = (rows: ReturnType<typeof foldUnchanged>) =>
        rows.map((row) => (row.kind === 'fold' ? `fold ${row.lines.length} from ${row.lines[0].oldNumber}` : show(row.line).slice(0, 1)));

    it('keeps three lines of context round a change and folds the rest', () => {
        expect(summary(foldUnchanged(lines(20, [10])))).toEqual([
            'fold 6 from 1',
            ' ',
            ' ',
            ' ',
            '-',
            '+',
            ' ',
            ' ',
            ' ',
            'fold 7 from 14',
        ]);
    });

    it('takes the context as a choice', () => {
        expect(summary(foldUnchanged(lines(9, [5]), 1))).toEqual(['fold 3 from 1', ' ', '-', '+', ' ', 'fold 3 from 7']);
    });

    it('folds the middle of a long run between two changes, keeping context on both sides', () => {
        const rows = summary(foldUnchanged(lines(20, [2, 19])));

        expect(rows).toEqual([' ', '-', '+', ' ', ' ', ' ', 'fold 10 from 6', ' ', ' ', ' ', '-', '+', ' ']);
    });

    it('never folds a single line, as its expander would take the same room', () => {
        expect(summary(foldUnchanged(lines(9, [1, 9])))).toEqual(['-', '+', ' ', ' ', ' ', ' ', ' ', ' ', ' ', '-', '+']);
    });

    it('gives each fold its own id', () => {
        const folds = foldUnchanged(lines(30, [10, 20])).filter((row) => row.kind === 'fold');

        expect(new Set(folds.map((fold) => fold.id)).size).toBe(folds.length);
    });
});
