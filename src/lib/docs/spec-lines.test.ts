import { describe, expect, it } from 'vitest';

import { specLines } from './spec-lines';

describe('specLines', () => {
    it('splits off the caption, comments and blank lines', () => {
        expect(specLines('caption: a review flow\n# the stages\nplan -> build\n\n  build -> end  \n')).toEqual({
            caption: 'a review flow',
            lines: ['plan -> build', '  build -> end'],
        });
    });

    it('has no caption when the spec names none', () => {
        expect(specLines('plan -> build').caption).toBeNull();
    });

    it('reads a line with a long run of spaces inside it in linear time', () => {
        const line = `plan${' '.repeat(30_000)}-> build`;
        const started = performance.now();

        expect(specLines(line).lines).toEqual([line]);
        expect(performance.now() - started).toBeLessThan(1000);
    });

    it('trims every character it trimmed before from the end of a line', () => {
        const space = '\t\v\f \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

        expect(space.replace(/\s+$/, '')).toBe('');
        expect(specLines(`plan -> build${space}\r`).lines).toEqual(['plan -> build']);
        expect(specLines('plan -> build\u200b').lines).toEqual(['plan -> build\u200b']);
    });
});
