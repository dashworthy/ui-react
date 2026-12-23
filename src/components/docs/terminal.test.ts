import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { jsonTokens, outputTokens } from './terminal';
import type { Token } from './terminal';

/** The docs entry's own source files, tests and stories left out. */
function docsSources(): string[] {
    return [resolve(__dirname), resolve(__dirname, '../../lib/docs')].flatMap((folder) =>
        readdirSync(folder)
            .filter((name) => /\.tsx?$/.test(name) && !/\.(test|stories)\./.test(name))
            .map((name) => resolve(folder, name)),
    );
}

/**
 * outputTokens as it was first written, with lookbehind, to check the
 * rewrite colours the same; with one change made since: `waits at the gate
 * plan` and `waits at gate plan` are the gate form, in which `the` and
 * `gate` are words, not stages.
 */
function lookbehindTokens(text: string): Token[] {
    const part = new RegExp(
        [
            String.raw`(?<run>\br-\d{1,9}\b)`,
            String.raw`(?<key>\b[A-Za-z][\w.-]*)=(?<value>\S+)`,
            String.raw`(?<stage>(?<=\b(?:waits at|waiting at|at the gate|at gate|the gate|gate|to reach|reach) )(?!(?:the )?gate(?: |$))[A-Za-z][\w-]*|(?<=· )[A-Za-z][\w-]*(?= \((?:agent|command|group)\b))`,
            String.raw`(?<good>✓|\b(?:passed|approved|done|no problems)\b)`,
            String.raw`(?<wait>\b(?:waits|waiting|[Ss]topped)\b)`,
            String.raw`(?<bad>\b(?:failed|timeout|lost)\b)`,
            String.raw`(?<number>\b\d+(?:\.\d+)?(?:ms|s|m|h|d)?\b)`,
        ].join('|'),
        'g',
    );
    const tokens: Token[] = [];
    let at = 0;

    for (const match of text.matchAll(part)) {
        const start = match.index ?? 0;
        const groups = match.groups ?? {};

        if (start > at) {
            tokens.push({ text: text.slice(at, start), colour: 'output' });
        }

        if (groups.key !== undefined) {
            tokens.push({ text: groups.key, colour: 'key' }, { text: '=', colour: 'output' }, { text: groups.value ?? '', colour: 'value' });
        } else {
            const colour = (['run', 'stage', 'good', 'wait', 'bad', 'number'] as const).find((name) => groups[name] !== undefined);
            tokens.push({ text: match[0], colour: colour ?? 'output' });
        }

        at = start + match[0].length;
    }

    if (at < text.length) {
        tokens.push({ text: text.slice(at), colour: 'output' });
    }

    return tokens;
}

/** How long `run` takes, in ms. */
function timed(run: () => void): number {
    const started = performance.now();
    run();

    return performance.now() - started;
}

/** Output lines made at random from the words that colour, the same lines on every run. */
function randomLines(count: number): string[] {
    const words = [
        'gate', 'at', 'the', 'waits', 'waiting', 'to', 'reach', 'Stopped', 'stopped', '·', '(agent)', '(command)',
        '(group)', '(later)', 'r-12', 'r-0001', 'r-12x', 'plan', 'build-it', 'ship.v2', 'state=waiting', 'a.b-c=1',
        '=x', 'k=', 'passed', 'approved', 'done', 'no problems', 'failed', 'timeout', 'lost', '✓', '2.5s', '30ms',
        '12', '7h', 'gateway', 'agate', 'plan,', 'plan;', '(agent),', '-', '.',
    ];
    let seed = 7;
    const random = () => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;

        return seed / 2_147_483_648;
    };

    return Array.from({ length: count }, () =>
        Array.from({ length: 1 + Math.floor(random() * 10) }, () => words[Math.floor(random() * words.length)]).join(
            random() < 0.9 ? ' ' : '',
        ),
    );
}

