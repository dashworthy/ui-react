/**
 * Characters that change how text reads without showing themselves: bidirectional controls, which
 * can reorder what follows them (so a changed `run:` line can look like another); zero-width,
 * default-ignorable and control characters, which draw as nothing (tag characters can spell a
 * whole instruction that no one sees); a lone carriage return, which YAML reads as a line break;
 * the line and paragraph separators and NEL, where some YAML parsers break a line too; and spaces
 * other than the plain one, which look like it but are not one to YAML or a shell (so a `#` after
 * one does not start a comment). The code and diff views draw each as a labelled marker instead.
 *
 * The set comes from Unicode properties, not a list: every default-ignorable code point, control
 * character (except tab and line feed), line or paragraph separator, space separator other than
 * U+0020, and interlinear annotation character, and the Braille pattern blank, which draws as a
 * space. A carriage return counts only when no line feed follows it.
 */
const CANDIDATES = /[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Zl}\p{Zp}\u{FFF9}-\u{FFFB}\u{2800}]|(?! )\p{Zs}/gu;

/** A run of spaces and tabs at least this many columns wide, with text after it on its line, is drawn as one marker. */
export const MIN_WHITESPACE_COLUMNS = 40;

/** The views draw a tab to the next multiple of this many columns (`tab-size: 4`). */
export const TAB_SIZE = 4;

/**
 * A combining mark that draws on the blank before it and takes no column, such as U+0301. A run of
 * whitespace takes it in, so a mark every 39 spaces can't split a wide run into narrow ones. A hidden
 * mark, such as a variation selector, is not taken in: it is marked on its own.
 */
const BLANK_MARK = '(?:(?!\\p{Default_Ignorable_Code_Point})\\p{M})';

/**
 * A run of spaces and tabs, with the marks on them, that may be MIN_WHITESPACE_COLUMNS wide: at least
 * 10 blanks (a tab is at most 4 columns), from the run's own start (its first blank has no blank
 * before it, marks between them aside, so a long run is tried once and the search stays linear), with
 * text after it on its line. Indentation counts; whitespace at the end of a line does not, as nothing
 * after it can be pushed out of view.
 */
const BLANKS = `[ \\t](?<![ \\t]${BLANK_MARK}*[ \\t])${BLANK_MARK}*(?:[ \\t]${BLANK_MARK}*){${Math.ceil(MIN_WHITESPACE_COLUMNS / TAB_SIZE) - 1},}(?=[^ \\t\\r\\n])(?!${BLANK_MARK})`;

/** What the views draw as markers: the hidden characters, and runs of whitespace that may be wide enough. Blanks come first, as a tab is also a candidate. */
const MARKED = new RegExp(`${BLANKS}|${CANDIDATES.source}`, 'gu');
const EMOJI = /\p{Extended_Pictographic}/u;
const EMOJI_MODIFIER = /\p{Emoji_Modifier}/u;
const LETTER = /[\p{L}\p{M}]/u;
const MARK = /\p{M}/u;
const ARABIC = /\p{Script=Arabic}/u;
const ARABIC_EXTENDED = /\p{Script_Extensions=Arabic}/u;
const MALAYALAM = /\p{Script=Malayalam}/u;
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

const SPACE = 0x20;
const TAB = 0x09;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const VS15 = 0xfe0e;
const VS16 = 0xfe0f;
const KEYCAP = 0x20e3;
const MALAYALAM_VIRAMA = 0x0d4d;
const TAGS_START = 0xe0000;
const TAGS_END = 0xe007f;

