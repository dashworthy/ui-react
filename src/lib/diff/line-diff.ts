/** One step of an edit script: an element both sides keep, one only the old side has, or one only the new side has. */
export type SequenceEdit =
    | { kind: 'equal'; oldIndex: number; newIndex: number }
    | { kind: 'removed'; oldIndex: number; newIndex?: undefined }
    | { kind: 'added'; oldIndex?: undefined; newIndex: number };

/**
 * How many steps (a diagonal tried, or an element matched along one) a diff may spend searching
 * before it stops and shows what it has not resolved as removed, then added. Myers' search costs
 * about (N + M) × D steps, so without a limit a rewrite of thousands of lines that share a few
 * blank ones would take seconds. Five million steps take about 50 ms on an idle machine.
 */
const MAX_DIFF_STEPS = 5_000_000;

/** The steps a search may still take, shared by every part of one diff. `spent` says it ran out. */
type Budget = { left: number; spent: boolean };

/** A step limit: `given` when it is a whole number at or above zero, else `fallback` (so NaN, Infinity and 2.5 mean the default). */
const stepsOr = (given: number | undefined, fallback: number) => (given !== undefined && Number.isInteger(given) && given >= 0 ? given : fallback);

/**
 * Finds a shortest edit script from `a` to `b` with Myers' O(ND) algorithm, in linear space
 * (bisecting on the middle snake). Within each change, every removal comes before its additions.
 * Past `maxSteps` (default `MAX_DIFF_STEPS`) it stops searching, and what it has not resolved is
 * shown as removed, then added: still a correct edit script, but not always a shortest one.
 */
export function diffSequence<T>(a: readonly T[], b: readonly T[], options: { maxSteps?: number } = {}): SequenceEdit[] {
    return searchEdits(a, b, { left: stepsOr(options.maxSteps, MAX_DIFF_STEPS), spent: false });
}

/** Both sides as numbers, equal where their elements are equal, counting up from 0. */
function numbered<T>(a: readonly T[], b: readonly T[]): { left: Int32Array; right: Int32Array; count: number } {
    const ids = new Map<T, number>();
    const idOf = (value: T) => {
        let id = ids.get(value);

        if (id === undefined) {
            id = ids.size;
            ids.set(value, id);
        }

        return id;
    };
    const left = Int32Array.from(a, idOf);
    const right = Int32Array.from(b, idOf);

    return { left, right, count: ids.size };
}

function searchEdits<T>(a: readonly T[], b: readonly T[], budget: Budget): SequenceEdit[] {
    const { left, right } = numbered(a, b);
    const raw: SequenceEdit[] = [];

    // Two sides with no element in common are one change: skip the search.
    const inLeft = new Set(left);

    if (right.some((id) => inLeft.has(id))) {
        diffRange(left, right, 0, left.length, 0, right.length, raw, budget);
    } else {
        for (let oldIndex = 0; oldIndex < left.length; oldIndex++) {
            raw.push({ kind: 'removed', oldIndex });
        }

        for (let newIndex = 0; newIndex < right.length; newIndex++) {
            raw.push({ kind: 'added', newIndex });
        }
    }

    return groupChanges(raw);
}

/** Reorders each run of changes so its removals come before its additions. */
function groupChanges(edits: SequenceEdit[]): SequenceEdit[] {
    const out: SequenceEdit[] = [];
    let removed: SequenceEdit[] = [];
    let added: SequenceEdit[] = [];
    // Pushed one at a time: spreading a change of 150,000 lines into push() overflows the stack.
    const flush = () => {
        for (const edit of removed) {
            out.push(edit);
        }

        for (const edit of added) {
            out.push(edit);
        }

        removed = [];
        added = [];
    };

    for (const edit of edits) {
        if (edit.kind === 'equal') {
            flush();
            out.push(edit);
        } else {
            (edit.kind === 'removed' ? removed : added).push(edit);
        }
    }

    flush();

    return out;
}

