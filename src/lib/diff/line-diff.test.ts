import { describe, expect, it } from 'vitest';
import type { DiffLine } from './line-diff';
import { diffLines, diffSequence, diffWords, foldUnchanged, markChangedWords, openFolds, pairChanges } from './line-diff';

/** The least CPU time of `times` runs, in milliseconds: the best guess at the cost on a busy machine. */
function fastest(run: () => unknown, times = 3): number {
    let best = Infinity;

    // CPU time, not wall time: on a loaded machine a process waits for a core, and wall time counts
    // the wait. Vitest runs each test file in a process of its own, so this counts only this file.
    for (let index = 0; index < times; index++) {
        const start = process.cpuUsage();
        run();
        const used = process.cpuUsage(start);
        best = Math.min(best, (used.user + used.system) / 1000);
    }

    return best;
}

/** The two texts rebuilt from a line diff, as lines: what a diff must always give back. */
function rebuilt(lines: DiffLine[]): { old: string[]; new: string[] } {
    return {
        old: lines.filter((line) => line.kind !== 'added').map((line) => line.text),
        new: lines.filter((line) => line.kind !== 'removed').map((line) => line.text),
    };
}

/** `count` lines from `line`, each ending in a newline. */
const textOf = (count: number, line: (index: number) => string) => Array.from({ length: count }, (_, index) => line(index)).join('\n') + '\n';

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
        expect(diff.endings).toEqual({ old: 'crlf', new: 'lf', differOn: 2 });
    });

    it('names mixed line endings, and none for a single line', () => {
        expect(diffLines('a\r\nb\nc', 'one line').endings).toEqual({ old: 'mixed', new: 'none', differOn: 0 });
    });

    it('counts unchanged lines that end differently, even when both sides mix their endings', () => {
        const diff = diffLines('a\r\nb\n', 'a\nb\r\n');

        expect(diff.identical).toBe(true);
        expect(diff.endings).toEqual({ old: 'mixed', new: 'mixed', differOn: 2 });
    });

    it('reads a lone carriage return as a line break, as YAML does, and marks the line it ends', () => {
        const diff = diffLines('a: 1\nb: 2\n', 'a: 1\rb: 2\n');

        expect(diff.lines.map(show)).toEqual(['  1 1 a: 1', '  2 2 b: 2']);
        expect(diff.endings).toEqual({ old: 'lf', new: 'mixed', differOn: 1 });
        expect(diff.lines.map((line) => line.carriageReturn ?? false)).toEqual(['new', false]);
        expect(diffLines('a\rb\r', 'a\nb\n').endings).toEqual({ old: 'cr', new: 'lf', differOn: 2 });
    });

    it('says which side ends a line with a lone carriage return', () => {
        const diff = diffLines('a\rb\nc\rd\re\n', 'a\nb\rc\rx\ry\n');

        expect(diff.lines.map((line) => `${show(line)} ${line.carriageReturn ?? '-'}`)).toEqual([
            '  1 1 a old',
            '  2 2 b new',
            '  3 3 c both',
            '- 4 - d old',
            '- 5 - e -',
            '+ - 4 x new',
            '+ - 5 y -',
        ]);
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

        expect(diff.approximate).toBe(false);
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

describe('the cost of a line diff', () => {
    it('gives up its search past a step limit, and shows what is left as removed and then added', () => {
        const edits = diffSequence(['x', 's', 'y'], ['p', 's', 'q'], { maxSteps: 0 });

        expect(edits.map((edit) => edit.kind)).toEqual(['removed', 'removed', 'removed', 'added', 'added', 'added']);
        expect(diffSequence(['x', 's', 'y'], ['p', 's', 'q']).filter((edit) => edit.kind === 'equal')).toHaveLength(1);
    });

    it('stops searching 5,000 lines that share only blank lines at its step limit, and says the diff is approximate', () => {
        const old = textOf(5000, (index) => (index % 10 === 0 ? '' : `old line ${index}`));
        const now = textOf(5000, (index) => (index % 10 === 0 ? '' : `new line ${index}`));
        let diff = diffLines('', '');

        // The flag shows the step limit held; the time is a loose bound that catches only a blow-up.
        expect(fastest(() => (diff = diffLines(old, now)), 1)).toBeLessThan(2000);
        expect(diff.approximate).toBe(true);
        expect(rebuilt(diff.lines)).toEqual({ old: old.split('\n').slice(0, -1), new: now.split('\n').slice(0, -1) });
    });

    it('rewrites 20,000 lines that share only blank lines in about a second at most, and says the diff is approximate', () => {
        const old = textOf(20000, (index) => (index % 10 === 0 ? '' : `    old: ${index}`));
        const now = textOf(20000, (index) => (index % 10 === 0 ? '' : `      old: ${index}`));
        let diff = diffLines('', '');

        expect(fastest(() => (diff = diffLines(old, now)), 1)).toBeLessThan(2000);
        expect(diff.approximate).toBe(true);
    });

    it('keeps the unchanged lines of 20,000 with every tenth line edited, past its step limit, by anchoring on lines found once on each side', () => {
        const old = textOf(20000, (index) => `  - step ${index}: run task ${index}`);
        const now = textOf(20000, (index) => `  - step ${index}: run task ${index}${index % 10 === 0 ? ' again' : ''}`);
        let diff = diffLines('', '');

        expect(fastest(() => (diff = diffLines(old, now)), 1)).toBeLessThan(5000);
        expect(diff.lines.filter((line) => line.kind === 'equal').length).toBeGreaterThanOrEqual(0.9 * 18000);
        expect(diff.approximate).toBe(true);
        expect(rebuilt(diff.lines)).toEqual({ old: old.split('\n').slice(0, -1), new: now.split('\n').slice(0, -1) });
    });

    it('keeps the unchanged lines of 5,000 with 1,667 edited, past its step limit', () => {
        const old = textOf(5000, (index) => `line ${index}`);
        const now = textOf(5000, (index) => (index % 3 === 0 ? `line ${index} edited` : `line ${index}`));
        const diff = diffLines(old, now);

        expect(diff.removed).toBeLessThanOrEqual(1667 * 1.1);
        expect(diff.approximate).toBe(true);
        expect(diff.lines.filter((line) => line.kind === 'equal').length).toBeGreaterThanOrEqual(0.9 * 3333);
    });

    it('anchors on lines found once on each side, and diffs between them, when it may take no steps at all', () => {
        const old = textOf(12, (index) => `line ${index}`);
        const now = textOf(12, (index) => (index % 2 === 0 ? `line ${index} edited` : `line ${index}`));
        const diff = diffLines(old, now, { maxSteps: 0 });

        expect(diff.approximate).toBe(true);
        expect(diff.lines.map(show)).toEqual(diffLines(old, now).lines.map(show));
        expect(diffLines(old, now).approximate).toBe(false);
    });

    it('never keeps fewer unchanged lines than its search kept before anchoring', () => {
        // Anchors keep u1, u2, u3, v, m and one k: 6 lines. A search with steps enough for the first
        // part keeps the ten b lines there, then runs out on the reversed k lines.
        const ks = Array.from({ length: 12 }, (_, index) => `k${index}`);
        const oldLines = ['u1', 'u2', 'u3', ...Array<string>(10).fill('b'), 'v', 'm', ...ks];
        const newLines = [...Array<string>(10).fill('b'), 'u1', 'u2', 'u3', 'v', 'm', ...[...ks].reverse()];
        const kept = (edits: { kind: string }[]) => edits.filter((edit) => edit.kind === 'equal').length;
        const budgets = Array.from({ length: 600 }, (_, steps) => steps);
        const searched = budgets.map((maxSteps) => kept(diffSequence(oldLines, newLines, { maxSteps })));
        const diffs = budgets.map((maxSteps) => diffLines(`${oldLines.join('\n')}\n`, `${newLines.join('\n')}\n`, { maxSteps }));

        expect(budgets.filter((index) => kept(diffs[index].lines) < searched[index])).toEqual([]);
        expect(searched.some((count, index) => diffs[index].approximate && count > 6)).toBe(true);
    });

    it('diffs 64 KB a side that share one line in well under a second', () => {
        const old = 'a\n'.repeat(32 * 1024);
        const now = 'b\n'.repeat(32 * 1024 - 1) + 'a\n';
        let diff = diffLines('', '');

        expect(fastest(() => (diff = diffLines(old, now)), 1)).toBeLessThan(500);
        expect(rebuilt(diff.lines)).toEqual({ old: old.split('\n').slice(0, -1), new: now.split('\n').slice(0, -1) });
    });

    it('handles 150,000 lines removed, and a fold of 150,000 lines, without running out of stack', () => {
        const big = textOf(150_000, (index) => `line ${index}`);
        const removed = diffLines(big, '');
        const folded = foldUnchanged(diffLines(`${big}x\n`, `${big}y\n`).lines, 3);
        const fold = folded.find((row) => row.kind === 'fold');

        expect(removed.removed).toBe(150_000);
        expect(fold?.kind === 'fold' && fold.lines.length).toBe(149_997);
        expect(openFolds(folded, new Set([0]))).toEqual([{ kind: 'lines', lines: diffLines(`${big}x\n`, `${big}y\n`).lines }]);
    });

    it('keeps a last line without a newline apart from the same line with a NUL in it', () => {
        const diff = diffLines('x', 'x\u0000\n');

        expect(diff.identical).toBe(false);
        expect(diff.lines.map(show)).toEqual(['- 1 - x (no newline)', '+ - 1 x\u0000']);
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

describe('the cost of word marks', () => {
    it('answers quickly for 40 rewritten lines of 600 tokens that share only their spaces', () => {
        const pairs = Array.from({ length: 40 }, (_, line) => [
            Array.from({ length: 300 }, (_, word) => `old${line}x${word}`).join(' '),
            Array.from({ length: 300 }, (_, word) => `new${line}y${word}`).join(' '),
        ]);

        expect(fastest(() => pairs.forEach(([old, now]) => diffWords(old, now)))).toBeLessThan(50);
        expect(pairs.every(([old, now]) => diffWords(old, now) === null)).toBe(true);
    });

    it('answers quickly for 40 lines of 600 tokens whose words come back in reverse', () => {
        const words = Array.from({ length: 300 }, (_, word) => `word${word}`);
        const pairs = Array.from({ length: 40 }, () => [words.join(' '), [...words].reverse().join(' ')]);

        // A loose bound that only catches a blow-up: the test below shows the cap holds.
        expect(fastest(() => pairs.forEach(([old, now]) => diffWords(old, now)))).toBeLessThan(1000);
    });

    it('stops a pair of 600 tokens whose words come back in reverse at its default step limit, and says so', () => {
        const words = Array.from({ length: 300 }, (_, word) => `word${word}`);
        const lines = diffLines(`${words.join(' ')}\n`, `${[...words].reverse().join(' ')}\n`).lines;

        expect(markChangedWords(lines)).toEqual({ marks: new Map(), approximate: true });
    });

    it('gives up a word diff that would take more steps than it may, and marks the line whole', () => {
        const words = Array.from({ length: 300 }, (_, word) => `word${word}`);

        expect(diffWords(words.join(' '), [...words].reverse().join(' '), { maxSteps: 1000 })).toBeNull();
        expect(diffWords('run: npm test', 'run: npm lint', { maxSteps: 1000 })).not.toBeNull();
    });
});

describe('markChangedWords', () => {
    /** A diff of `count` lines, each with one word changed. */
    const changedLines = (count: number) =>
        diffLines(textOf(count, (index) => `run: npm test ${index}`), textOf(count, (index) => `run: npm lint ${index}`)).lines;

    it('marks the changed words of each removed and added pair, as diffWords does', () => {
        const lines = changedLines(2);
        const { marks, approximate } = markChangedWords(lines);

        expect(approximate).toBe(false);
        expect(marks.get(lines[0])).toEqual(diffWords('run: npm test 0', 'run: npm lint 0')!.old);
        expect(marks.get(lines[2])).toEqual(diffWords('run: npm test 0', 'run: npm lint 0')!.new);
        expect(marks.size).toBe(4);
    });

    it('spends one budget across the whole diff, and marks no more pairs once it is spent', () => {
        const lines = changedLines(100);

        expect(markChangedWords(lines, { maxSteps: 0 })).toEqual({ marks: new Map(), approximate: true });

        const some = markChangedWords(lines, { maxSteps: 400 });

        expect(some.marks.size).toBeGreaterThan(0);
        expect(some.marks.size).toBeLessThan(200);
        expect(some.approximate).toBe(true);
        expect(markChangedWords(lines)).toMatchObject({ approximate: false });
        expect(markChangedWords(lines).marks.size).toBe(200);
    });

    it('says when a pair is marked whole for its length or its words, but not when it shares too little', () => {
        const pair = (old: string, now: string) => markChangedWords(diffLines(`${old}\n`, `${now}\n`).lines);

        expect(pair('x'.repeat(10_001), 'y'.repeat(10_001)).approximate).toBe(true);
        expect(pair('x '.repeat(1001), 'y '.repeat(1001)).approximate).toBe(true);
        expect(pair('stages:', '# a completely different comment line')).toEqual({ marks: new Map(), approximate: false });
    });

    it('marks 256 KB of long changed lines in well under a second', () => {
        const words = Array.from({ length: 500 }, (_, word) => `word${word}`);
        const old = textOf(70, () => words.join(' '));
        const now = textOf(70, (index) => [...words].reverse().join(' ') + ` ${index}`);
        const lines = diffLines(old, now).lines;

        expect(old.length).toBeGreaterThan(256 * 1024);
        expect(fastest(() => markChangedWords(lines))).toBeLessThan(1000);
    });
});

describe('openFolds', () => {
    it('joins the lines around an open fold into one run, and keeps a closed fold as it is', () => {
        const lines = diffLines(textOf(20, (index) => `${index}`), textOf(20, (index) => (index === 10 ? 'ten' : `${index}`))).lines;
        const rows = foldUnchanged(lines, 2);

        expect(openFolds(rows, new Set()).map((row) => `${row.kind} ${row.lines.length}`)).toEqual(['fold 8', 'lines 6', 'fold 7']);
        expect(openFolds(rows, new Set([0])).map((row) => `${row.kind} ${row.lines.length}`)).toEqual(['lines 14', 'fold 7']);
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

    it('reads a context that is not a whole number at or above zero as the nearest one below it, or none', () => {
        const lines = diffLines(textOf(20, (index) => `${index}`), textOf(20, (index) => (index === 10 ? 'ten' : `${index}`))).lines;

        expect(foldUnchanged(lines, -2)).toEqual(foldUnchanged(lines, 0));
        expect(foldUnchanged(lines, 2.5)).toEqual(foldUnchanged(lines, 2));
        expect(foldUnchanged(lines, Number.NaN)).toEqual(foldUnchanged(lines, 0));
    });

    it('gives each fold its own id', () => {
        const folds = foldUnchanged(lines(30, [10, 20])).filter((row) => row.kind === 'fold');

        expect(new Set(folds.map((fold) => fold.id)).size).toBe(folds.length);
    });
});

describe('the step limit as an option', () => {
    const old = textOf(50, (index) => `line ${index}`);
    const now = textOf(50, (index) => (index % 2 === 0 ? `line ${index} edited` : `line ${index}`));

    it('reads a limit that is not a whole number at or above zero, Infinity and 2.5 among them, as the default', () => {
        const exact = diffLines(old, now);
        const oldLines = old.split('\n');
        const newLines = now.split('\n');
        const pair = ['run: npm test', 'run: npm lint'] as const;

        expect(exact.lines.filter((line) => line.kind === 'equal')).toHaveLength(25);

        for (const maxSteps of [Number.NaN, -1, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2.5]) {
            const diff = diffLines(old, now, { maxSteps });

            expect(diff.lines.map(show), String(maxSteps)).toEqual(exact.lines.map(show));
            expect(diff.approximate, String(maxSteps)).toBe(false);
            expect(diffSequence(oldLines, newLines, { maxSteps }), String(maxSteps)).toEqual(diffSequence(oldLines, newLines));
            expect(markChangedWords(exact.lines, { maxSteps }), String(maxSteps)).toEqual(markChangedWords(exact.lines));
            expect(diffWords(...pair, { maxSteps }), String(maxSteps)).toEqual(diffWords(...pair));
        }
    });

    it('says a diff is approximate when its budget runs out with the texts still differing, and only then', () => {
        expect(diffLines(old, now, { maxSteps: 0 }).approximate).toBe(true);
        expect(diffLines(old, old, { maxSteps: 0 }).approximate).toBe(false);
        expect(diffLines(old, `${old}extra\n`, { maxSteps: 0 }).approximate).toBe(false);
        expect(diffLines('', old, { maxSteps: 0 }).approximate).toBe(false);
        expect(markChangedWords(diffLines('run: npm test\n', 'run: npm lint\n').lines, { maxSteps: 0 }).approximate).toBe(true);
        expect(markChangedWords(diffLines('a\n', 'a\n').lines, { maxSteps: 0 }).approximate).toBe(false);
    });
});