/** Names for the characters a reader is most likely to meet; any other is labelled by its code point. */
const NAMES = new Map<number, string>([
    [0x0000, 'null'],
    [0x000d, 'carriage return'],
    [0x0085, 'next line'],
    [0x00a0, 'no-break space'],
    [0x00ad, 'soft hyphen'],
    [0x034f, 'combining grapheme joiner'],
    [0x061c, 'Arabic letter mark'],
    [0x115f, 'Hangul choseong filler'],
    [0x1160, 'Hangul jungseong filler'],
    [0x1680, 'Ogham space mark'],
    [0x17b4, 'Khmer vowel inherent aq'],
    [0x17b5, 'Khmer vowel inherent aa'],
    [0x180b, 'Mongolian free variation selector one'],
    [0x180c, 'Mongolian free variation selector two'],
    [0x180d, 'Mongolian free variation selector three'],
    [0x180e, 'Mongolian vowel separator'],
    [0x180f, 'Mongolian free variation selector four'],
    [0x2000, 'en quad'],
    [0x2001, 'em quad'],
    [0x2002, 'en space'],
    [0x2003, 'em space'],
    [0x2004, 'three-per-em space'],
    [0x2005, 'four-per-em space'],
    [0x2006, 'six-per-em space'],
    [0x2007, 'figure space'],
    [0x2008, 'punctuation space'],
    [0x2009, 'thin space'],
    [0x200a, 'hair space'],
    [0x200b, 'zero width space'],
    [0x200c, 'zero width non-joiner'],
    [0x200d, 'zero width joiner'],
    [0x200e, 'left-to-right mark'],
    [0x200f, 'right-to-left mark'],
    [0x2028, 'line separator'],
    [0x2029, 'paragraph separator'],
    [0x202a, 'left-to-right embedding'],
    [0x202b, 'right-to-left embedding'],
    [0x202c, 'pop directional formatting'],
    [0x202d, 'left-to-right override'],
    [0x202e, 'right-to-left override'],
    [0x202f, 'narrow no-break space'],
    [0x205f, 'medium mathematical space'],
    [0x2060, 'word joiner'],
    [0x2061, 'function application'],
    [0x2062, 'invisible times'],
    [0x2063, 'invisible separator'],
    [0x2064, 'invisible plus'],
    [0x2066, 'left-to-right isolate'],
    [0x2067, 'right-to-left isolate'],
    [0x2068, 'first strong isolate'],
    [0x2069, 'pop directional isolate'],
    [0x206a, 'inhibit symmetric swapping'],
    [0x206b, 'activate symmetric swapping'],
    [0x206c, 'inhibit Arabic form shaping'],
    [0x206d, 'activate Arabic form shaping'],
    [0x206e, 'national digit shapes'],
    [0x206f, 'nominal digit shapes'],
    [0x2800, 'Braille pattern blank'],
    [0x3000, 'ideographic space'],
    [0x3164, 'Hangul filler'],
    [0xfeff, 'zero width no-break space'],
    [0xffa0, 'halfwidth Hangul filler'],
    [0xfff9, 'interlinear annotation anchor'],
    [0xfffa, 'interlinear annotation separator'],
    [0xfffb, 'interlinear annotation terminator'],
]);

function nameOf(code: number): string | undefined {
    if (code >= 0xfe00 && code <= 0xfe0f) {
        return `variation selector-${code - 0xfe00 + 1}`;
    }

    if (code >= 0xe0100 && code <= 0xe01ef) {
        return `variation selector-${code - 0xe0100 + 17}`;
    }

    return NAMES.get(code) ?? (code < 0x20 || (code >= 0x7f && code <= 0x9f) ? 'control character' : undefined);
}

/**
 * At most this many runs of hidden characters are drawn on one line; past it, one marker counts the
 * rest. A run of tag characters, of whitespace, or a lone CR gets its own, up to MAX_RUNS_PER_LINE.
 */
export const MAX_MARKERS_PER_LINE = 20;

/**
 * At most this many runs are drawn on one line, or in one label or message, tag characters and
 * whitespace included. Past it, one marker spells the rest of its tag characters, and one counts the
 * rest of its hidden characters and whitespace. So a line draws at most this many pieces of plain
 * text past a budget, and a browser lays out even a megabyte line quickly.
 */
export const MAX_RUNS_PER_LINE = 200;

/** At most this many markers are drawn in one view; past it, the rest are drawn as plain text. */
export const MAX_MARKERS_PER_VIEW = 2000;

/** At most this many markers are drawn in one label or message; past it, the rest are drawn as plain text. */
export const MAX_MARKERS_PER_TEXT = 20;

/** How much of the text a run of tag characters spells its marker shows, before it is cut short. */
const MAX_SPELLED = 60;

/** How much of that text a marker's screen-reader text, and its plain text past a budget, hold before they count the rest. */
const MAX_NAMED = 200;

/**
 * What a marker stands for: a run of one hidden character, a run of tag characters and the whole
 * text they spell (or, past MAX_RUNS_PER_LINE, every tag character from there on, in `runs` runs),
 * the hidden characters past a line's cap, or a run of whitespace wide enough to push the rest of a
 * line out of view.
 */
export type HiddenMarker =
    | { kind: 'character'; code: string; name: string | undefined; count: number }
    | { kind: 'tags'; count: number; spells: string; runs?: number }
    | { kind: 'more'; count: number }
    | { kind: 'whitespace'; columns: number };

