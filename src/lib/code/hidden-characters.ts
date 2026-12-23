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
/** A run of at least this many spaces inside a line is drawn as one marker. */
export const MIN_SPACE_RUN = 40;

/**
 * What the views draw as markers: the hidden characters, and a run of spaces inside a line (after
 * a character that is not a space, and before one), which can push the rest of a line out of view.
 * Indentation and trailing spaces are never such a run.
 */
const MARKED = new RegExp(`${CANDIDATES.source}|(?<=\\S) {${MIN_SPACE_RUN},}(?=\\S)`, 'gu');
const EMOJI = /\p{Extended_Pictographic}/u;
const EMOJI_MODIFIER = /\p{Emoji_Modifier}/u;
const LETTER = /[\p{L}\p{M}]/u;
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

/** At most this many markers are drawn on one line; past it, one marker counts the rest. */
export const MAX_MARKERS_PER_LINE = 20;

/** At most this many markers are drawn in one view; past it, each line gets one marker that counts its hidden characters. */
export const MAX_MARKERS_PER_VIEW = 2000;

/** How much of the text a run of tag characters spells its marker shows, before it is cut short. */
const MAX_SPELLED = 60;

/** How much of that text a marker's title and screen-reader text hold, before they count the rest. */
const MAX_NAMED = 200;

/**
 * What a marker stands for: a run of one hidden character, a run of tag characters and the whole
 * text they spell, the hidden characters past a line's cap, a run of spaces inside a line, or all
 * the hidden characters and runs of spaces of a line past the view's cap.
 */
export type HiddenMarker =
    | { kind: 'character'; code: string; name: string | undefined; count: number }
    | { kind: 'tags'; count: number; spells: string }
    | { kind: 'more'; count: number }
    | { kind: 'spaces'; count: number }
    | { kind: 'summary'; hidden: number; spaces: number };

/** A stretch of text: plain text, or a run of hidden characters drawn as one marker. */
export type TextPart = { text: string; marker?: HiddenMarker };

/**
 * A run of hidden characters at [start, end) of a text. It is drawn as its marker; one with no
 * marker is past the line's cap, and its characters are left out (the marker before it counts them).
 */
export type HiddenRun = { start: number; end: number; marker?: HiddenMarker };

const codeOf = (code: number) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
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

/**
 * Whether a candidate character at `index` is drawn as a marker. Joiners and variation selectors
 * that are part of an emoji, or of a word in a script that needs them, are left as they are.
 */