/** Diffs a[aLo, aHi) against b[bLo, bHi), appending edits in order. */
function diffRange(a: Int32Array, b: Int32Array, aLo: number, aHi: number, bLo: number, bHi: number, out: SequenceEdit[], budget: Budget): void {
    while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) {
        out.push({ kind: 'equal', oldIndex: aLo++, newIndex: bLo++ });
    }

    let suffix = 0;

    while (aLo < aHi - suffix && bLo < bHi - suffix && a[aHi - 1 - suffix] === b[bHi - 1 - suffix]) {
        suffix++;
    }

    aHi -= suffix;
    bHi -= suffix;

    if (aLo === aHi) {
        for (let index = bLo; index < bHi; index++) {
            out.push({ kind: 'added', newIndex: index });
        }
    } else if (bLo === bHi) {
        for (let index = aLo; index < aHi; index++) {
            out.push({ kind: 'removed', oldIndex: index });
        }
    } else {
        const split = budget.left > 0 ? bisect(a, b, aLo, aHi, bLo, bHi, budget) : null;

        // The range still differs here, so a budget that let no search through has run out.
        if (!(budget.left > 0)) {
            budget.spent = true;
        }

        if (split === null) {
            for (let index = aLo; index < aHi; index++) {
                out.push({ kind: 'removed', oldIndex: index });
            }

            for (let index = bLo; index < bHi; index++) {
                out.push({ kind: 'added', newIndex: index });
            }
        } else {
            diffRange(a, b, aLo, aLo + split[0], bLo, bLo + split[1], out, budget);
            diffRange(a, b, aLo + split[0], aHi, bLo + split[1], bHi, out, budget);
        }
    }

    for (let index = 0; index < suffix; index++) {
        out.push({ kind: 'equal', oldIndex: aHi + index, newIndex: bHi + index });
    }
}

/**
 * Finds where a shortest path through the edit graph of a[aLo, aHi) and b[bLo, bHi) crosses its
 * middle, searching forward from the start and backward from the end at once. Answers the split
 * point relative to aLo and bLo, or null when the sides share nothing or the budget runs out.
 */
function bisect(a: Int32Array, b: Int32Array, aLo: number, aHi: number, bLo: number, bHi: number, budget: Budget): [number, number] | null {
    const n = aHi - aLo;
    const m = bHi - bLo;
    const maxD = Math.ceil((n + m) / 2);
    const offset = maxD + 1;
    const length = 2 * maxD + 3;
    const forward = new Int32Array(length).fill(-1);
    const backward = new Int32Array(length).fill(-1);
    forward[offset + 1] = 0;
    backward[offset + 1] = 0;
    const delta = n - m;
    const checkForward = delta % 2 !== 0;
    let k1Start = 0;
    let k1End = 0;
    let k2Start = 0;
    let k2End = 0;

    for (let d = 0; d < maxD; d++) {
        for (let k1 = -d + k1Start; k1 <= d - k1End; k1 += 2) {
            const k1Offset = offset + k1;
            let x1 = k1 === -d || (k1 !== d && forward[k1Offset - 1] < forward[k1Offset + 1]) ? forward[k1Offset + 1] : forward[k1Offset - 1] + 1;
            let y1 = x1 - k1;
            const start1 = x1;

            while (x1 < n && y1 < m && a[aLo + x1] === b[bLo + y1]) {
                x1++;
                y1++;
            }

            forward[k1Offset] = x1;

            if ((budget.left -= 1 + x1 - start1) <= 0) {
                budget.spent = true;

                return null;
            }

            if (x1 > n) {
                k1End += 2;
            } else if (y1 > m) {
                k1Start += 2;
            } else if (checkForward) {
                const k2Offset = offset + delta - k1;

                if (k2Offset >= 0 && k2Offset < length && backward[k2Offset] !== -1 && x1 >= n - backward[k2Offset]) {
                    return [x1, y1];
                }
            }
        }

        for (let k2 = -d + k2Start; k2 <= d - k2End; k2 += 2) {
            const k2Offset = offset + k2;
            let x2 = k2 === -d || (k2 !== d && backward[k2Offset - 1] < backward[k2Offset + 1]) ? backward[k2Offset + 1] : backward[k2Offset - 1] + 1;
            let y2 = x2 - k2;
            const start2 = x2;

            while (x2 < n && y2 < m && a[aHi - 1 - x2] === b[bHi - 1 - y2]) {
                x2++;
                y2++;
            }

            backward[k2Offset] = x2;

            if ((budget.left -= 1 + x2 - start2) <= 0) {
                budget.spent = true;

                return null;
            }

            if (x2 > n) {
                k2End += 2;
            } else if (y2 > m) {
                k2Start += 2;
            } else if (!checkForward) {
                const k1Offset = offset + delta - k2;

                if (k1Offset >= 0 && k1Offset < length && forward[k1Offset] !== -1) {
                    const x1 = forward[k1Offset];
                    const y1 = x1 - (k1Offset - offset);

                    if (x1 >= n - x2) {
                        return [x1, y1];
                    }
                }
            }
        }
    }

    return null;
}