/** A stretch of text: plain text, or a run drawn as a marker, or past a budget as the marker's plain text (`asText`). */
export type TextPart = { text: string; marker?: HiddenMarker; asText?: true };

/**
 * A run of hidden characters at [start, end) of a text. It is drawn as its marker, or as the
 * marker's plain text when `asText` (past a budget). One with no marker is past the line's cap, and
 * its characters are left out (the marker before it counts them). `plain` is drawn where a left-out
 * run was, after its marker if it has one: a space for whitespace, and a line break for a line
 * separator, so the words on either side stay apart.
 */
export type HiddenRun = { start: number; end: number; marker?: HiddenMarker; asText?: true; plain?: string };

/** The [start, end) offsets of the YAML keys in a line, in order: a joiner in a key is always marked. */
export type KeyRanges = readonly (readonly [number, number])[];

export type HiddenRunOptions = {
    /** How many runs may be drawn as markers; the rest are drawn as plain text. Defaults to no limit. */
    budget?: number;
    /** The keys in the text, so a joiner inside one is marked whatever its script. */
    keys?: KeyRanges;
};

const codeOf = (code: number) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
const isMark = (code: number) => code >= 0x300 && MARK.test(String.fromCodePoint(code));

/**
 * The column after `text`, drawn from `column` as the views draw code: a tab to the next tab stop, a
 * combining mark at no column, a line break back to column 0, and any other character at one.
 * `widest` answers the widest column reached, past a line break too.
 */
export function columnsAfter(text: string, column = 0): { column: number; widest: number } {
    let widest = column;

    for (let at = 0; at < text.length; at++) {
        const unit = text.charCodeAt(at);

        if (unit === LINE_FEED || unit === CARRIAGE_RETURN) {
            column = 0;
        } else if (unit === TAB) {
            column += TAB_SIZE - (column % TAB_SIZE);
        } else if ((unit < 0xdc00 || unit > 0xdfff) && !(unit >= 0x300 && isMark(text.codePointAt(at)!))) {
            column++;
        }

        widest = Math.max(widest, column);
    }

    return { column, widest };
}
const isTag = (code: number) => code >= TAGS_START && code <= TAGS_END;
const test = (pattern: RegExp, code: number | undefined) => code !== undefined && pattern.test(String.fromCodePoint(code));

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
            at -= before > 0xffff ? 2 : 1;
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

/** Whether `index` comes right after an Arabic letter and one or more of its harakat (or other marks of the script, such as a hamza above). */
function afterArabicHaraka(text: string, index: number): boolean {
    let at = index;
    let marks = 0;

    for (let step = 0; step < 4; step++) {
        const before = codePointBefore(text, at);

        if (test(MARK, before) && test(ARABIC_EXTENDED, before)) {
            marks++;
            at -= before! > 0xffff ? 2 : 1;
            continue;
        }

        return marks > 0 && test(LETTER, before) && test(ARABIC, before);
    }

    return false;
}

/**
 * Whether a candidate character at `index` is drawn as a marker. Joiners and variation selectors
 * that are part of an emoji, or of a word in a script that needs them, are left as they are; a
 * joiner inside a YAML key (`inKey`) never is, as a key is an identifier and a joiner changes it.
 */
