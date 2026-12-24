import { ChevronsDown, ChevronsRight, ChevronsUp, TriangleAlert } from 'lucide-react';
import { Fragment, memo, useCallback, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import {
    MAX_MARKERS_PER_TEXT,
    MAX_MARKERS_PER_VIEW,
    columnsAfter,
    firstHiddenMarker,
    fromHereOn,
    hiddenRuns,
    isNarrow,
    markerPlainText,
    markerSpoken,
    markerText,
    markerTitle,
} from '../../lib/code/hidden-markers';
import type { HiddenMarker, HiddenRun, KeyRanges } from '../../lib/code/hidden-markers';
import { tokenizePlain } from '../../lib/code/tokens';
import type { CodeLanguage, CodeToken, CodeTokenKind } from '../../lib/code/tokens';
import { tokenizeYaml } from '../../lib/code/yaml-tokens';
import type { WordSegment } from '../../lib/diff/line-diff';
import { cn } from '../../lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '../popover';

/** The theme colour each kind of token is drawn in; plain text takes the view's own colour. */
const TOKEN_CLASSES: Record<CodeTokenKind, string | undefined> = {
    text: undefined,
    key: 'text-code-key',
    string: 'text-code-string',
    number: 'text-code-number',
    boolean: 'text-code-boolean',
    null: 'text-code-boolean',
    comment: 'text-code-comment italic',
    anchor: 'text-code-anchor',
    alias: 'text-code-anchor',
    tag: 'text-code-anchor',
    block: 'text-code-anchor',
    punctuation: 'text-code-line-number',
};

/**
 * A text's lines as tokens, coloured for `language` or plain without one. A final newline ends
 * the last line rather than starting an empty one, and empty text has no lines.
 */
export function codeLines(code: string, language?: CodeLanguage): CodeToken[][] {
    if (code === '') {
        return [];
    }

    const lines = language === 'yaml' ? tokenizeYaml(code) : tokenizePlain(code);

    return /[\r\n]$/.test(code) ? lines.slice(0, -1) : lines;
}

/** At most this many lines (or diff rows) are drawn at first; a button draws as many more each time. */
export const LINES_PER_PAGE = 5000;

/** A line's text: its tokens joined. */
export const lineText = (tokens: CodeToken[]) => tokens.map((token) => token.text).join('');

/** The tokens that name a node, where a joiner changes the name: keys, and the anchors and aliases that point at nodes. */
const NAMES_A_NODE = new Set<CodeTokenKind>(['key', 'anchor', 'alias']);

/** Where a line's YAML keys, anchors and aliases are, as [start, end) offsets into its text. */
export function keyRanges(tokens: CodeToken[]): KeyRanges | undefined {
    let at = 0;
    let keys: [number, number][] | undefined;

    for (const token of tokens) {
        if (NAMES_A_NODE.has(token.kind)) {
            (keys ??= []).push([at, at + token.text.length]);
        }

        at += token.text.length;
    }

    return keys;
}

const JOINER = /[\u200c\u200d]/;

/**
 * The marker for the first hidden character (or wide run of whitespace) in a text the view draws as
 * `lines`, for the warning. A joiner inside a YAML key, anchor or alias counts, whatever its script.
 */
export function firstHiddenInCode(code: string, lines: CodeToken[][]): HiddenMarker | undefined {
    const found = firstHiddenMarker(code);

    if (found || !JOINER.test(code)) {
        return found;
    }

    for (const tokens of lines) {
        if (tokens.some((token) => NAMES_A_NODE.has(token.kind) && JOINER.test(token.text))) {
            const marker = firstHiddenMarker(lineText(tokens), keyRanges(tokens));

            if (marker) {
                return marker;
            }
        }
    }

    return undefined;
}

/** How many runs labels draw as plain text, past their 20 markers each, and the first of them. */
export function textsDrawnAsText(texts: readonly string[]): { count: number; sample?: HiddenMarker } {
    let count = 0;
    let sample: HiddenMarker | undefined;

    for (const text of texts) {
        for (const run of hiddenRuns(text, { budget: MAX_MARKERS_PER_TEXT })) {
            if (run.asText) {
                count++;
                sample ??= run.marker;
            }
        }
    }

    return { count, sample };
}

const CHIP =
    'mx-px inline-block select-none rounded-xs border border-code-marker-warning bg-code-marker-warning/15 px-0.5 font-sans text-[0.7rem] leading-4 text-foreground not-italic';

/**
 * Hidden or bidirectional characters drawn as a small labelled marker, such as ⟨U+202E⟩ or
 * ⟨U+200B ×40⟩, in place of the characters themselves, so they can neither hide nor reorder the
 * text around them. A marker is not selectable: selecting the code never picks up its label. A
 * run of tag characters is a button that opens the whole text they spell, unless `still` (for a
 * marker no one sees, such as one in a screen reader's name for the view).
 */
function MarkerChip({ marker, still }: { marker: HiddenMarker; still?: boolean }) {
    if (marker.kind === 'tags' && !still) {
        return <TagsChip marker={marker} />;
    }

    return (
        <span data-hidden-character={marker.kind === 'character' ? marker.code : marker.kind} title={markerTitle(marker)} className={CHIP}>
            <span aria-hidden="true">{markerText(marker)}</span>
            <span className="sr-only">{markerSpoken(marker)}</span>
        </span>
    );
}

/**
 * A run of tag characters, as a button. The chip shows the first 60 characters they spell, its
 * screen-reader name the first 200, and its popover the whole text, which is drawn only while the
 * popover is open. It has no title, which would read the text again as its description.
 */
function TagsChip({ marker }: { marker: Extract<HiddenMarker, { kind: 'tags' }> }) {
    return (
        <Popover>
            <PopoverTrigger
                data-hidden-character="tags"
                className={cn(CHIP, 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foreground')}
            >
                <span aria-hidden="true">{markerText(marker)}</span>
                <span className="sr-only">{markerSpoken(marker)}</span>
            </PopoverTrigger>
            <PopoverContent aria-label="Text spelled in tag characters" className="w-96 max-w-[calc(100vw-2rem)] p-3 font-sans text-xs">
                <p className="mb-1.5 text-muted-foreground">
                    {marker.count.toLocaleString('en-US')} tag characters{fromHereOn(marker)}, which draw as nothing, spell:
                </p>
                <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-muted px-2 py-1 font-mono">{marker.spells}</p>
            </PopoverContent>
        </Popover>
    );
}

/** The English on the button that draws more lines or rows: "Show 5,000 more lines", or "Show 5,000 earlier lines". */
export const showMoreWords = (count: number, noun: 'line' | 'row' = 'line', earlier = false): string =>
    `Show ${count.toLocaleString('en-US')} ${earlier ? 'earlier' : 'more'} ${count === 1 ? noun : `${noun}s`}`;

/**
 * The button, in a row of its own, that draws more lines or rows: "Show 5,000 more lines" after
 * them, or "Show 5,000 earlier lines" before them. Side by side, a diff counts rows, as one row can
 * hold two lines. `words` replaces the English.
 */
export function ShowMoreLines({
    count,
    onShow,
    noun = 'line',
    earlier = false,
    words = showMoreWords(count, noun, earlier),
}: {
    count: number;
    onShow: () => void;
    noun?: 'line' | 'row';
    earlier?: boolean;
    words?: string;
}): ReactNode {
    const Icon = earlier ? ChevronsUp : ChevronsDown;

    return (
        <button
            type="button"
            onClick={onShow}
            className="inline-flex items-center gap-1.5 rounded-sm px-1 font-sans text-xs text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-foreground"
        >
            <Icon aria-hidden className="size-3.5" />
            {words}
        </button>
    );
}

/** The text the views measure one character of code by. */
const PROBE = '0000000000';

/**
 * An invisible sample of the code's font, for useEdge to measure. It sits in the scroll region (which
 * is `relative`), takes no room and is never read or selected.
 */
export function CharacterProbe({ probe }: { probe: RefObject<HTMLSpanElement | null> }): ReactNode {
    return (
        <span
            ref={probe}
            data-char-probe=""
            aria-hidden="true"
            className="pointer-events-none invisible absolute top-0 left-0 h-0 select-none overflow-hidden whitespace-pre font-mono text-xs"
        >
            {PROBE}
        </span>
    );
}

/** What a view measured of its rows: the columns its region shows, and the drawn width of each row it could not trust to count. */
export type Edge = { columns: number; measured: ReadonlyMap<string, number> };

const UNMEASURED: Edge = { columns: 0, measured: new Map() };

/**
 * The drawn width of a row's code, in columns, read from the browser: from the cell's left to the
 * right of what it draws, the cue left out. Undefined where the browser gives no box (jsdom).
 */
function drawnWidth(cell: HTMLElement, character: number): number | undefined {
    const range = document.createRange();
    const cue = cell.querySelector('[data-overflow]');
    range.setStart(cell, 0);

    if (cue) {
        range.setEndBefore(cue);
    } else {
        range.setEnd(cell, cell.childNodes.length);
    }

    if (typeof range.getBoundingClientRect !== 'function') {
        return undefined;
    }

    return Math.ceil((range.getBoundingClientRect().right - cell.getBoundingClientRect().left) / character);
}

/**
 * What a scroll region shows and holds, for the cue on a row wider than it. `columns` is how many
 * columns of code it shows from its left edge: its width less the cells before the code (the first
 * `codeCell` in it), over one character of the probe. `measured` is the drawn width of each row whose
 * code cell has `data-measure` (a row with a character outside the narrow set), keyed by that value.
 * Both are 0 and empty until laid out, so no row gets a cue. The function it answers measures
 * again, with `rows` when the drawn rows changed; a view calls it in a layout effect, so the cue is
 * in the first paint, and on each resize (one ResizeObserver for the view), never per row. While not
 * `active`, as side by side, it measures nothing and sets nothing.
 */
export function useEdge(
    region: RefObject<HTMLElement | null>,
    probe: RefObject<HTMLElement | null>,
    codeCell: string,
    active: boolean,
): [Edge, (rows: boolean) => void] {
    const [edge, setEdge] = useState<Edge>(UNMEASURED);
    const lastCharacter = useRef(0);
    const measure = useCallback(
        (rows: boolean) => {
            const box = region.current;
            const sample = probe.current;

            if (!active || !box || !sample) {
                return;
            }

            const character = sample.getBoundingClientRect().width / PROBE.length;

            if (!(character > 0)) {
                return;
            }

            const cell = box.querySelector(codeCell);
            const left = cell ? cell.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft : 0;
            const columns = box.clientWidth > left ? Math.floor((box.clientWidth - left) / character) : 0;
            // A row's drawn width does not change with the region's: read the rows again only when they or the font did.
            const readRows = rows || character !== lastCharacter.current;
            let measured: Map<string, number> | undefined;
            lastCharacter.current = character;

            if (readRows) {
                measured = new Map();

                for (const row of box.querySelectorAll<HTMLElement>('td[data-measure]')) {
                    const width = drawnWidth(row, character);

                    if (width !== undefined) {
                        measured.set(row.dataset.measure!, width);
                    }
                }
            }

            setEdge((previous) =>
                previous.columns === columns && measured === undefined ? previous : { columns, measured: measured ?? previous.measured },
            );
        },
        [region, probe, codeCell, active],
    );

    return [edge, measure];
}

/**
 * Whether a row's code draws past the region's edge, and how wide it is: the counted width for a
 * row of narrow characters, else the width the browser drew it at (`key` in `edge.measured`), and the
 * counted width until then. Undefined for a row that fits, or while the view is not laid out.
 */
export function overflow(model: LineModel, key: string, edge: Edge): number | undefined {
    const columns = model.narrow ? model.columns : (edge.measured.get(key) ?? model.columns);

    return edge.columns > 0 && columns > edge.columns ? columns : undefined;
}

/** The English on the cue at the right edge of a row: which line, and how wide it is. */
export const pastEdgeWords = (line: number, columns: number): string =>
    `Line ${line.toLocaleString('en-US')} continues past the right edge (${columns.toLocaleString('en-US')} columns)`;

/**
 * The cue at the right edge of a row wider than its view: it stays at the edge (`position: sticky`)
 * while the row runs on past it, so a command pushed out of view by narrow characters is still
 * signalled. Its title and screen-reader text are `words`, which say which line, and how wide it is
 * (pastEdgeWords).
 */
export function EdgeCue({ words }: { words: string }): ReactNode {
    // border-solid: its own border style, so the border draws without Tailwind's inherited --tw-border-style.
    return (
        <span data-overflow="" title={words} className={cn(CHIP, 'sticky right-0 ml-1 border-solid bg-background align-middle')}>
            <ChevronsRight aria-hidden className="inline size-3" />
            <span className="sr-only">{words}</span>
        </span>
    );
}

/** The widest column a line's drawn pieces reach: plain text to tab stops, and a marker as wide as its text. */
function drawnColumns(drawn: Drawn[][]): number {
    let column = 0;
    let widest = 0;

    for (const parts of drawn) {
        for (const part of parts) {
            if (typeof part === 'string') {
                const after = columnsAfter(part, column);
                column = after.column;
                widest = Math.max(widest, after.widest);
            } else {
                column += markerText(part).length;
                widest = Math.max(widest, column);
            }
        }
    }

    return widest;
}

/** A piece of a line as drawn: plain text, or a marker. */
type Drawn = string | HiddenMarker;

/**
 * Cuts the pieces of one line into plain text and markers, from the line's hidden runs (found on
 * the whole line, so a joiner between two pieces is judged by both its neighbours). A marker is
 * drawn in the piece its run starts in. A run past the budget is drawn there as plain text, joined
 * to the text around it. Characters past the line's cap are left out, and the plain text on either
 * side of them is joined, so a long line can't turn into thousands of text nodes; whitespace left
 * out leaves a space, and a line separator a line break (the run's `plain`).
 */
function cutPieces(texts: string[], runs: HiddenRun[]): Drawn[][] {
    if (runs.length === 0) {
        return texts.map((text) => (text === '' ? [] : [text]));
    }

    const out: Drawn[][] = [];
    let start = 0;
    let next = 0;

    for (const text of texts) {
        const end = start + text.length;
        const drawn: Drawn[] = [];
        let plain = '';
        let at = start;

        while (next < runs.length && runs[next].start < end) {
            const run = runs[next];

            if (run.start > at) {
                plain += text.slice(at - start, run.start - start);
            }

            if (run.marker && run.start >= start) {
                if (run.asText) {
                    plain += markerPlainText(run.marker);
                } else {
                    if (plain !== '') {
                        drawn.push(plain);
                        plain = '';
                    }

                    drawn.push(run.marker);
                }
            }

            if (run.plain && run.start >= start) {
                plain += run.plain;
            }

            at = Math.min(run.end, end);

            if (run.end > end) {
                break;
            }

            next++;
        }

        plain += text.slice(at - start);

        if (plain !== '') {
            drawn.push(plain);
        }

        out.push(drawn);
        start = end;
    }

    return out;
}

const drawParts = (parts: Drawn[], still?: boolean) =>
    parts.map((part, index) =>
        typeof part === 'string' ? <Fragment key={index}>{part}</Fragment> : <MarkerChip key={index} marker={part} still={still} />,
    );

/**
 * Text with its hidden characters drawn as markers: for a label or a message as much as for code.
 * It draws at most `budget` markers (MAX_MARKERS_PER_TEXT unless its view gives it less of a pool),
 * and plain text past them. `still` draws a run of tag characters as a plain marker, not a button,
 * for text only a screen reader reads.
 */
export function Visible({ text, still, budget = MAX_MARKERS_PER_TEXT }: { text: string; still?: boolean; budget?: number }): ReactNode {
    return drawParts(cutPieces([text], hiddenRuns(text, { budget: Math.min(budget, MAX_MARKERS_PER_TEXT) }))[0], still);
}

const MAX_SAMPLE = 60;

/** A short plain-text sample of a run drawn past a budget, for the warning. */
function plainSample(marker: HiddenMarker): string {
    return marker.kind === 'tags' && marker.spells.length > MAX_SAMPLE ? `⟨tags: ${marker.spells.slice(0, MAX_SAMPLE)}…⟩` : markerPlainText(marker);
}

/** What the warning about hidden characters names, for its words. */
export type HiddenCharactersWarning = {
    /** The first marker, as drawn: `⟨U+202E⟩`. */
    example: string;
    /** How many runs past the budgets are drawn as plain text in their place; 0 for none. */
    drawnAsText: number;
    /** One of those, as drawn, such as `⟨U+0002⟩`; undefined when there is none to show. */
    sample: string | undefined;
    /** The most markers a view draws in its lines: 2,000. */
    perView: number;
    /** The most markers a label draws: 20. */
    perLabel: number;
};

/** The warning's facts, from the first marker found and the runs drawn as plain text past the budgets. */
export function hiddenCharactersWarning(first: HiddenMarker, asText?: { count: number; sample?: HiddenMarker }): HiddenCharactersWarning {
    return {
        example: markerText(first),
        drawnAsText: asText?.count ?? 0,
        sample: asText?.sample && plainSample(asText.sample),
        perView: MAX_MARKERS_PER_VIEW,
        perLabel: MAX_MARKERS_PER_TEXT,
    };
}

/** The warning's English. With `messages`, as a view with messages words it: they share a pool of their own. */
export function hiddenCharactersWords({ example, drawnAsText, sample, perView, perLabel }: HiddenCharactersWarning, messages = false): ReactNode {
    return (
        <>
            This text has hidden or bidirectional Unicode characters, or long runs of whitespace, which can make it read differently from what
            it holds. Each is shown as a marker, such as {example}.
            {drawnAsText > 0 && (
                <>
                    {' '}
                    {messages
                        ? `Past the first ${perView.toLocaleString('en-US')} markers in the lines, ${perView.toLocaleString('en-US')} in the messages, or ${perLabel} in a label or a message,`
                        : `Past the first ${perView.toLocaleString('en-US')} markers in the view, or ${perLabel} in a label,`}{' '}
                    {drawnAsText.toLocaleString('en-US')} more {drawnAsText === 1 ? 'is' : 'are'} drawn as plain text in their place
                    {sample !== undefined && <>, such as {sample}</>}.
                </>
            )}
        </>
    );
}

/**
 * The warning above a view whose text (or label, or message) has hidden or bidirectional
 * characters, or a run of whitespace wide enough to push text out of view; nothing when it has
 * none. A CRLF line break is not one, and a lone CR is. `first` is the first marker found. With runs
 * drawn as plain text past the view's or a label's budget, it says how many, and shows one.
 * `words`, when given, replaces the English (hiddenCharactersWords); undefined is none given, and null draws no notice.
 */
export function HiddenCharactersNotice({
    first,
    asText,
    messages = false,
    words,
}: {
    first: HiddenMarker | undefined;
    asText?: { count: number; sample?: HiddenMarker };
    /** Whether the view has messages, which share a pool of their own. */
    messages?: boolean;
    words?: ReactNode;
}): ReactNode {
    if (!first || words === null) {
        return null;
    }

    return (
        <p className="flex items-start gap-1.5 border-b bg-code-marker-warning/15 px-3 py-1.5 text-xs text-foreground">
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
            <span>{words === undefined ? hiddenCharactersWords(hiddenCharactersWarning(first, asText), messages) : words}</span>
        </p>
    );
}

/** A stretch of a line: a token, or part of one where a changed word starts or ends inside it. */
type Piece = { kind: CodeTokenKind; text: string; changed: boolean };

/** Cuts tokens at the edges of the changed words, so each piece is one kind and either changed or not. */
function pieces(tokens: CodeToken[], marks: WordSegment[] | undefined): Piece[] {
    if (!marks) {
        return tokens.map((token) => ({ ...token, changed: false }));
    }

    const out: Piece[] = [];
    let mark = 0;
    let markLeft = marks[0]?.text.length ?? Infinity;

    for (const token of tokens) {
        let text = token.text;

        while (text.length > 0) {
            const take = Math.min(text.length, markLeft);
            out.push({ kind: token.kind, text: text.slice(0, take), changed: marks[mark]?.changed ?? false });
            text = text.slice(take);
            markLeft -= take;

            if (markLeft === 0) {
                mark++;
                markLeft = marks[mark]?.text.length ?? Infinity;
            }
        }
    }

    return out;
}

/**
 * One line as the views draw it, worked out once: its tokens cut where changed words start and end
 * and where markers go, the runs of changed and unchanged pieces, how many columns it draws (plain
 * text to tab stops, a marker as wide as its text), and whether all its plain text is narrow, so
 * that width can be trusted. Nothing in it depends on the view's width.
 */
export type LineModel = { runs: Piece[][]; drawnOf: Map<Piece, Drawn[]>; columns: number; narrow: boolean };

/**
 * Works out how a line's tokens draw (see LineModel). With `marks` from a word diff, the changed
 * words are their own pieces. The line draws at most `budget` markers (its share of the view's), and
 * its other runs as plain text. A joiner inside a YAML key is always marked. With `carriageReturn`,
 * a lone CR ends the line, and is marked at its end.
 */
export function lineModel(
    tokens: CodeToken[],
    { marks, budget = Infinity, carriageReturn = false }: { marks?: WordSegment[]; budget?: number; carriageReturn?: boolean } = {},
): LineModel {
    const line = carriageReturn ? [...tokens, { kind: 'text' as const, text: '\r' }] : tokens;
    const all = pieces(line, marks);
    const runs: Piece[][] = [];

    for (const piece of all) {
        const run = runs.at(-1);

        if (run && run[0].changed === piece.changed) {
            run.push(piece);
        } else {
            runs.push([piece]);
        }
    }

    const texts = all.map((piece) => piece.text);
    const drawn = cutPieces(texts, hiddenRuns(texts.join(''), { budget, keys: keyRanges(tokens) }));
    const narrow = drawn.every((parts) => parts.every((part) => typeof part !== 'string' || isNarrow(part)));

    return { runs, drawnOf: new Map(all.map((piece, index) => [piece, drawn[index]])), columns: drawnColumns(drawn), narrow };
}

/**
 * Draws one line from its model, in its colours. Changed words sit in `<del>` (removed) or `<ins>`
 * (added) on a stronger background. Memoised, so a view that draws again (on a resize, for its
 * right-edge cue) does not draw a line whose model has not changed.
 */
export const CodeLine = memo(function CodeLine({ model, markAs }: { model: LineModel; markAs?: 'added' | 'removed' }): ReactNode {
    const draw = (piece: Piece, index: number) => {
        const className = TOKEN_CLASSES[piece.kind];
        const parts = model.drawnOf.get(piece)!;

        if (parts.length === 0) {
            return null;
        }

        return className ? (
            <span key={index} className={className}>
                {drawParts(parts)}
            </span>
        ) : (
            <Fragment key={index}>{drawParts(parts)}</Fragment>
        );
    };

    return model.runs.map((run, index) => {
        if (!run[0].changed) {
            return <Fragment key={index}>{run.map(draw)}</Fragment>;
        }

        const Mark = markAs === 'removed' ? 'del' : 'ins';

        return (
            <Mark
                key={index}
                className={cn('rounded-xs underline underline-offset-2', markAs === 'removed' ? 'bg-diff-removed-word' : 'bg-diff-added-word')}
            >
                {run.map(draw)}
            </Mark>
        );
    });
});

/** Draws one line's tokens in their colours: lineModel, then CodeLine, for a view that keeps no models. */
export function CodeTokens({
    tokens,
    marks,
    markAs,
    budget = Infinity,
    carriageReturn = false,
}: {
    tokens: CodeToken[];
    marks?: WordSegment[];
    markAs?: 'added' | 'removed';
    budget?: number;
    carriageReturn?: boolean;
}): ReactNode {
    return <CodeLine model={lineModel(tokens, { marks, budget, carriageReturn })} markAs={markAs} />;
}
