import { describe, expect, it } from 'vitest';
import { firstHiddenCharacter, hasHiddenCharacters, splitHidden } from './hidden-characters';

describe('hidden characters', () => {
    it('finds bidirectional controls and zero-width characters, and nothing in plain text', () => {
        for (const char of ['‪', '‫', '‬', '‭', '‮', '⁦', '⁧', '⁨', '⁩', '​', '‍', '﻿']) {
            expect(hasHiddenCharacters(`run: npm test${char}`), JSON.stringify(char)).toBe(true);
        }

        expect(hasHiddenCharacters('run: npm test # ünïcödé, 日本語, עברית')).toBe(false);
    });

    it('splits a text around each hidden character, naming it, and keeps every character', () => {
        const parts = splitHidden('a‮b​​c');

        expect(parts).toEqual([
            { text: 'a' },
            { text: '‮', hidden: { code: 'U+202E', name: 'right-to-left override' } },
            { text: 'b' },
            { text: '​', hidden: { code: 'U+200B', name: 'zero width space' } },
            { text: '​', hidden: { code: 'U+200B', name: 'zero width space' } },
            { text: 'c' },
        ]);
        expect(parts.map((part) => part.text).join('')).toBe('a‮b​​c');
        expect(splitHidden('plain')).toEqual([{ text: 'plain' }]);
    });

    it('names the first hidden character, for the warning', () => {
        expect(firstHiddenCharacter('x⁧y‮')).toEqual({ code: 'U+2067', name: 'right-to-left isolate' });
        expect(firstHiddenCharacter('x')).toBeUndefined();
    });
});