function isHidden(text: string, index: number, code: number, inKey: (index: number) => boolean): boolean {
    if (code === TAB || code === LINE_FEED) {
        return false;
    }

    if (code === CARRIAGE_RETURN) {
        return text.charCodeAt(index + 1) !== LINE_FEED;
    }

    if (code === ZWJ || code === ZWNJ) {
        if (inKey(index)) {
            return true;
        }

        const before = codePointBefore(text, index);
        const after = text.codePointAt(index + 1);

        if (sameJoiningScript(before, after)) {
            return false;
        }

        // An old-style Malayalam chillu: a consonant, a virama and a joiner at the end of a word.
        if (code === ZWJ && before === MALAYALAM_VIRAMA && test(MALAYALAM, codePointBefore(text, index - 1)) && !test(LETTER, after)) {
            return false;
        }

        // A non-joiner after an Arabic letter and its haraka keeps the next letter from joining it.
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

/** The whole of the ASCII a run of tag characters spells. */
function spelled(text: string, start: number, end: number): string {
    let out = '';

    for (let at = start; at < end; at += 2) {
        const code = text.codePointAt(at)! - TAGS_START;

        if (code >= 0x20 && code <= 0x7e) {
            out += String.fromCharCode(code);
        }
    }

    return out;
}

/** A run as found, before any cap or budget: its place and its marker. */
type FoundRun = { start: number; end: number; marker: HiddenMarker };

/** Whether a key range holds `index`, for indexes asked in order: linear in the text and its keys together. */
function keyChecker(keys: KeyRanges | undefined): (index: number) => boolean {
    if (!keys || keys.length === 0) {
        return () => false;
    }

    let at = 0;

    return (index) => {
        while (at < keys.length && keys[at][1] <= index) {
            at++;
        }

        return at < keys.length && keys[at][0] <= index;
    };
}

/**
 * The runs of a text, in order, as found: one hidden character repeated, tag characters in a row, or
 * a run of spaces and tabs at least MIN_WHITESPACE_COLUMNS wide, counted to tab stops from the start
 * of its line. Linear in the text's length, and lazy, so the first run costs only the text before it.
 */
function* findRuns(text: string, keys?: KeyRanges): Generator<FoundRun> {
    const inKey = keyChecker(keys);
    let open: { start: number; end: number; code: number; count: number } | undefined;
    // The column at `columnAt`, moved forward only, so columns cost one pass over the text in all.
    let columnAt = 0;
    let column = 0;
    const columnOf = (index: number) => {
        for (; columnAt < index; columnAt++) {
            const unit = text.charCodeAt(columnAt);

            if (unit === LINE_FEED || unit === CARRIAGE_RETURN) {
                column = 0;
            } else if (unit === TAB) {
                column += TAB_SIZE - (column % TAB_SIZE);
            } else if ((unit < 0xdc00 || unit > 0xdfff) && !(unit >= 0x300 && isMark(text.codePointAt(columnAt)!))) {
                column++;
            }
        }

        return column;
    };
    const close = (): FoundRun => {
        const { start, end, code, count } = open!;
        open = undefined;

        return {
            start,
            end,
            marker: isTag(code) ? { kind: 'tags', count, spells: spelled(text, start, end) } : { kind: 'character', code: codeOf(code), name: nameOf(code), count },
        };
    };

    for (const found of text.matchAll(MARKED)) {
        const index = found.index;
        const match = found[0];
        const code = match.codePointAt(0)!;
        const end = index + match.length;

        if (code === SPACE || (code === TAB && match.length > 1)) {
            const first = columnOf(index);
            // Only spaces are a column each; tabs go to their stops, and marks take none.
            const columns = /[^ ]/.test(match) ? columnOf(end) - first : match.length;

            if (columns >= MIN_WHITESPACE_COLUMNS) {
                if (open) {
                    yield close();
                }

                yield { start: index, end, marker: { kind: 'whitespace', columns } };
            }

            continue;
        }

        if (!isHidden(text, index, code, inKey)) {
            continue;
        }

        if (open && open.end === index && (open.code === code || (isTag(open.code) && isTag(code)))) {
            open.end = end;
            open.count++;
            continue;
        }

        if (open) {
            yield close();
        }

        open = { start: index, end, code, count: 1 };
    }

    if (open) {
        yield close();
    }
}

/** The characters some YAML parsers read as a line break: NEL, the line separator and the paragraph separator. */
const LINE_SEPARATORS = new Set(['U+0085', 'U+2028', 'U+2029']);

/** Whether a run always gets a marker of its own, past a line's cap: tag characters, whitespace, or a lone CR at the end of a line. */
const ownMarker = (marker: HiddenMarker) => marker.kind !== 'character' || marker.code === 'U+000D';

/**
 * The runs of hidden characters in a text, in order: one character repeated, tag characters in a
 * row, or a run of whitespace wide enough to push the text after it out of view. The first
 * MAX_MARKERS_PER_LINE runs are drawn; the next gets a marker that counts every hidden character
 * from there on, and the rest get none. A run of tag characters (which spells text), of whitespace,
 * or a lone CR is drawn too, so what it hides can be read, up to MAX_RUNS_PER_LINE runs in all.
 * Past those, the first tag run gets a marker that spells every tag character from there on, and
 * whitespace is left out and counted, so the text after it stays in view, and drawn as one space, so
 * the words around it stay apart. A line separator left out is drawn as a line break. A drawn run is
 * a marker while the `budget` lasts, and plain text after it (`asText`). Linear in the text's length.
 */
export function hiddenRuns(text: string, { budget = Infinity, keys }: HiddenRunOptions = {}): HiddenRun[] {
    const runs: HiddenRun[] = [];
    let left = budget;
    let drawn = 0;
    let past = 0;
    let more: HiddenRun | undefined;
    let rest: { run: HiddenRun; count: number; spells: string[]; runs: number } | undefined;
    const spend = (run: HiddenRun) => {
        if (left > 0) {
            left--;
        } else {
            run.asText = true;
        }
    };

    for (const { start, end, marker } of findRuns(text, keys)) {
        if (drawn < MAX_RUNS_PER_LINE && (drawn < MAX_MARKERS_PER_LINE || ownMarker(marker))) {
            const run: HiddenRun = { start, end, marker };
            spend(run);
            runs.push(run);
            drawn++;
            continue;
        }

        const run: HiddenRun = { start, end };
        runs.push(run);

        // Left out, whitespace still parts the words around it, and a line separator still breaks the line.
        if (marker.kind === 'whitespace') {
            run.plain = ' ';
        } else if (marker.kind === 'character' && LINE_SEPARATORS.has(marker.code)) {
            run.plain = '\n';
        }

        if (marker.kind === 'tags' && drawn >= MAX_RUNS_PER_LINE) {
            if (!rest) {
                rest = { run, count: 0, spells: [], runs: 0 };
                spend(run);
            }

            rest.count += marker.count;
            rest.spells.push(marker.spells);
            rest.runs++;
            continue;
        }

        if (!more) {
            more = run;
            spend(more);
        }

        past += marker.kind === 'character' ? marker.count : marker.kind === 'whitespace' ? end - start : 0;
    }

    if (more) {
        more.marker = { kind: 'more', count: past };
    }

    if (rest) {
        rest.run.marker = { kind: 'tags', count: rest.count, spells: rest.spells.join(''), runs: rest.runs };
    }

    return runs;
}

/** How a view's markers are spent: how many each line may draw, and how many runs are drawn as plain text past the budget. */
export type MarkerPlan = {
    /** For each line, in order, how many of its runs may be drawn as markers. */
    budgets: number[];
    /** How many runs are drawn as plain text, as the view is past its budget. */
    asText: number;
    /** The first of those runs, for the warning. */
    sample?: HiddenMarker;
};

/**
 * Plans the markers of the lines a view draws, in order: each line draws its runs as markers while
 * the view's `max` lasts, and as plain text after it. So a view draws at most `max` markers, however
 * many lines it has. `each` caps one text's share, such as a message's 20. `weight` is how many times
 * a line is drawn, such as twice for an unchanged line side by side, and `keys` gives each line's YAML keys.
 */
export function planMarkers(
    lines: readonly string[],
    {
        weight = () => 1,
        max = MAX_MARKERS_PER_VIEW,
        each = Infinity,
        keys,
    }: { weight?: (index: number) => number; max?: number; each?: number; keys?: (index: number) => KeyRanges | undefined } = {},
): MarkerPlan {
    const plan: MarkerPlan = { budgets: [], asText: 0 };
    let left = max;

    lines.forEach((text, index) => {
        const times = Math.max(1, weight(index));
        const budget = Math.min(each, Math.floor(left / times));
        let drawn = 0;
        plan.budgets.push(budget);

        for (const run of hiddenRuns(text, { budget, keys: keys?.(index) })) {
            if (run.asText) {
                plan.asText++;
                plan.sample ??= run.marker;
            } else if (run.marker) {
                drawn++;
            }
        }

        left -= drawn * times;
    });

    return plan;
}

/** Whether a text has a character (or a run of whitespace) the views draw as a marker. A joiner inside one of `keys` is always one. */
export function hasHiddenCharacters(text: string, keys?: KeyRanges): boolean {
    return firstHiddenMarker(text, keys) !== undefined;
}

/** The marker for a text's first run, for the views' warning, or undefined: its real count, and the start of what tag characters spell. */
export function firstHiddenMarker(text: string, keys?: KeyRanges): HiddenMarker | undefined {
    for (const run of findRuns(text, keys)) {
        return run.marker;
    }

    return undefined;
}

/**
 * Splits a text into plain stretches and markers, in order. Past MAX_MARKERS_PER_LINE, the hidden
 * characters are left out of the plain stretches and counted by one marker (whitespace leaves a
 * space, and a line separator a line break). Past `budget`, a part keeps its marker and is drawn as
 * its plain text (`asText`).
 */
export function splitHidden(text: string, options: HiddenRunOptions = {}): TextPart[] {
    const parts: TextPart[] = [];
    let plain = '';
    let last = 0;

    for (const run of hiddenRuns(text, options)) {
        plain += text.slice(last, run.start);
        last = run.end;

        if (run.marker) {
            if (plain !== '') {
                parts.push({ text: plain });
                plain = '';
            }

            parts.push(run.asText ? { text: text.slice(run.start, run.end), marker: run.marker, asText: true } : { text: text.slice(run.start, run.end), marker: run.marker });
        }

        plain += run.plain ?? '';
    }

    plain += text.slice(last);

    if (plain !== '') {
        parts.push({ text: plain });
    }

    return parts;
}

const counted = (count: number) => count.toLocaleString('en-US');

/** For a marker that spells every tag character past a line's runs, where they are: “ in 3 runs from here on”. */
export function fromHereOn(marker: Extract<HiddenMarker, { kind: 'tags' }>): string {
    return marker.runs ? ` in ${counted(marker.runs)} runs from here on` : '';
}

/** The first `most` characters of a text a run of tag characters spells, in quotes, then how many more there are. */
function quoted(spells: string, most: number): string {
    return spells.length > most ? `“${spells.slice(0, most)}” and ${counted(spells.length - most)} more` : `“${spells}”`;
}

/** What a marker shows: ⟨U+200B⟩, ⟨U+200B ×3⟩, ⟨tags (36) “…”⟩, ⟨tags (36, in 3 runs) “…”⟩, ⟨+5 more⟩ or ⟨300 columns of whitespace⟩. */
export function markerText(marker: HiddenMarker): string {
    if (marker.kind === 'whitespace') {
        return `⟨${counted(marker.columns)} columns of whitespace⟩`;
    }

    if (marker.kind === 'tags') {
        const shown = marker.spells.length > MAX_SPELLED ? `${marker.spells.slice(0, MAX_SPELLED)}…` : marker.spells;

        return `⟨tags (${counted(marker.count)}${marker.runs ? `, in ${counted(marker.runs)} runs` : ''}) “${shown}”⟩`;
    }

    if (marker.kind === 'more') {
        return `⟨+${counted(marker.count)} more⟩`;
    }

    return marker.count > 1 ? `⟨${marker.code} ×${counted(marker.count)}⟩` : `⟨${marker.code}⟩`;
}

/**
 * What a run past a budget is drawn as, in plain text: the whole text a run of tag characters spells,
 * as ⟨tags: …⟩, so two payloads that differ anywhere draw differently (it is ASCII, at most half the
 * run's length, and one text with one font, so even a long one lays out quickly); any other run as its
 * marker reads, such as ⟨U+200B ×3⟩.
 */
export function markerPlainText(marker: HiddenMarker): string {
    if (marker.kind !== 'tags') {
        return markerText(marker);
    }

    return `⟨tags${marker.runs ? ` in ${counted(marker.runs)} runs` : ''}: ${marker.spells}⟩`;
}

/** A marker's tooltip, which names what it stands for. */
export function markerTitle(marker: HiddenMarker): string {
    if (marker.kind === 'whitespace') {
        return `${counted(marker.columns)} columns of spaces and tabs in a row, drawn as one marker so the text after them stays in view`;
    }

    if (marker.kind === 'tags') {
        return `${counted(marker.count)} tag characters${fromHereOn(marker)}, which draw as nothing and spell ${quoted(marker.spells, MAX_NAMED)}`;
    }

    if (marker.kind === 'more') {
        return `${counted(marker.count)} more hidden characters or spaces on this line, not shown one by one`;
    }

    const named = marker.name ? `${marker.code} ${marker.name}` : `${marker.code}, a hidden character`;

    return marker.count > 1 ? `${named}, ${counted(marker.count)} times` : named;
}

/** What a screen reader hears for a marker. */
export function markerSpoken(marker: HiddenMarker): string {
    if (marker.kind === 'whitespace') {
        return `${counted(marker.columns)} columns of whitespace`;
    }

    if (marker.kind === 'tags') {
        return `${counted(marker.count)} hidden tag characters${fromHereOn(marker)}, spelling ${quoted(marker.spells, MAX_NAMED)}`;
    }

    if (marker.kind === 'more') {
        return `${counted(marker.count)} more hidden characters`;
    }

    const named = marker.name ? `hidden character ${marker.code}, ${marker.name}` : `hidden character ${marker.code}`;

    return marker.count > 1 ? `${named}, ${counted(marker.count)} times` : named;
}