/**
 * The pairs of positions, in order on both sides, of the longest run of elements that each side
 * holds exactly once, as patience diff anchors on them. O(K log K) for K such elements.
 */
function uniqueAnchors(a: Int32Array, b: Int32Array, count: number): [number, number][] {
    const inA = new Int32Array(count);
    const inB = new Int32Array(count);
    const whereB = new Int32Array(count);

    for (const id of a) {
        inA[id]++;
    }

    b.forEach((id, index) => {
        inB[id]++;
        whereB[id] = index;
    });

    // The elements found once on each side, in the old side's order, and where the new side has them.
    const pairs: [number, number][] = [];

    a.forEach((id, index) => {
        if (inA[id] === 1 && inB[id] === 1) {
            pairs.push([index, whereB[id]]);
        }
    });

    // The longest run of pairs whose new positions also rise: patience sorting, with a link back from each.
    const tails: number[] = [];
    const back = new Int32Array(pairs.length).fill(-1);

    pairs.forEach(([, newIndex], at) => {
        let low = 0;
        let high = tails.length;

        while (low < high) {
            const middle = (low + high) >> 1;

            if (pairs[tails[middle]][1] < newIndex) {
                low = middle + 1;
            } else {
                high = middle;
            }
        }

        back[at] = low > 0 ? tails[low - 1] : -1;
        tails[low] = at;
    });

    const anchors: [number, number][] = [];

    for (let at = tails.length > 0 ? tails[tails.length - 1] : -1; at !== -1; at = back[at]) {
        anchors.push(pairs[at]);
    }

    return anchors.reverse();
}

/**
 * An edit script that keeps the anchors (see uniqueAnchors) and diffs between them, spending from
 * `budget`. Not always a shortest script, but it keeps lines a search that ran out of steps loses.
 */
function anchoredEdits<T>(a: readonly T[], b: readonly T[], budget: Budget): SequenceEdit[] | null {
    const { left, right, count } = numbered(a, b);
    const anchors = uniqueAnchors(left, right, count);

    if (anchors.length === 0) {
        return null;
    }

    const raw: SequenceEdit[] = [];
    let aLo = 0;
    let bLo = 0;

    for (const [oldIndex, newIndex] of anchors) {
        diffRange(left, right, aLo, oldIndex, bLo, newIndex, raw, budget);
        raw.push({ kind: 'equal', oldIndex, newIndex });
        aLo = oldIndex + 1;
        bLo = newIndex + 1;
    }

    diffRange(left, right, aLo, left.length, bLo, right.length, raw, budget);

    return groupChanges(raw);
}

const keptBy = (edits: SequenceEdit[]) => edits.reduce((sum, edit) => sum + (edit.kind === 'equal' ? 1 : 0), 0);

/**
 * Which side ends a line with a lone CR: YAML reads it as a line break, but some tools don't, and
 * it draws as nothing. An unchanged line may have one on either side or on both.
 */
