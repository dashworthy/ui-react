import { describe, expect, it } from 'vitest';

import { specLines } from './spec-lines';
import { cpuMs } from '../../test-timing';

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
        let lines: string[] = [];

        expect(cpuMs(() => (lines = specLines(line).lines))).toBeLessThan(1000);
        expect(lines).toEqual([line]);
    });

    it.each([
        ['20,000 spaces and a carriage return', `caption:${' '.repeat(20_000)}a\rb`, 'a\rb'],
        ['10,000 tabs and a paragraph separator', `caption:${'\t'.repeat(10_000)}a\u2029b`, 'a\u2029b'],
        ['20,000 spaces and a line separator', `caption:${' '.repeat(20_000)}a\u2028b`, 'a\u2028b'],
    ])('reads a caption after %s in linear time', (_, line, caption) => {
        let spec!: ReturnType<typeof specLines>;

        expect(cpuMs(() => (spec = specLines(line)))).toBeLessThan(1000);
        expect(spec).toEqual({ caption, lines: [] });
    });

    it('keeps a caption line with no caption as a spec line, and trims a caption', () => {
        expect(specLines('caption:\n  caption:   \ncaption:\ta flow \nplan')).toEqual({
            caption: 'a flow',
            lines: ['caption:', '  caption:', 'plan'],
        });
    });

    it('trims every character it trimmed before from the end of a line', () => {
        const space = '\t\v\f \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

        expect(space.replace(/\s+$/, '')).toBe('');
        expect(specLines(`plan -> build${space}\r`).lines).toEqual(['plan -> build']);
        expect(specLines('plan -> build\u200b').lines).toEqual(['plan -> build\u200b']);
    });
});
