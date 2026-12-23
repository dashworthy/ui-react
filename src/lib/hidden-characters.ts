/**
 * Characters that draw as nothing, or as a gap a screen reader does not read: every default-ignorable
 * code point (zero-width spaces and joiners, the word joiner, invisible operators such as U+2061,
 * soft hyphens, Hangul fillers, variation selectors and tag characters), every bidirectional
 * control, which can reorder the text after it, and every control character (C0, DEL and C1, NEL
 * included) except tab, line feed and carriage return. Two names that differ only by one of them
 * look or sound the same, so each is drawn as a visible mark instead. Read by code point, so a
 * character outside the Basic Multilingual Plane is one mark, not two halves.
 *
 * Spaces other than U+0020, such as the narrow no-break space French puts before "!", are left
 * alone: they draw as space, and prose uses them.
 */
const HIDDEN = /[\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u;

/**
 * The characters the rule can mark (see HIDDEN), one character long, for a view that draws its own
 * marks and adds characters of its own to them, such as a code view. Whether one in a text is drawn
 * as a mark is isHiddenAt's to say.
 */
export const HIDDEN_CHARACTER = HIDDEN;
const EMOJI = /\p{Extended_Pictographic}/u;
const EMOJI_MODIFIER = /\p{Emoji_Modifier}/u;
const LETTER = /[\p{L}\p{M}]/u;
const MARK = /\p{M}/u;
const ARABIC = /\p{Script=Arabic}/u;
/** Arabic letters, and the marks Arabic shares with other scripts, such as the fatha. */
const ARABIC_EXTENDED = /\p{Script_Extensions=Arabic}/u;
const MALAYALAM_LETTER = /(?=\p{L})\p{Script=Malayalam}/u;
const KEYCAP_BASE = /[0-9#*]/;

/**
 * The scripts whose words use a zero-width joiner or non-joiner to choose how letters join or form
 * conjuncts. A joiner is left alone only between two letters (or marks) of one of these scripts,
 * never next to Latin, Greek, Cyrillic or a common character such as a digit or punctuation.
 */
const JOINING_SCRIPTS = [
    'Arabic',
    'Syriac',
    'Nko',
    'Mongolian',
    'Devanagari',
    'Bengali',
    'Gurmukhi',
    'Gujarati',
    'Oriya',
    'Tamil',
    'Telugu',
    'Kannada',
    'Malayalam',
    'Sinhala',
    'Myanmar',
    'Khmer',
].map((script) => new RegExp(`\\p{Script=${script}}`, 'u'));

const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const VS15 = 0xfe0e;
const VS16 = 0xfe0f;
const KEYCAP = 0x20e3;
const MALAYALAM_VIRAMA = 0x0d4d;

const test = (pattern: RegExp, code: number | undefined) => code !== undefined && pattern.test(String.fromCodePoint(code));
const width = (code: number) => (code > 0xffff ? 2 : 1);

/** The code point that ends just before `index`, or undefined at the start. */
function codePointBefore(text: string, index: number): number | undefined {
    if (index === 0) {
        return undefined;
    }

    const low = text.charCodeAt(index - 1);

    if (low >= 0xdc00 && low <= 0xdfff && index >= 2) {
        const high = text.charCodeAt(index - 2);

        if (high >= 0xd800 && high <= 0xdbff) {
            return text.codePointAt(index - 2);
        }
    }

    return low;
}

/** Whether `index` comes right after an emoji: a pictograph, with any skin tone or variation selector after it. */
function afterEmoji(text: string, index: number): boolean {
    let at = index;

    for (let step = 0; step < 4; step++) {
        const before = codePointBefore(text, at);

        if (before === undefined) {
            return false;
        }

        if (before === VS15 || before === VS16 || test(EMOJI_MODIFIER, before)) {
            at -= width(before);
            continue;
        }

        return test(EMOJI, before);
    }

    return false;
}

/** Whether two code points are letters or marks of one joining script. */
function sameJoiningScript(before: number | undefined, after: number | undefined): boolean {
    if (!test(LETTER, before) || !test(LETTER, after)) {
        return false;
    }

    return JOINING_SCRIPTS.some((script) => test(script, before) && test(script, after));
}

/**
 * Whether `index` comes right after an Arabic letter with harakat (vowel marks such as a fatha, or
 * a hamza above) on it. Those marks belong to no one script, so the joining-script test misses them.
 */
function afterArabicHaraka(text: string, index: number): boolean {
    let at = index;
    let marks = 0;

    for (let step = 0; step < 8; step++) {
        const before = codePointBefore(text, at);

        if (before === undefined) {
            return false;
        }

        if (test(MARK, before)) {
            if (!test(ARABIC_EXTENDED, before)) {
                return false;
            }

            marks++;
            at -= width(before);
            continue;
        }

        return marks > 0 && test(ARABIC, before) && test(LETTER, before);
    }

    return false;
}

/**
 * Whether a joiner or selector at `index` is drawn as a mark. One that is part of an emoji, or of a
 * word in a script that needs it, is left as it is:
 * - a ZWJ or ZWNJ between two letters of one joining script, such as the Persian `می\u200Cخواهم`;
 * - a ZWJ between two emoji, such as a family, with skin tones, VS15 or VS16 between;
 * - a VS15 or VS16 right after an emoji, and a VS16 in a keycap such as `1\uFE0F\u20E3`;
 * - a Malayalam ZWJ after a virama on a Malayalam letter, at the end of a word, which draws an
 *   old-style chillu;
 * - a ZWNJ after an Arabic letter with harakat, before another letter of the Arabic script (not a
 *   tatweel, which is common to several scripts, nor another haraka).
 */
function isHidden(text: string, index: number, code: number): boolean {
    if (code === ZWJ || code === ZWNJ) {
        const before = codePointBefore(text, index);
        const after = text.codePointAt(index + 1);

        if (sameJoiningScript(before, after)) {
            return false;
        }

        if (code === ZWJ && before === MALAYALAM_VIRAMA && test(MALAYALAM_LETTER, codePointBefore(text, index - 1)) && !test(LETTER, after)) {
            return false;
        }

        if (code === ZWNJ && test(LETTER, after) && test(ARABIC, after) && afterArabicHaraka(text, index)) {
            return false;
        }

        // A zero-width joiner between two emoji makes one emoji of them, such as a family.
        return !(code === ZWJ && test(EMOJI, after) && afterEmoji(text, index));
    }

    if (code === VS15 || code === VS16) {
        const before = codePointBefore(text, index);

        if (test(EMOJI, before)) {
            return false;
        }

        return !(code === VS16 && test(KEYCAP_BASE, before) && text.codePointAt(index + 1) === KEYCAP);
    }

    return true;
}

/**
 * Whether the character at `index` of a text is one the rule draws as a mark: one of HIDDEN_CHARACTER,
 * and not a joiner or selector that shapes a word or an emoji there (see isHidden). The rule
 * markHiddenCharacters uses, for a view that draws its own marks.
 */
export function isHiddenAt(text: string, index: number): boolean {
    const code = text.codePointAt(index);

    return code !== undefined && HIDDEN.test(String.fromCodePoint(code)) && isHidden(text, index, code);
}

/** At most this many marks are drawn in one text; past it, one mark counts the hidden characters left out. */
export const MAX_MARKS = 20;

/** A text is cut to at most this many characters, the closing ellipsis included. */
export const MAX_LENGTH = 500;

/**
 * At most this many UTF-16 code units of a text are read, so a text of any length costs no more
 * than one of this length. Past them, the text is cut with "…", and a count they ended is written
 * as a lower bound, such as ⟨U+200B ×10,000+⟩.
 */
export const READ_LIMIT = 10_000;

/** A run of one hidden character: the same character, repeated, is one match. */
const HIDDEN_RUN = new RegExp(`(${HIDDEN.source})\\1*`, 'gu');

const counted = (count: number, atLeast = false) => `${count.toLocaleString('en-US')}${atLeast ? '+' : ''}`;

/** ⟨U+200B⟩ for one character, ⟨U+200B ×3⟩ for a run of it, or ⟨U+200B ×10,000+⟩ for a run the reading stopped in. */
function markOf(code: number, count: number, atLeast: boolean): string {
    const name = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;

    return count > 1 || atLeast ? `⟨${name} ×${counted(count, atLeast)}⟩` : `⟨${name}⟩`;
}

/** The first `length` UTF-16 units of a text, without the first half of a surrogate pair at the end. */
function cut(text: string, length: number): string {
    const last = text.charCodeAt(length - 1);

    return text.slice(0, last >= 0xd800 && last <= 0xdbff ? length - 1 : length);
}

/** A stretch of the text to draw: plain text, which can be cut anywhere, or a mark, drawn whole or not at all. */
type Part = { text: string; mark: boolean };

/**
 * Shows each character that draws as nothing (see HIDDEN) as a visible mark, such as ⟨U+202E⟩, so a
 * reader can tell two such names apart, and so a bidirectional control in one name cannot reorder
 * the text drawn after it. Joiners and selectors that shape a word or an emoji are left alone.
 *
 * A budget keeps the result short, and the work bounded, whatever the text holds:
 * - only the first READ_LIMIT (10,000) code units are read, never half of a surrogate pair. A text
 *   longer than that is cut there with "…", as if it ended there, so two texts that differ only past
 *   it give the same result. A count that the limit stopped is written as a lower bound, with "+";
 * - a run of one character is one mark with a count, such as ⟨U+200B ×9,000⟩;
 * - at most MAX_MARKS (20) marks are drawn. Where the next would be, one mark such as
 *   ⟨5 more hidden⟩ counts the hidden characters read after it: those up to the end of what is
 *   read, or, once the plain text passes MAX_LENGTH, up to and including the first run after that;
 * - the result is cut to at most MAX_LENGTH (500) characters, ending in "…", and never inside a mark
 *   or a character.
 * The reading stops once the plain text and marks pass MAX_LENGTH, or at READ_LIMIT, whichever
 * comes first.
 */
export function markHiddenCharacters(text: string): string {
    // What is read: at most READ_LIMIT code units, ending before a high surrogate whose pair is past them.
    const readable = text.length > READ_LIMIT ? cut(text, READ_LIMIT) : text;
    const stopped = readable.length < text.length;
    const pattern = new RegExp(HIDDEN_RUN);
    const parts: Part[] = [];
    let length = 0;
    let marks = 0;
    let more: Part | undefined;
    let left = 0;
    let last = 0;
    let found: RegExpExecArray | null = null;
    const add = (part: Part) => {
        parts.push(part);
        length += part.text.length;
    };

    while (length <= MAX_LENGTH && (found = pattern.exec(readable))) {
        const code = found[1].codePointAt(0)!;
        const step = found[1].length;
        const end = found.index + found[0].length;
        // A character left as it is, such as the joiner in an emoji, starts the run at most: no rule
        // leaves alone a copy of it right after it.
        const start = isHidden(readable, found.index, code) ? found.index : found.index + step;

        if (start > last) {
            add({ text: readable.slice(last, start), mark: false });
        }

        last = end;

        if (start === end) {
            continue;
        }

        if (marks < MAX_MARKS) {
            add({ text: markOf(code, (end - start) / step, stopped && end === readable.length), mark: true });
            marks++;
            continue;
        }

        if (!more) {
            more = { text: '', mark: true };
            parts.push(more);
        }

        left += (end - start) / step;
    }

    // Whether the reading reached the end of what is read, rather than stopping at MAX_LENGTH.
    const readToEnd = found === null;

    if (length <= MAX_LENGTH && last < readable.length) {
        add({ text: readable.slice(last), mark: false });
    }

    if (more) {
        more.text = `⟨${counted(left, stopped && readToEnd)} more hidden⟩`;
        length += more.text.length;
    }

    if (length <= MAX_LENGTH && !stopped) {
        return parts.map((part) => part.text).join('');
    }

    const room = MAX_LENGTH - 1;
    let shown = '';

    for (const part of parts) {
        if (shown.length + part.text.length > room) {
            shown += part.mark ? '' : cut(part.text, room - shown.length);
            break;
        }

        shown += part.text;
    }

    return `${shown}…`;
}
