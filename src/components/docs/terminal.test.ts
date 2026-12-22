import { describe, expect, it } from 'vitest';

import { jsonTokens, outputTokens } from './terminal';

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