function isHidden(text: string, index: number, code: number): boolean {
    if (code === TAB || code === LINE_FEED) {
        return false;
    }

    if (code === CARRIAGE_RETURN) {
        return text.charCodeAt(index + 1) !== LINE_FEED;
    }

    if (code === ZWJ || code === ZWNJ) {
        const after = text.codePointAt(index + 1);

        if (sameJoiningScript(codePointBefore(text, index), after)) {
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

/**
 * The runs of hidden characters in a text, in order. A run is one character repeated, tag
 * characters in a row, or a run of spaces inside a line. The first `maxMarkers` runs each get a
 * marker; the next gets a marker that counts every hidden character from there on, and the rest
 * get none. A run of tag characters, which spells text, and a run of spaces, which can push text
 * out of view, always get their own marker, so what they hide can always be read. With
 * `summarize` (a line past the view's cap), the first run gets one marker that counts every
 * hidden character and space in the runs, and the rest get none. Linear in the text's length.
 */
export function hiddenRuns(text: string, maxMarkers = MAX_MARKERS_PER_LINE, summarize = false): HiddenRun[] {
    const runs: HiddenRun[] = [];
    let open: { start: number; end: number; code: number; count: number } | undefined;
    let drawn = 0;
    let past = 0;
    let spaces = 0;
    let more: HiddenRun | undefined;
    const close = () => {
        if (!open) {
            return;
        }

        const { start, end, code, count } = open;
        open = undefined;

        if (!summarize && (drawn < maxMarkers || isTag(code))) {
            const marker: HiddenMarker = isTag(code)
                ? { kind: 'tags', count, spells: spelled(text, start, end) }
                : { kind: 'character', code: codeOf(code), name: nameOf(code), count };
            runs.push({ start, end, marker });
            drawn++;

            return;
        }

        const run: HiddenRun = { start, end };
        past += count;
        more ??= run;
        runs.push(run);
    };

    for (const found of text.matchAll(MARKED)) {
        const index = found.index;
        const code = found[0].codePointAt(0)!;
        const end = index + found[0].length;

        if (code === SPACE) {
            close();
            runs.push(summarize ? { start: index, end } : { start: index, end, marker: { kind: 'spaces', count: end - index } });
            spaces += end - index;
            drawn++;
            continue;
        }

        if (!isHidden(text, index, code)) {
            continue;
        }

        if (open && open.end === index && (open.code === code || (isTag(open.code) && isTag(code)))) {
            open.end = end;
            open.count++;
            continue;
        }

        close();
        open = { start: index, end, code, count: 1 };
    }

    close();

    if (summarize && runs.length > 0) {
        runs[0].marker = { kind: 'summary', hidden: past, spaces };
    } else if (more) {
        more.marker = { kind: 'more', count: past };
    }

    return runs;
}

/** Which lines of a view are past its cap on markers, and the hidden characters on them. */
export type MarkerPlan = {
    /** The indexes of the lines drawn with one marker each, as the view is past its cap. */
    summarized: Set<number>;
    /** How many hidden characters those lines hold, not counting their spaces. */
    hidden: number;
    /** How many of those lines hold hidden characters, not only runs of spaces. */
    lines: number;
};

/**
 * Plans the markers of a view's lines, in order: each line is drawn in full, a marker for each run,
 * until the next would take the view past `max` markers. From that line on, each line with hidden
 * characters or runs of spaces is summarized: one marker counts them. So a view draws at most `max`
 * markers in full and one more for each line. `weight` is how many times a line is drawn, such as
 * twice for an unchanged line in a side by side diff.
 */
export function planMarkers(lines: readonly string[], weight: (index: number) => number = () => 1, max = MAX_MARKERS_PER_VIEW): MarkerPlan {
    const plan: MarkerPlan = { summarized: new Set(), hidden: 0, lines: 0 };
    let used = 0;
    let past = false;

    lines.forEach((text, index) => {
        if (!past) {
            let drawn = 0;

            for (const run of hiddenRuns(text)) {
                drawn += run.marker ? 1 : 0;
            }

            if (used + drawn * weight(index) <= max) {
                used += drawn * weight(index);

                return;
            }

            past = true;
        }

        const summary = hiddenRuns(text, MAX_MARKERS_PER_LINE, true)[0]?.marker;

        if (summary?.kind === 'summary') {
            plan.summarized.add(index);
            plan.hidden += summary.hidden;
            plan.lines += summary.hidden > 0 ? 1 : 0;
        }
    });

    return plan;
}

/** Whether a text has a character the views draw as a marker. */
export function hasHiddenCharacters(text: string): boolean {
    return firstHiddenMarker(text) !== undefined;
}

/** The marker for a text's first hidden character, for the views' warning, or undefined. */
export function firstHiddenMarker(text: string): HiddenMarker | undefined {
    for (const found of text.matchAll(CANDIDATES)) {
        const code = found[0].codePointAt(0)!;

        if (isHidden(text, found.index, code)) {
            return isTag(code) ? { kind: 'tags', count: 1, spells: spelled(text, found.index, found.index + 2) } : { kind: 'character', code: codeOf(code), name: nameOf(code), count: 1 };
        }
    }

    return undefined;
}

/**
 * Splits a text into plain stretches and markers, in order. Past `maxMarkers`, the hidden
 * characters are left out of the plain stretches and counted by one last marker. With `summarize`,
 * one marker counts them all.
 */
export function splitHidden(text: string, maxMarkers = MAX_MARKERS_PER_LINE, summarize = false): TextPart[] {
    const parts: TextPart[] = [];
    let plain = '';
    let last = 0;

    for (const run of hiddenRuns(text, maxMarkers, summarize)) {
        plain += text.slice(last, run.start);
        last = run.end;

        if (run.marker) {
            if (plain !== '') {
                parts.push({ text: plain });
                plain = '';
            }

            parts.push({ text: text.slice(run.start, run.end), marker: run.marker });
        }
    }

    plain += text.slice(last);

    if (plain !== '') {
        parts.push({ text: plain });
    }

    return parts;
}

const counted = (count: number) => count.toLocaleString('en-US');

const hiddenCharacters = (count: number) => `${counted(count)} hidden character${count === 1 ? '' : 's'}`;

/** What a summary marker counts, in words: its hidden characters, its spaces, or both. */
function summed(marker: { hidden: number; spaces: number }): string {
    return [marker.hidden > 0 && hiddenCharacters(marker.hidden), marker.spaces > 0 && `${counted(marker.spaces)} spaces`].filter(Boolean).join(' and ');
}

/** The first `most` characters of a text a run of tag characters spells, in quotes, then how many more there are. */
function quoted(spells: string, most: number): string {
    return spells.length > most ? `“${spells.slice(0, most)}” and ${counted(spells.length - most)} more` : `“${spells}”`;
}

/** What a marker shows: ⟨U+200B⟩, ⟨U+200B ×3⟩, ⟨tags (36) “…”⟩, ⟨+5 more⟩, ⟨300 spaces⟩ or ⟨21 hidden⟩. */
export function markerText(marker: HiddenMarker): string {
    if (marker.kind === 'summary') {
        const parts = [marker.hidden > 0 && `${counted(marker.hidden)} hidden`, marker.spaces > 0 && `${counted(marker.spaces)} spaces`].filter(Boolean);

        return `⟨${parts.join(', ')}⟩`;
    }

    if (marker.kind === 'spaces') {
        return `⟨${counted(marker.count)} spaces⟩`;
    }

    if (marker.kind === 'tags') {
        const shown = marker.spells.length > MAX_SPELLED ? `${marker.spells.slice(0, MAX_SPELLED)}…` : marker.spells;

        return `⟨tags (${counted(marker.count)}) “${shown}”⟩`;
    }

    if (marker.kind === 'more') {
        return `⟨+${counted(marker.count)} more⟩`;
    }

    return marker.count > 1 ? `⟨${marker.code} ×${counted(marker.count)}⟩` : `⟨${marker.code}⟩`;
}

/** A marker's tooltip, which names what it stands for. */
export function markerTitle(marker: HiddenMarker): string {
    if (marker.kind === 'summary') {
        return `${summed(marker)} on this line, counted in one marker because the view shows at most ${counted(MAX_MARKERS_PER_VIEW)} markers`;
    }

    if (marker.kind === 'spaces') {
        return `${counted(marker.count)} spaces in a row, drawn as one marker so the text after them stays in view`;
    }

    if (marker.kind === 'tags') {
        return `${counted(marker.count)} tag characters, which draw as nothing and spell ${quoted(marker.spells, MAX_NAMED)}`;
    }

    if (marker.kind === 'more') {
        return `${counted(marker.count)} more hidden characters on this line, not shown one by one`;
    }

    const named = marker.name ? `${marker.code} ${marker.name}` : `${marker.code}, a hidden character`;

    return marker.count > 1 ? `${named}, ${counted(marker.count)} times` : named;
}

/** What a screen reader hears for a marker. */
export function markerSpoken(marker: HiddenMarker): string {
    if (marker.kind === 'summary') {
        return summed(marker);
    }

    if (marker.kind === 'spaces') {
        return `${counted(marker.count)} spaces`;
    }

    if (marker.kind === 'tags') {
        return `${counted(marker.count)} hidden tag characters, spelling ${quoted(marker.spells, MAX_NAMED)}`;
    }

    if (marker.kind === 'more') {
        return `${counted(marker.count)} more hidden characters`;
    }

    const named = marker.name ? `hidden character ${marker.code}, ${marker.name}` : `hidden character ${marker.code}`;

    return marker.count > 1 ? `${named}, ${counted(marker.count)} times` : named;
}