export type CarriageReturnSide = 'old' | 'new' | 'both';

/** A line of a line diff, numbered from 1 on each side it is on. `carriageReturn` says which side ends it with a lone CR. */
export type DiffLine =
    | { kind: 'equal'; oldNumber: number; newNumber: number; text: string; carriageReturn?: CarriageReturnSide }
    | { kind: 'removed'; oldNumber: number; newNumber?: undefined; text: string; noNewline: boolean; carriageReturn?: 'old' }
    | { kind: 'added'; oldNumber?: undefined; newNumber: number; text: string; noNewline: boolean; carriageReturn?: 'new' };

/** How a text ends its lines. `mixed` when it uses more than one kind, `none` when it has no line break. */
export type LineEnding = 'lf' | 'crlf' | 'cr' | 'mixed' | 'none';

/** One line's break. */
type LineBreak = 'lf' | 'crlf' | 'cr';

export type LineDiff = {
    lines: DiffLine[];
    added: number;
    removed: number;
    /** Whether no line was added or removed. Line endings may still differ: see `endings`. */
    identical: boolean;
    /** How each side ends its lines, and how many unchanged lines end differently on the two sides. */
    endings: { old: LineEnding; new: LineEnding; differOn: number };
    /**
     * Whether the search ran out of steps, so the diff may show unchanged lines as removed and
     * added: still a correct diff, but not always one with the fewest changes.
     */
    approximate: boolean;
};

function endingOf(breaks: LineBreak[]): LineEnding {
    const kinds = new Set(breaks);

    return kinds.size === 0 ? 'none' : kinds.size > 1 ? 'mixed' : breaks[0];
}

type Side = { lines: string[]; breaks: LineBreak[]; noNewline: boolean };

/**
 * A text's lines without their endings, split at LF, CRLF or a lone CR as YAML does; each line's
 * break; and whether its last line has no final newline (it then has no break).
 */
function linesOf(text: string): Side {
    const lines: string[] = [];
    const breaks: LineBreak[] = [];
    let last = 0;

    for (const found of text.matchAll(/\r\n|\r|\n/g)) {
        lines.push(text.slice(last, found.index));
        breaks.push(found[0] === '\n' ? 'lf' : found[0] === '\r' ? 'cr' : 'crlf');
        last = found.index + found[0].length;
    }

    const noNewline = last < text.length;

    if (noNewline) {
        lines.push(text.slice(last));
    }

    return { lines, breaks, noNewline };
}

/**
 * Diffs two texts line by line. LF, CRLF and a lone CR read as the same line break (`endings`
 * says how each side ends its lines). A last line that gains or loses its final newline reads as
 * changed, and the side without one is marked `noNewline`.
 *
 * Myers' search finds the fewest changes within `maxSteps` (default 5 million, about 50 ms; a limit
 * that is not a whole number at or above zero, such as NaN or Infinity, means the default, here
 * and in the other diffs). Past them, the diff anchors on the lines found exactly once on each side, as patience diff does, and
 * searches between them with as many steps again. It keeps whichever result keeps more lines, and
 * says it is `approximate`.
 */
