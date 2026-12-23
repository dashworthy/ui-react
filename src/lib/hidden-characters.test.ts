import { describe, expect, it } from 'vitest';
import { markHiddenCharacters, READ_LIMIT } from './hidden-characters';

const bidiControls = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f, 0x061c];
const zeroWidth = [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff];

const mark = (code: number) => `⟨U+${code.toString(16).toUpperCase().padStart(4, '0')}⟩`;

describe('markHiddenCharacters', () => {
    it.each([...bidiControls, ...zeroWidth].map((code) => [mark(code), code]))('shows %s as a visible mark', (shown, code) => {
        expect(markHiddenCharacters(`a${String.fromCodePoint(code)}b`)).toBe(`a${shown}b`);
    });

    it('marks each one where it stands', () => {
        expect(markHiddenCharacters('x‮.devas eb nac wolf ehT')).toBe('x⟨U+202E⟩.devas eb nac wolf ehT');
        expect(markHiddenCharacters('re​view')).toBe('re⟨U+200B⟩view');
    });

    describe('a budget, so a long or hostile text stays short', () => {
        it('draws a run of one character as one mark with a count', () => {
            expect(markHiddenCharacters('\u200B\u200B\uFEFF')).toBe('⟨U+200B ×2⟩⟨U+FEFF⟩');
            expect(markHiddenCharacters('a\u200B\u200B\u200Bb')).toBe('a⟨U+200B ×3⟩b');
            expect(markHiddenCharacters(`a${'\u200B'.repeat(9_000)}b`)).toBe('a⟨U+200B ×9,000⟩b');
            expect(markHiddenCharacters('\u{E0041}\u{E0041}')).toBe('⟨U+E0041 ×2⟩');
        });

        it('draws at most 20 marks, then one that counts the hidden characters left out', () => {
            expect(markHiddenCharacters('a\u200B'.repeat(25))).toBe(`${'a⟨U+200B⟩'.repeat(20)}a⟨5 more hidden⟩${'a'.repeat(4)}`);
            expect(markHiddenCharacters(`${'\u200Bx'.repeat(20)}${'\u200C'.repeat(1_500)}y\u202E`)).toBe(`${'⟨U+200B⟩x'.repeat(20)}⟨1,501 more hidden⟩y`);
        });

        it('leaves a joiner that shapes a word out of the count', () => {
            expect(markHiddenCharacters(`${'\u200Bx'.repeat(20)}\u200B می\u200Cخواهم`)).toBe(`${'⟨U+200B⟩x'.repeat(20)}⟨1 more hidden⟩ می\u200Cخواهم`);
        });

        it('cuts the text at 500 characters, the ellipsis included', () => {
            expect(markHiddenCharacters('x'.repeat(500))).toBe('x'.repeat(500));
            expect(markHiddenCharacters('x'.repeat(501))).toBe(`${'x'.repeat(499)}…`);
            expect(markHiddenCharacters('x'.repeat(1_000_000))).toBe(`${'x'.repeat(499)}…`);
            expect(markHiddenCharacters('\u200Bx'.repeat(1_000_000)).length).toBeLessThanOrEqual(500);
        });

        it('never cuts a mark or a character in half', () => {
            expect(markHiddenCharacters(`${'x'.repeat(495)}\u202Ey`)).toBe(`${'x'.repeat(495)}…`);
            expect(markHiddenCharacters(`${'x'.repeat(498)}\u{1F600}\u{1F600}`)).toBe(`${'x'.repeat(498)}…`);
        });
    });

    describe('a limit on reading, so a long text costs no more than a short one', () => {
        it('reads at most 10,000 code units', () => {
            expect(READ_LIMIT).toBe(10_000);
        });

        it('reads a long text of hidden characters only so far', () => {
            const text = '\u200C\u200D'.repeat(1_000_000);
            const start = performance.now();

            markHiddenCharacters(text);

            expect(performance.now() - start).toBeLessThan(200);
        });

        it('gives the same text for two texts that differ only past the limit, cut there', () => {
            const shared = '\u200C\u200D'.repeat(5_000);
            const shown = `${'⟨U+200C⟩⟨U+200D⟩'.repeat(10)}⟨9,980+ more hidden⟩…`;

            expect(markHiddenCharacters(`${shared}a\u202E`)).toBe(shown);
            expect(markHiddenCharacters(`${shared}${'\u200Bb'.repeat(10)}`)).toBe(shown);
        });

        it('writes a count that reached the limit as a lower bound', () => {
            expect(markHiddenCharacters('\u200B'.repeat(100_000))).toBe('⟨U+200B ×10,000+⟩…');
            expect(markHiddenCharacters(`a${'\u200B'.repeat(100_000)}b`)).toBe('a⟨U+200B ×9,999+⟩…');
        });

        it('never splits a character at the limit', () => {
            expect(markHiddenCharacters(`${'\u200B'.repeat(9_999)}\u{E0041}`)).toBe('⟨U+200B ×9,999+⟩…');
        });

        it('leaves a text of exactly 10,000 code units as it was', () => {
            expect(markHiddenCharacters('\u200B'.repeat(10_000))).toBe('⟨U+200B ×10,000⟩');
        });
    });

    it('leaves other text alone, right-to-left letters and arrows included', () => {
        for (const text of ['', 'review → ship', 'العنوان', 'שלב', 'No stage is named ship.', '{{plan.summary}}', '⟨U+202E⟩']) {
            expect(markHiddenCharacters(text)).toBe(text);
        }
    });

    // Every default-ignorable code point draws as nothing, so two names that differ by one look the same.
    it.each(['00AD', '034F', '115F', '1160', '17B4', '17B5', '180E', '2061', '2064', '206A', '206F', '3164', 'FE00', 'FE0F', 'FFA0', 'E0001', 'E0041', 'E007F'])(
        'marks U+%s, which draws as nothing',
        (hex) => {
            expect(markHiddenCharacters(`re${String.fromCodePoint(parseInt(hex, 16))}view`)).toBe(`re⟨U+${hex}⟩view`);
        },
    );

    describe('joiners', () => {
        it.each([
            ['Persian, a ZWNJ after the prefix mi', 'می\u200Cخواهم'],
            ['Persian, a ZWNJ after the prefix nemi', 'نمی\u200Cشود'],
            ['Persian, a ZWNJ before the plural ha', 'بررسی\u200Cها'],
            ['Sinhala, Sri', 'ශ්\u200Dරී'],
            ['Devanagari, a half form', 'क्\u200Dष'],
            ['Malayalam, an old-style chillu before a space', 'അവന്\u200D വന്നു'],
            ['Malayalam, an old-style chillu at the end', 'അവന്\u200D'],
            ['Malayalam, an old-style chillu before a full stop', 'അവന്\u200D.'],
            ['Arabic, a ZWNJ after a letter with a fatha', 'مَ\u200Cن'],
            ['Persian, a ZWNJ after a letter with a hamza above', 'خانهٔ\u200Cمن'],
            ['an emoji sequence, technologist', '\u{1F469}\u200D\u{1F4BB}'],
            ['an emoji sequence, a family', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'],
            ['an emoji sequence with VS16, the rainbow flag', '\u{1F3F3}\uFE0F\u200D\u{1F308}'],
            ['an emoji sequence with a skin tone', '\u{1F469}\u{1F3FD}\u200D\u{1F4BB}'],
            ['an emoji with VS16', '❤\uFE0F'],
            ['a keycap', '1\uFE0F\u20E3'],
        ])('leaves a joiner or selector alone where it shapes the text: %s', (_name, text) => {
            expect(markHiddenCharacters(text)).toBe(text);
        });

        it.each([
            ['between Latin letters', 're\u200Cview', 're⟨U+200C⟩view'],
            ['after an emoji and before a letter', 'ok \u{1F44D}\u200Dx', 'ok \u{1F44D}⟨U+200D⟩x'],
            ['between an Arabic letter and a digit', 'می\u200C1', 'می⟨U+200C⟩1'],
            ['between a Latin and an Arabic letter', 'a\u200Cب', 'a⟨U+200C⟩ب'],
            ['between letters of two joining scripts', 'क\u200Dന', 'क⟨U+200D⟩ന'],
            ['after an Arabic letter with a fatha, before a Latin letter', 'مَ\u200Cx', 'مَ⟨U+200C⟩x'],
            ['after a Malayalam virama, before a Latin letter', 'ന്\u200Dx', 'ന്⟨U+200D⟩x'],
            ['a ZWNJ after a Malayalam virama at the end', 'ന്\u200C', 'ന്⟨U+200C⟩'],
            ['at the start', '\u200Dabc', '⟨U+200D⟩abc'],
        ])('still marks a joiner %s', (_name, text, shown) => {
            expect(markHiddenCharacters(text)).toBe(shown);
        });

        it('marks a ZWNJ before a tatweel or a haraka, and a ZWJ after a virama with no Malayalam letter before it', () => {
            expect(markHiddenCharacters('\u0628\u064E\u200C\u0640')).toBe('\u0628\u064E⟨U+200C⟩\u0640');
            expect(markHiddenCharacters('\u0628\u064E\u200C\u064B')).toBe('\u0628\u064E⟨U+200C⟩\u064B');
            expect(markHiddenCharacters('x\u0D4D\u200D')).toBe('x\u0D4D⟨U+200D⟩');
            expect(markHiddenCharacters('\u0D4D\u200D')).toBe('\u0D4D⟨U+200D⟩');
        });

        it('marks a ZWNJ between an Arabic letter and an Arabic-Indic digit or full stop', () => {
            expect(markHiddenCharacters('\u0628\u200C\u06F1')).toBe('\u0628⟨U+200C⟩\u06F1');
            expect(markHiddenCharacters('\u0628\u200C\u06D4')).toBe('\u0628⟨U+200C⟩\u06D4');
        });
    });

    describe('control characters', () => {
        it('marks DEL and the C0 and C1 controls, NEL included', () => {
            expect(markHiddenCharacters('re\u007Fview')).toBe('re⟨U+007F⟩view');
            expect(markHiddenCharacters('re\u0085view')).toBe('re⟨U+0085⟩view');
            expect(markHiddenCharacters('re\u0001view')).toBe('re⟨U+0001⟩view');
            expect(markHiddenCharacters('re\u0000\u001B\u009Bview')).toBe('re⟨U+0000⟩⟨U+001B⟩⟨U+009B⟩view');
        });

        it('leaves a tab, a line feed and a carriage return alone', () => {
            expect(markHiddenCharacters('a\tb\nc\r\nd\re')).toBe('a\tb\nc\r\nd\re');
        });

        it('leaves spaces other than U+0020 alone, as they are not controls', () => {
            expect(markHiddenCharacters('Enregistrer\u202F!\u00A0ok\u2028')).toBe('Enregistrer\u202F!\u00A0ok\u2028');
        });
    });
});
