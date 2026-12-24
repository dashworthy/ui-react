/*
 * For tests: the characters that can hide text, or change the order it
 * reads in, that every view of a prompt or a worker's instructions must show
 * as a mark. Test-only: no entry imports it.
 */

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, step) => from + step);

/**
 * The zero-width and bidirectional characters (U+200B to U+200F, U+202A to
 * U+202E, U+2060 to U+2064, U+2066 to U+2069 and U+FEFF), the tag
 * characters (U+E0000 to U+E007F), and the C0 and C1 controls (DEL
 * included) but tab and line feed, in order.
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

/** Each of HIDING_CHARACTERS between two Latin letters, where no joiner shapes anything: `a` + character + `b`, apart by spaces. */
export const BETWEEN_LETTERS = HIDING_CHARACTERS.map((code) => `a${String.fromCodePoint(code)}b`).join(' ');

/** The same, one to a line, as a code or diff view draws at most 20 markers on a line, then one that counts the rest. */
export const ONE_TO_A_LINE = HIDING_CHARACTERS.map((code) => `a${String.fromCodePoint(code)}b`).join('\n');

/** A code point as the views name it: `U+202E`, `U+E0041`. */
export const codePoint = (code: number) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;

/** Whether a code point is a tag character, which the code and diff views draw a run of as one marker. */
export const isTag = (code: number) => code >= 0xe0000 && code <= 0xe007f;