export function diffLines(oldText: string, newText: string, options: { maxSteps?: number } = {}): LineDiff {
    const old = linesOf(oldText);
    const now = linesOf(newText);
    // Each line text has a number; a last line without a newline takes the negative of its own,
    // so it matches only another last line without one, whatever characters the text holds.
    const ids = new Map<string, number>();
    const idOf = (line: string) => {
        let id = ids.get(line);

        if (id === undefined) {
            id = ids.size;
            ids.set(line, id);
        }

        return id;
    };
    const keys = (side: Side) =>
        side.lines.map((line, index) => (side.noNewline && index === side.lines.length - 1 ? -1 - idOf(line) : idOf(line)));
    const maxSteps = stepsOr(options.maxSteps, MAX_DIFF_STEPS);
    const oldKeys = keys(old);
    const newKeys = keys(now);
    const budget: Budget = { left: maxSteps, spent: false };
    let edits = searchEdits(oldKeys, newKeys, budget);
    const approximate = budget.spent;

    if (approximate) {
        const anchored = anchoredEdits(oldKeys, newKeys, { left: maxSteps, spent: false });

        if (anchored && keptBy(anchored) > keptBy(edits)) {
            edits = anchored;
        }
    }
    let differOn = 0;
    const cr = <Side extends CarriageReturnSide>(side: Side | undefined) => (side ? { carriageReturn: side } : {});
    const lines: DiffLine[] = edits.map((edit) => {
        if (edit.kind === 'equal') {
            const oldBreak = old.breaks[edit.oldIndex];
            const newBreak = now.breaks[edit.newIndex];
            differOn += oldBreak === newBreak ? 0 : 1;

            return {
                kind: 'equal',
                oldNumber: edit.oldIndex + 1,
                newNumber: edit.newIndex + 1,
                text: old.lines[edit.oldIndex],
                ...cr(oldBreak === 'cr' ? (newBreak === 'cr' ? 'both' : 'old') : newBreak === 'cr' ? 'new' : undefined),
            };
        }

        if (edit.kind === 'removed') {
            return {
                kind: 'removed',
                oldNumber: edit.oldIndex + 1,
                text: old.lines[edit.oldIndex],
                noNewline: old.noNewline && edit.oldIndex === old.lines.length - 1,
                ...cr(old.breaks[edit.oldIndex] === 'cr' ? 'old' : undefined),
            };
        }

        return {
            kind: 'added',
            newNumber: edit.newIndex + 1,
            text: now.lines[edit.newIndex],
            noNewline: now.noNewline && edit.newIndex === now.lines.length - 1,
            ...cr(now.breaks[edit.newIndex] === 'cr' ? 'new' : undefined),
        };
    });
    const added = lines.filter((line) => line.kind === 'added').length;
    const removed = lines.filter((line) => line.kind === 'removed').length;

    return {
        lines,
        added,
        removed,
        identical: added === 0 && removed === 0,
        endings: { old: endingOf(old.breaks), new: endingOf(now.breaks), differOn },
        approximate,
    };
}

/** A stretch of a changed line, and whether it is part of what changed. */
export type WordSegment = { text: string; changed: boolean };

/** Lines longer than this, or with more words, are marked whole rather than word by word. */
const MAX_WORD_DIFF_LENGTH = 10_000;
const MAX_WORD_DIFF_TOKENS = 2_000;
/** Below this share of text in common, word marks would be confetti: the whole line is marked. */
const MIN_COMMON_SHARE = 0.3;
/** The steps one pair of lines may spend on its word diff before it is marked whole instead. */
export const MAX_WORD_DIFF_STEPS = 20_000;
/** The steps one diff may spend on word marks across all its pairs: past it, the rest are marked whole. */
export const MAX_WORD_MARK_STEPS = 1_000_000;

const WORDS = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;

/** Joins neighbouring segments of the same kind, and a space-only kept stretch between two changes into them. */
function mergeSegments(segments: WordSegment[]): WordSegment[] {
    const bridged = segments.map((segment, index) =>
        !segment.changed && segment.text.trim() === '' && segments[index - 1]?.changed && segments[index + 1]?.changed
            ? { ...segment, changed: true }
            : segment,
    );
    const out: WordSegment[] = [];

    for (const segment of bridged) {
        const last = out.at(-1);

        if (last && last.changed === segment.changed) {
            last.text += segment.text;
        } else {
            out.push({ ...segment });
        }
    }

    return out;
}

/** The most characters two lists of words could have in common: the words they share, repeats counted. */
function sharedAtMost(oldWords: string[], newWords: string[]): number {
    const counts = new Map<string, number>();
    let shared = 0;

    for (const word of oldWords) {
        counts.set(word, (counts.get(word) ?? 0) + 1);
    }

    for (const word of newWords) {
        const count = counts.get(word) ?? 0;

        if (count > 0) {
            counts.set(word, count - 1);
            shared += word.length;
        }
    }

    return shared;
}

