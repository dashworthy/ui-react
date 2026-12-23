import { describe, expect, it } from 'vitest';
import { markHiddenCharacters } from './hidden-characters';

const bidiControls = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f, 0x061c];
const zeroWidth = [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff];

const mark = (code: number) => `⟨U+${code.toString(16).toUpperCase().padStart(4, '0')}⟩`;

describe('markHiddenCharacters', () => {
    it.each([...bidiControls, ...zeroWidth].map((code) => [mark(code), code]))('shows %s as a visible mark', (shown, code) => {
        expect(markHiddenCharacters(`a${String.fromCodePoint(code)}b`)).toBe(`a${shown}b`);
    });

    it('marks each one where it stands, however many there are', () => {
        expect(markHiddenCharacters('x‮.devas eb nac wolf ehT')).toBe('x⟨U+202E⟩.devas eb nac wolf ehT');
        expect(markHiddenCharacters('re​view')).toBe('re⟨U+200B⟩view');
        expect(markHiddenCharacters('​​﻿')).toBe('⟨U+200B⟩⟨U+200B⟩⟨U+FEFF⟩');
    });

    it('leaves other text alone, right-to-left letters and arrows included', () => {
        for (const text of ['', 'review → ship', 'العنوان', 'שלב', 'No stage is named ship.', '{{plan.summary}}', '⟨U+202E⟩']) {
            expect(markHiddenCharacters(text)).toBe(text);
        }
    });
});
