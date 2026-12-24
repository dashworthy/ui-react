import { isHiddenAt } from './lib/hidden-characters';

/*
 * For tests: the characters that can hide text, or change the order it
 * reads in, that every view of a prompt or a worker's instructions must show
 * as a mark. Test-only: no entry imports it.
 */

/** A code point as the views name it: `U+202E`, `U+E0041`. */
export const codePoint = (code: number) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, step) => from + step);

/**
 * The zero-width and bidirectional characters (U+200B to U+200F, U+202A to
 * U+202E, U+2060 to U+2064, U+2066 to U+2069 and U+FEFF), the tag
 * characters (U+E0000 to U+E007F), and the C0 and C1 controls (DEL
 * included) but tab and line feed, in order: 211 of EVERY_HIDDEN_CHARACTER,
 * few enough for a code or diff view to draw each as its own marker.
 */
export const HIDING_CHARACTERS: readonly number[] = [
    ...range(0x00, 0x1f).filter((code) => code !== 0x09 && code !== 0x0a),
    ...range(0x7f, 0x9f),
    ...range(0x200b, 0x200f),
    ...range(0x202a, 0x202e),
    ...range(0x2060, 0x2064),
    ...range(0x2066, 0x2069),
    0xfeff,
    ...range(0xe0000, 0xe007f),
];

/**
 * Every code point the shared rule marks between two Latin letters, where no joiner or selector
 * shapes anything: each `c` for which isHiddenAt('a' + c + 'b', 1) is true, in order. The
 * surrogates, which are no character alone, and the line feed, which ends a line, are left out.
 */
export const EVERY_HIDDEN_CHARACTER: readonly number[] = Array.from({ length: 0x110000 }, (_, code) => code).filter(
    (code) => code !== 0x0a && (code < 0xd800 || code > 0xdfff) && isHiddenAt(`a${String.fromCodePoint(code)}b`, 1),
);

/** A line of at most 100 of EVERY_HIDDEN_CHARACTER: its code points, and its text, each between two Latin letters. */
export interface HiddenLine {
    /** The first and last code points on the line, as `U+0000`. */
    first: string;
    last: string;
    codes: readonly number[];
    /** `a` + character + `b` for each code point, apart by spaces. */
    text: string;
}

/**
 * EVERY_HIDDEN_CHARACTER in lines of 100, for an editor to draw one at a time: jsdom draws only
 * what the editor can see, about the first 1,400 characters, so a longer line, or more than a few
 * lines, is drawn only in part.
 */
export const EVERY_HIDDEN_LINE: readonly HiddenLine[] = Array.from({ length: Math.ceil(EVERY_HIDDEN_CHARACTER.length / 100) }, (_, line) => {
    const codes = EVERY_HIDDEN_CHARACTER.slice(line * 100, (line + 1) * 100);

    return { first: codePoint(codes[0]!), last: codePoint(codes.at(-1)!), codes, text: codes.map((code) => `a${String.fromCodePoint(code)}b`).join(' ') };
});

/** Each of HIDING_CHARACTERS between two Latin letters, one to a line, as a code or diff view draws at most 20 markers on a line, then one that counts the rest. */
export const ONE_TO_A_LINE = HIDING_CHARACTERS.map((code) => `a${String.fromCodePoint(code)}b`).join('\n');

/** Whether a code point is a tag character, which the code and diff views draw a run of as one marker. */
export const isTag = (code: number) => code >= 0xe0000 && code <= 0xe007f;