/**
 * Marks the words that changed between two versions of a line. Answers null when either line is
 * too long to diff by word, when the two share too little for word marks to help, or when the
 * word diff would cost more than `maxSteps` (default `MAX_WORD_DIFF_STEPS`).
 */
export function diffWords(oldLine: string, newLine: string, options: { maxSteps?: number } = {}): { old: WordSegment[]; new: WordSegment[] } | null {
    const words = wordsWithin(oldLine, newLine, { left: stepsOr(options.maxSteps, MAX_WORD_DIFF_STEPS), spent: false });

    return typeof words === 'string' ? null : words;
}

/**
 * diffWords, spending its steps (each word read, and each step of the search) from `budget`.
 * Answers why there are no marks: `unrelated` when the lines share too little, `limit` when
 * marking them would cost too much (too long, too many words, or too many steps).
 */
function wordsWithin(oldLine: string, newLine: string, budget: Budget): { old: WordSegment[]; new: WordSegment[] } | 'unrelated' | 'limit' {
    if (oldLine.length > MAX_WORD_DIFF_LENGTH || newLine.length > MAX_WORD_DIFF_LENGTH) {
        return 'limit';
    }

    const oldWords = oldLine.match(WORDS) ?? [];
    const newWords = newLine.match(WORDS) ?? [];

    if (oldWords.length > MAX_WORD_DIFF_TOKENS || newWords.length > MAX_WORD_DIFF_TOKENS) {
        return 'limit';
    }

    budget.left -= oldWords.length + newWords.length;

    if (budget.left <= 0) {
        return 'limit';
    }

    // The cheap bound first: if even the shared words fall short, the diff could not reach the share.
    if ((2 * sharedAtMost(oldWords, newWords)) / (oldLine.length + newLine.length) < MIN_COMMON_SHARE) {
        return 'unrelated';
    }

    const edits = searchEdits(oldWords, newWords, budget);

    if (budget.spent) {
        return 'limit';
    }

    const common = edits.reduce((sum, edit) => sum + (edit.kind === 'equal' ? oldWords[edit.oldIndex].length : 0), 0);

    if ((2 * common) / (oldLine.length + newLine.length) < MIN_COMMON_SHARE) {
        return 'unrelated';
    }

    const old: WordSegment[] = [];
    const now: WordSegment[] = [];

    for (const edit of edits) {
        if (edit.kind !== 'added') {
            old.push({ text: oldWords[edit.oldIndex], changed: edit.kind === 'removed' });
        }

        if (edit.kind !== 'removed') {
            now.push({ text: newWords[edit.newIndex], changed: edit.kind === 'added' });
        }
    }

    return { old: mergeSegments(old), new: mergeSegments(now) };
}

/**
 * The changed words of each removed line and the added line beside it, for a whole diff. Every pair
 * spends from one budget of `maxSteps` (default `MAX_WORD_MARK_STEPS`); once it is spent, the
 * remaining pairs get no word marks and are shown as whole changed lines. `approximate` says when
 * a pair is marked whole for its cost (that budget, a pair's own 20,000 steps, or a line over
 * 10,000 characters or 2,000 words), not because the two lines share too little.
 */
export function markChangedWords(lines: DiffLine[], options: { maxSteps?: number } = {}): { marks: Map<DiffLine, WordSegment[]>; approximate: boolean } {
    const marks = new Map<DiffLine, WordSegment[]>();
    let left = stepsOr(options.maxSteps, MAX_WORD_MARK_STEPS);
    let approximate = false;

    for (const row of pairChanges(lines)) {
        if (row.old?.kind !== 'removed' || row.new?.kind !== 'added') {
            continue;
        }

        if (left <= 0) {
            approximate = true;
            break;
        }

        const budget = { left: Math.min(left, MAX_WORD_DIFF_STEPS), spent: false };
        const start = budget.left;
        const words = wordsWithin(row.old.text, row.new.text, budget);
        left -= start - budget.left;

        if (words === 'limit') {
            approximate = true;
        } else if (words !== 'unrelated') {
            marks.set(row.old, words.old);
            marks.set(row.new, words.new);
        }
    }

    return { marks, approximate };
}