describe('outputTokens', () => {
    it('colours a whole error line rose', () => {
        expect(outputTokens('loom: no flow named reveiw')).toEqual([
            { text: 'loom: no flow named reveiw', colour: 'bad' },
        ]);
        expect(outputTokens('Error: the gate is closed')[0].colour).toBe('bad');
    });

    it('colours run ids, key=value pairs and status words', () => {
        const tokens = outputTokens('r-12 status=waiting passed');

        expect(tokens).toContainEqual({ text: 'r-12', colour: 'run' });
        expect(tokens).toContainEqual({ text: 'status', colour: 'key' });
        expect(tokens).toContainEqual({ text: 'waiting', colour: 'value' });
        expect(tokens).toContainEqual({ text: 'passed', colour: 'good' });
    });

    it('colours a stage named after a gate word', () => {
        expect(outputTokens('waiting at plan')).toContainEqual({ text: 'plan', colour: 'stage' });
    });

    it('reads `at the gate <name>` and `at gate <name>` as the gate form, in which only the name is a stage', () => {
        const stages = (line: string) => outputTokens(line).filter((token) => token.colour === 'stage').map((token) => token.text);

        expect(stages('r-12 waits at the gate plan-ok on plan')).toEqual(['plan-ok']);
        expect(stages('waits at gate review-ok')).toEqual(['review-ok']);
        expect(stages('waiting at the gate plan-ok, to reach the gate ship')).toEqual(['plan-ok', 'ship']);
        expect(stages('waits at the gate')).toEqual([]);
        expect(stages('waits at gateway-1; waiting at theory')).toEqual(['gateway-1', 'theory']);
    });

    it('leaves a key=value pair plain when its key is the end of a longer dotted or dashed word', () => {
        for (const line of [`${'segment.'.repeat(10)}key=1`, `${'part-'.repeat(15)}name=2`, `x ${'a.b-'.repeat(20)}c=3 ok`]) {
            const tokens = outputTokens(line);

            expect(tokens.filter((token) => token.colour !== 'output'), line).toEqual([]);
            expect(tokens.map((token) => token.text).join('')).toBe(line);
        }

        expect(outputTokens('a.b-c=1 --max-retries=3')).toEqual([
            { text: 'a.b-c', colour: 'key' },
            { text: '=', colour: 'output' },
            { text: '1', colour: 'value' },
            { text: ' --', colour: 'output' },
            { text: 'max-retries', colour: 'key' },
            { text: '=', colour: 'output' },
            { text: '3', colour: 'value' },
        ]);
    });

    it('draws a JSON line of 9 million characters as plain output, not overflowing the stack', () => {
        const line = `{"log":"${'x'.repeat(9_000_000)}"}`;

        for (const tokens of [outputTokens(line), jsonTokens(line)]) {
            expect(tokens.map((token) => [token.text.length, token.colour])).toEqual([[line.length, 'output']]);
        }
    });

    it('still colours a JSON line of 99,000 characters', () => {
        const line = `{"log":"${'x'.repeat(99_000)}"}`;

        expect(outputTokens(line).map((token) => token.colour)).toEqual(['punct', 'key', 'punct', 'string', 'punct']);
    });

    it('reads a JSON line as JSON', () => {
        expect(outputTokens('{"run":"r-12"}')).toEqual(jsonTokens('{"run":"r-12"}'));
    });

    it('builds no regular expression with lookbehind, which Safari before 16.4 cannot load', () => {
        const withLookbehind = docsSources().filter((path) => /\(\?<[=!]/.test(readFileSync(path, 'utf8')));

        expect(withLookbehind.map((path) => path.slice(path.indexOf('src/')))).toEqual([]);
    });

    it('colours a stage as the lookbehind version does', () => {
        const lines = [
            'waiting at plan',
            'r-0001 waits at the gate plan-ok on plan',
            'gate gate plan',
            'waits at gate r-12 then build',
            'the gate review-ok passed in 2.5s',
            'Started r-12 · review (agent), 3 stages in 2.5s ✓',
            '· build (command) · test (group) · ship (later)',
            'state=waiting at plan',
            'to reach done, reach ship-it',
            'gateway plan; agate x; at gate',
            'Stopped at gate: plan failed after 30s timeout',
            'gate r-12x and gate 12',
            'no problems · lint (agent) lost',
        ];

        for (const line of lines) {
            expect(outputTokens(line), line).toEqual(lookbehindTokens(line));
        }
    });

    it('colours 5,000 random lines as the lookbehind version does, gate form and all', () => {
        const differ = randomLines(5000).filter((line) => JSON.stringify(outputTokens(line)) !== JSON.stringify(lookbehindTokens(line)));

        expect(differ).toEqual([]);
    });

    it.each([
        ['`gate a ` repeated, a stage name every 7 characters', 'gate a '.repeat(4000)],
        ['a list of 1,700 stages', '· a (agent) '.repeat(1700)],
        ['a dashed word of 20,000 characters with no =', 'a-'.repeat(10_000)],
    ])('colours a line of %s in linear time', (_, line) => {
        let tokens: Token[] = [];

        expect(timed(() => (tokens = outputTokens(line)))).toBeLessThan(1000);
        expect(tokens.map((token) => token.text).join('')).toBe(line);
    });

    it('keeps every character, in order', () => {
        const line = 'Started r-12 · review (agent), 3 stages in 2.5s ✓';

        expect(outputTokens(line).map((token) => token.text).join('')).toBe(line);
    });
});

describe('jsonTokens', () => {
    it('leaves text that is not JSON as plain output, in linear time', () => {
        const text = `x"${'\\"'.repeat(10_000)}`;
        let tokens: Token[] = [];

        expect(timed(() => (tokens = jsonTokens(text)))).toBeLessThan(1000);
        expect(tokens).toEqual([{ text, colour: 'output' }]);
    });

    it('colours keys, strings, numbers, literals and punctuation', () => {
        expect(jsonTokens('{"a": "b", "n": 1, "ok": true}')).toEqual([
            { text: '{', colour: 'punct' },
            { text: '"a"', colour: 'key' },
            { text: ':', colour: 'punct' },
            { text: ' ', colour: 'output' },
            { text: '"b"', colour: 'string' },
            { text: ',', colour: 'punct' },
            { text: ' ', colour: 'output' },
            { text: '"n"', colour: 'key' },
            { text: ':', colour: 'punct' },
            { text: ' ', colour: 'output' },
            { text: '1', colour: 'value' },
            { text: ',', colour: 'punct' },
            { text: ' ', colour: 'output' },
            { text: '"ok"', colour: 'key' },
            { text: ':', colour: 'punct' },
            { text: ' ', colour: 'output' },
            { text: 'true', colour: 'value' },
            { text: '}', colour: 'punct' },
        ]);
    });
});
