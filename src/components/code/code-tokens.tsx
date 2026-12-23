import { TriangleAlert } from 'lucide-react';
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { MAX_MARKERS_PER_LINE, MAX_MARKERS_PER_VIEW, firstHiddenMarker, hiddenRuns, markerSpoken, markerText, markerTitle } from '../../lib/code/hidden-characters';
import type { HiddenMarker, HiddenRun, MarkerPlan } from '../../lib/code/hidden-characters';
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
 * A run of tag characters, as a button. The chip shows the first 60 characters they spell, and
 * its popover the whole text, which is drawn only while the popover is open.
 */
function TagsChip({ marker }: { marker: Extract<HiddenMarker, { kind: 'tags' }> }) {
    return (
        <Popover>
            <PopoverTrigger
                data-hidden-character="tags"
                title={markerTitle(marker)}
                className={cn(CHIP, 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foreground')}
            >
                <span aria-hidden="true">{markerText(marker)}</span>
                <span className="sr-only">{markerSpoken(marker)}</span>
            </PopoverTrigger>
            <PopoverContent aria-label="Text spelled in tag characters" className="w-96 max-w-[calc(100vw-2rem)] p-3 font-sans text-xs">
                <p className="mb-1.5 text-muted-foreground">{marker.count.toLocaleString('en-US')} tag characters, which draw as nothing, spell:</p>
                <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-muted px-2 py-1 font-mono">{marker.spells}</p>
            </PopoverContent>
        </Popover>
    );
}

const CARRIAGE_RETURN: HiddenMarker = { kind: 'character', code: 'U+000D', name: 'carriage return', count: 1 };

/** The marker at the end of a line that a lone CR ends: YAML breaks the line there, but it draws as nothing. */
export function CarriageReturnMarker(): ReactNode {
    return <MarkerChip marker={CARRIAGE_RETURN} />;
}

/** A piece of a line as drawn: plain text, or a marker. */
type Drawn = string | HiddenMarker;

/**
 * Cuts the pieces of one line into plain text and markers, from the line's hidden runs (found on
 * the whole line, so a joiner between two pieces is judged by both its neighbours). A marker is
 * drawn in the piece its run starts in. Characters past the line's cap are left out, and the plain
 * text on either side of them is joined, so a long line can't turn into thousands of text nodes.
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
                if (plain !== '') {
                    drawn.push(plain);
                    plain = '';
                }

                drawn.push(run.marker);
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
 * `still` draws a run of tag characters as a plain marker, not a button, for text only a screen
 * reader reads.
 */
export function Visible({ text, still }: { text: string; still?: boolean }): ReactNode {
    return drawParts(cutPieces([text], hiddenRuns(text))[0], still);
}

/**
 * The warning above a view whose text (or label, or message) has hidden or bidirectional
 * characters; nothing when it has none. A CRLF line break is not one, and a lone CR is. With a
 * `plan` that summarizes lines past the view's cap on markers, it counts what those lines hold.
 */
export function HiddenCharactersNotice({ texts, plan }: { texts: string[]; plan?: MarkerPlan }): ReactNode {
    const first = texts.map(firstHiddenMarker).find((found) => found !== undefined);

    if (!first) {
        return null;
    }

    return (
        <p className="flex items-start gap-1.5 border-b bg-code-marker-warning/15 px-3 py-1.5 text-xs text-foreground">
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
            <span>
                This text has hidden or bidirectional Unicode characters, which can make it read differently from what it holds. Each is
                shown as a marker, such as {markerText(first)}.
                {plan && plan.lines > 0 && (
                    <>
                        {' '}
                        Past the first {MAX_MARKERS_PER_VIEW.toLocaleString('en-US')} markers, each line has one marker that counts its hidden characters (
                        {plan.hidden.toLocaleString('en-US')} on {plan.lines.toLocaleString('en-US')} {plan.lines === 1 ? 'line' : 'lines'}).
                    </>
                )}
            </span>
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
 * Draws one line's tokens in their colours. With `marks` from a word diff, the changed words sit
 * in `<del>` (removed) or `<ins>` (added) on a stronger background. With `summarize` (a line past
 * the view's cap on markers), one marker counts the line's hidden characters.
 */
export function CodeTokens({
    tokens,
    marks,
    markAs,
    summarize = false,
}: {
    tokens: CodeToken[];
    marks?: WordSegment[];
    markAs?: 'added' | 'removed';
    summarize?: boolean;
}): ReactNode {
    const all = pieces(tokens, marks);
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
    const drawn = cutPieces(texts, hiddenRuns(texts.join(''), MAX_MARKERS_PER_LINE, summarize));
    const drawnOf = new Map(all.map((piece, index) => [piece, drawn[index]]));

    const draw = (piece: Piece, index: number) => {
        const className = TOKEN_CLASSES[piece.kind];
        const parts = drawnOf.get(piece)!;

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

    return runs.map((run, index) => {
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
}
