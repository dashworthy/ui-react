/**
 * Characters that change how text reads without showing themselves: bidirectional controls, which
 * can reorder what follows them (so a changed `run:` line can look like another), and zero-width
 * or blank characters. The code and diff views draw each as a labelled marker instead.
 */
const NAMES: Record<string, string> = {
    '­': 'soft hyphen',
    '͏': 'combining grapheme joiner',
    '؜': 'Arabic letter mark',
    'ᅟ': 'Hangul choseong filler',
    'ᅠ': 'Hangul jungseong filler',
    '឴': 'Khmer vowel inherent aq',
    '឵': 'Khmer vowel inherent aa',
    '᠎': 'Mongolian vowel separator',
    '​': 'zero width space',
    '‌': 'zero width non-joiner',
    '‍': 'zero width joiner',
    '‎': 'left-to-right mark',
    '‏': 'right-to-left mark',
    '‪': 'left-to-right embedding',
    '‫': 'right-to-left embedding',
    '‬': 'pop directional formatting',
    '‭': 'left-to-right override',
    '‮': 'right-to-left override',
    '⁠': 'word joiner',
    '⁡': 'function application',
    '⁢': 'invisible times',
    '⁣': 'invisible separator',
    '⁤': 'invisible plus',
    '⁦': 'left-to-right isolate',
    '⁧': 'right-to-left isolate',
    '⁨': 'first strong isolate',
    '⁩': 'pop directional isolate',
    '⁪': 'inhibit symmetric swapping',
    '⁫': 'activate symmetric swapping',
    '⁬': 'inhibit Arabic form shaping',
    '⁭': 'activate Arabic form shaping',
    '⁮': 'national digit shapes',
    '⁯': 'nominal digit shapes',
    'ㅤ': 'Hangul filler',
    '﻿': 'zero width no-break space',
    'ﾠ': 'halfwidth Hangul filler',
};

const HIDDEN = new RegExp(`[${Object.keys(NAMES).join('')}]`, 'u');
const HIDDEN_ALL = new RegExp(HIDDEN.source, 'gu');

/** A hidden character as the views label it: its code point, such as `U+202E`, and its name. */
export type HiddenCharacter = { code: string; name: string };

/** A stretch of text: plain text, or one hidden character to draw as a marker. */
export type TextPart = { text: string; hidden?: HiddenCharacter };

/** Whether a text has a character the views draw as a marker. */
export function hasHiddenCharacters(text: string): boolean {
    return HIDDEN.test(text);
}

/** The first hidden character in a text, for the views' warning, or undefined. */
export function firstHiddenCharacter(text: string): HiddenCharacter | undefined {
    const found = HIDDEN.exec(text);

    return found ? describe(found[0]) : undefined;
}

function describe(char: string): HiddenCharacter {
    return { code: `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`, name: NAMES[char] };
}

/** Splits a text into plain stretches and its hidden characters, one part each, in order. */
export function splitHidden(text: string): TextPart[] {
    if (!HIDDEN.test(text)) {
        return [{ text }];
    }

    const parts: TextPart[] = [];
    let last = 0;

    for (const found of text.matchAll(HIDDEN_ALL)) {
        if (found.index > last) {
            parts.push({ text: text.slice(last, found.index) });
        }

        parts.push({ text: found[0], hidden: describe(found[0]) });
        last = found.index + found[0].length;
    }

    if (last < text.length) {
        parts.push({ text: text.slice(last) });
    }

    return parts;
}
