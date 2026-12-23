import { describe, expect, it } from 'vitest';
import { visibleText } from './visible-text';

describe('visibleText', () => {
    it.each([
        ['zero-width spaces', '\u200B'.repeat(20)],
        ['joiners and marks', '\u200C\u200D\u200E\u200F\u2060\u2061\u2062\u2063\u2064'],
        ['direction embeddings, overrides and isolates', '\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069'],
        ['a byte order mark and a soft hyphen', '\uFEFF\u00AD'],
        ['the Hangul fillers', '\u115F\u1160\u3164\uFFA0'],
        ['the blank braille pattern', '\u2800\u2800'],
        ['variation selectors and a combining grapheme joiner', '\uFE0F\uFE00\u034F'],
        ['invisible characters around spaces', '\u200B \u2060 \u3164'],
        ['control characters', '\u0001\u0007\u001F\u007F\u0085\u009F'],
        ['C0 and C1 controls', '\u0001\u0008\u000E\u001F\u007F\u0085\u009F'],
    ])('finds nothing visible in %s', (_, text) => {
        expect(visibleText(text)).toBe('');
    });

    it.each([
        ['ordinary words', 'Fixes the gate', 'Fixes the gate'],
        ['words on two lines and a tab', 'Fixes\nthe\tgate', 'Fixes\nthe\tgate'],
        ['Arabic', 'يصلح البوابة', 'يصلح البوابة'],
        ['words around zero-width characters', '\u200BFixes\u200D the gate\u2060', 'Fixes the gate'],
        ['an emoji joined with zero-width joiners', '👩\u200D💻 ships', '👩💻 ships'],
    ])('keeps the visible part of %s', (_, text, visible) => {
        expect(visibleText(text)).toBe(visible);
    });
});
