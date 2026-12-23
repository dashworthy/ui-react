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

/** outputTokens as it was first written, with lookbehind, to check the rewrite colours the same. */
function lookbehindTokens(text: string): Token[] {
    const part = new RegExp(
        [
            String.raw`(?<run>\br-\d{1,9}\b)`,
            String.raw`(?<key>\b[A-Za-z][\w.-]*)=(?<value>\S+)`,
            String.raw`(?<stage>(?<=\b(?:waits at|waiting at|at the gate|at gate|the gate|gate|to reach|reach) )[A-Za-z][\w-]*|(?<=· )[A-Za-z][\w-]*(?= \((?:agent|command|group)\b))`,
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

    it('reads a JSON line as JSON', () => {
        expect(outputTokens('{"run":"r-12"}')).toEqual(jsonTokens('{"run":"r-12"}'));
    });

    it('builds no regular expression with lookbehind, which Safari before 16.4 cannot load', () => {
        const withLookbehind = docsSources().filter((path) => /\(\?<[=!]/.test(readFileSync(path, 'utf8')));

        expect(withLookbehind.map((path) => path.slice(path.indexOf('src/')))).toEqual([]);
    });

    it('colours a stage as the lookbehind version did', () => {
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

    it('keeps every character, in order', () => {
        const line = 'Started r-12 · review (agent), 3 stages in 2.5s ✓';

        expect(outputTokens(line).map((token) => token.text).join('')).toBe(line);
    });
});

describe('jsonTokens', () => {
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
