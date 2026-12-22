/** One step of an edit script: an element both sides keep, one only the old side has, or one only the new side has. */
export type SequenceEdit =
    | { kind: 'equal'; oldIndex: number; newIndex: number }
    | { kind: 'removed'; oldIndex: number; newIndex?: undefined }
    | { kind: 'added'; oldIndex?: undefined; newIndex: number };

/**
 * Finds a shortest edit script from `a` to `b` with Myers' O(ND) algorithm, in linear space
 * (bisecting on the middle snake). Within each change, every removal comes before its additions.
 */
export function diffSequence<T>(a: readonly T[], b: readonly T[]): SequenceEdit[] {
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
    const raw: SequenceEdit[] = [];

    // Two sides with no element in common are one change: skip the search.
    const inLeft = new Set(left);

    if (right.some((id) => inLeft.has(id))) {
        diffRange(left, right, 0, left.length, 0, right.length, raw);
    } else {
        left.forEach((_, oldIndex) => raw.push({ kind: 'removed', oldIndex }));
        right.forEach((_, newIndex) => raw.push({ kind: 'added', newIndex }));
    }

    return groupChanges(raw);
}

/** Reorders each run of changes so its removals come before its additions. */
function groupChanges(edits: SequenceEdit[]): SequenceEdit[] {
    const out: SequenceEdit[] = [];
    let removed: SequenceEdit[] = [];
    let added: SequenceEdit[] = [];
    const flush = () => {
        out.push(...removed, ...added);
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
function diffRange(a: Int32Array, b: Int32Array, aLo: number, aHi: number, bLo: number, bHi: number, out: SequenceEdit[]): void {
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
        const split = bisect(a, b, aLo, aHi, bLo, bHi);

        if (split === null) {
            for (let index = aLo; index < aHi; index++) {
                out.push({ kind: 'removed', oldIndex: index });
            }

            for (let index = bLo; index < bHi; index++) {
                out.push({ kind: 'added', newIndex: index });
            }
        } else {
            diffRange(a, b, aLo, aLo + split[0], bLo, bLo + split[1], out);
            diffRange(a, b, aLo + split[0], aHi, bLo + split[1], bHi, out);
        }
    }

    for (let index = 0; index < suffix; index++) {
        out.push({ kind: 'equal', oldIndex: aHi + index, newIndex: bHi + index });
    }
}

/**
 * Finds where a shortest path through the edit graph of a[aLo, aHi) and b[bLo, bHi) crosses its
 * middle, searching forward from the start and backward from the end at once. Answers the split
 * point relative to aLo and bLo, or null when the sides share nothing.
 */
function bisect(a: Int32Array, b: Int32Array, aLo: number, aHi: number, bLo: number, bHi: number): [number, number] | null {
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

            while (x1 < n && y1 < m && a[aLo + x1] === b[bLo + y1]) {
                x1++;
                y1++;
            }

            forward[k1Offset] = x1;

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

            while (x2 < n && y2 < m && a[aHi - 1 - x2] === b[bHi - 1 - y2]) {
                x2++;
                y2++;
            }

            backward[k2Offset] = x2;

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

/** A line of a line diff, numbered from 1 on each side it is on. */
export type DiffLine =
    | { kind: 'equal'; oldNumber: number; newNumber: number; text: string }
    | { kind: 'removed'; oldNumber: number; newNumber?: undefined; text: string; noNewline: boolean }
    | { kind: 'added'; oldNumber?: undefined; newNumber: number; text: string; noNewline: boolean };

/** How a text ends its lines. `none` when it has no line break. */
export type LineEnding = 'lf' | 'crlf' | 'mixed' | 'none';

export type LineDiff = {
    lines: DiffLine[];
    added: number;
    removed: number;
    /** Whether no line was added or removed. Line endings may still differ: see `endings`. */
    identical: boolean;
    endings: { old: LineEnding; new: LineEnding };
};

function endingOf(text: string): LineEnding {
    const crlf = /\r\n/.test(text);
    const lf = /(?:^|[^\r])\n/.test(text);

    return crlf && lf ? 'mixed' : crlf ? 'crlf' : lf ? 'lf' : 'none';
}

/** A text's lines without their endings, and whether its last line has no final newline. */
function linesOf(text: string): { lines: string[]; noNewline: boolean } {
    if (text === '') {
        return { lines: [], noNewline: false };
    }

    const lines = text.split(/\r\n|\n/);
    const noNewline = lines.at(-1) !== '';

    if (!noNewline) {
        lines.pop();
    }

    return { lines, noNewline };
}

/**
 * Diffs two texts line by line. CRLF and LF read as the same line break (`endings` says how
 * each side ends its lines). A last line that gains or loses its final newline reads as changed,
 * and the side without one is marked `noNewline`.
 */
export function diffLines(oldText: string, newText: string): LineDiff {
    const old = linesOf(oldText);
    const now = linesOf(newText);
    // The marker keeps a last line without a newline apart from the same line with one.
    const keys = (side: { lines: string[]; noNewline: boolean }) =>
        side.lines.map((line, index) => (side.noNewline && index === side.lines.length - 1 ? `${line}\u0000` : line));
    const edits = diffSequence(keys(old), keys(now));
    const lines: DiffLine[] = edits.map((edit) => {
        if (edit.kind === 'equal') {
            return { kind: 'equal', oldNumber: edit.oldIndex + 1, newNumber: edit.newIndex + 1, text: old.lines[edit.oldIndex] };
        }

        if (edit.kind === 'removed') {
            return {
                kind: 'removed',
                oldNumber: edit.oldIndex + 1,
                text: old.lines[edit.oldIndex],
                noNewline: old.noNewline && edit.oldIndex === old.lines.length - 1,
            };
        }

        return {
            kind: 'added',
            newNumber: edit.newIndex + 1,
            text: now.lines[edit.newIndex],
            noNewline: now.noNewline && edit.newIndex === now.lines.length - 1,
        };
    });
    const added = lines.filter((line) => line.kind === 'added').length;
    const removed = lines.filter((line) => line.kind === 'removed').length;

    return { lines, added, removed, identical: added === 0 && removed === 0, endings: { old: endingOf(oldText), new: endingOf(newText) } };
}

/** A stretch of a changed line, and whether it is part of what changed. */
export type WordSegment = { text: string; changed: boolean };

/** Lines longer than this, or with more words, are marked whole rather than word by word. */
const MAX_WORD_DIFF_LENGTH = 10_000;
const MAX_WORD_DIFF_TOKENS = 2_000;
/** Below this share of text in common, word marks would be confetti: the whole line is marked. */
const MIN_COMMON_SHARE = 0.3;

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

/**
 * Marks the words that changed between two versions of a line. Answers null when either line is
 * too long to diff by word, or when the two share too little for word marks to help.
 */
export function diffWords(oldLine: string, newLine: string): { old: WordSegment[]; new: WordSegment[] } | null {
    if (oldLine.length > MAX_WORD_DIFF_LENGTH || newLine.length > MAX_WORD_DIFF_LENGTH) {
        return null;
    }

    const oldWords = oldLine.match(WORDS) ?? [];
    const newWords = newLine.match(WORDS) ?? [];

    if (oldWords.length > MAX_WORD_DIFF_TOKENS || newWords.length > MAX_WORD_DIFF_TOKENS) {
        return null;
    }

    const edits = diffSequence(oldWords, newWords);
    const common = edits.reduce((sum, edit) => sum + (edit.kind === 'equal' ? oldWords[edit.oldIndex].length : 0), 0);

    if ((2 * common) / (oldLine.length + newLine.length) < MIN_COMMON_SHARE) {
        return null;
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
 * line is shown instead, as its expander would take the same room.
 */
export function foldUnchanged(lines: DiffLine[], context = 3): FoldedRow[] {
    const rows: FoldedRow[] = [];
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

        const run = lines.slice(start, index);
        const keepBefore = start === 0 ? 0 : context;
        const keepAfter = index === lines.length ? 0 : context;
        const hidden = run.length - keepBefore - keepAfter;

        if (hidden < 2) {
            rows.push(...run.map((line) => ({ kind: 'line' as const, line })));
            continue;
        }

        rows.push(...run.slice(0, keepBefore).map((line) => ({ kind: 'line' as const, line })));
        rows.push({ kind: 'fold', id: folds++, lines: run.slice(keepBefore, run.length - keepAfter) });
        rows.push(...run.slice(run.length - keepAfter).map((line) => ({ kind: 'line' as const, line })));
    }

    return rows;
}