/** A row of a side-by-side diff: the old line and the new, either missing where a change has no partner. */
export type PairedRow = { old?: DiffLine; new?: DiffLine };

/** Lays a line diff out side by side: equal lines beside themselves, and each change's removals beside its additions, in order. */
export function pairChanges(lines: DiffLine[]): PairedRow[] {
    const rows: PairedRow[] = [];
    let index = 0;

    while (index < lines.length) {
        const line = lines[index];

        if (line.kind === 'equal') {
            rows.push({ old: line, new: line });
            index++;
            continue;
        }

        const removed: DiffLine[] = [];
        const added: DiffLine[] = [];

        while (index < lines.length && lines[index].kind !== 'equal') {
            (lines[index].kind === 'removed' ? removed : added).push(lines[index]);
            index++;
        }

        for (let row = 0; row < Math.max(removed.length, added.length); row++) {
            rows.push({ old: removed[row], new: added[row] });
        }
    }

    return rows;
}

/** A row of a folded diff: a line, or a run of unchanged lines folded away. */
export type FoldedRow = { kind: 'line'; line: DiffLine } | { kind: 'fold'; id: number; lines: DiffLine[] };

/**
 * Folds runs of unchanged lines, keeping `context` lines next to each change. A fold of a single
 * line is shown instead, as its expander would take the same room. A `context` that is not a whole
 * number at or above zero is read as the whole number below it, or as 0.
 */
export function foldUnchanged(lines: DiffLine[], context = 3): FoldedRow[] {
    const keep = Math.max(0, Math.floor(Number(context) || 0));
    const rows: FoldedRow[] = [];
    const line = (at: number) => rows.push({ kind: 'line', line: lines[at] });
    let index = 0;
    let folds = 0;

    while (index < lines.length) {
        if (lines[index].kind !== 'equal') {
            rows.push({ kind: 'line', line: lines[index] });
            index++;
            continue;
        }

        const start = index;

        while (index < lines.length && lines[index].kind === 'equal') {
            index++;
        }

        const keepBefore = start === 0 ? 0 : keep;
        const keepAfter = index === lines.length ? 0 : keep;

        // Lines are pushed one at a time: spreading a run of 150,000 into push() overflows the stack.
        if (index - start - keepBefore - keepAfter < 2) {
            for (let at = start; at < index; at++) {
                line(at);
            }

            continue;
        }

        for (let at = start; at < start + keepBefore; at++) {
            line(at);
        }

        rows.push({ kind: 'fold', id: folds++, lines: lines.slice(start + keepBefore, index - keepAfter) });

        for (let at = index - keepAfter; at < index; at++) {
            line(at);
        }
    }

    return rows;
}

/** What a folded diff shows: runs of lines, and the folds that are still closed. */
export type ShownRow = { kind: 'lines'; lines: DiffLine[] } | { kind: 'fold'; id: number; lines: DiffLine[] };

/** The rows to draw: the lines of each open fold joined with the lines around it, and each closed fold as it is. */
export function openFolds(rows: FoldedRow[], open: ReadonlySet<number>): ShownRow[] {
    const shown: ShownRow[] = [];
    let run: DiffLine[] = [];
    const flush = () => {
        if (run.length > 0) {
            shown.push({ kind: 'lines', lines: run });
            run = [];
        }
    };

    for (const row of rows) {
        if (row.kind === 'line') {
            run.push(row.line);
        } else if (open.has(row.id)) {
            for (const line of row.lines) {
                run.push(line);
            }
        } else {
            flush();
            shown.push(row);
        }
    }

    flush();

    return shown;
}
