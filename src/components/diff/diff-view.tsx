import { UnfoldVertical } from 'lucide-react';
import { Fragment, memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CodeLanguage, CodeToken } from '../../lib/code/tokens';
import { firstHiddenMarker, planMarkers } from '../../lib/code/hidden-markers';
import { diffLines, foldUnchanged, markChangedWords, openFolds, pairChanges } from '../../lib/diff/line-diff';
import type { DiffLine, FoldedRow, LineEnding, PairedRow, ShownRow, WordSegment } from '../../lib/diff/line-diff';
import { withDefaults } from '../../lib/labels';
import { cn } from '../../lib/utils';
import {
    CharacterProbe,
    CodeLine,
    CodeTokens,
    EdgeCue,
    HiddenCharactersNotice,
    LINES_PER_PAGE,
    ShowMoreLines,
    Visible,
    codeLines,
    firstHiddenInCode,
    hiddenCharactersWarning,
    hiddenCharactersWords,
    keyRanges,
    lineModel,
    lineText,
    overflow,
    pastEdgeWords,
    showMoreWords,
    textsDrawnAsText,
    useEdge,
} from '../code/code-tokens';
import type { HiddenCharactersWarning, LineModel } from '../code/code-tokens';
import { ToggleGroup, ToggleGroupItem } from '../toggle-group';

export type DiffViewMode = 'unified' | 'split';

export type DiffViewProps = {
    oldText: string;
    newText: string;
    /** Names the old side, such as "v6". */
    oldLabel: string;
    /** Names the new side, such as "v7". */
    newLabel: string;
    /** Names what is compared, such as "flow.yaml". */
    label?: string;
    /** Colours both sides. Without one, they are shown as plain text. */
    language?: CodeLanguage;
    /** The mode to start in when the host does not hold it. Defaults to unified. */
    defaultMode?: DiffViewMode;
    /** The mode, when the host holds it; pair with `onModeChange`. */
    mode?: DiffViewMode;
    onModeChange?: (mode: DiffViewMode) => void;
    /** Unchanged lines kept next to each change; longer unchanged runs fold. Defaults to 3. */
    context?: number;
    /** The words the view writes itself, not to be confused with `label`; each one left out is the English. */
    labels?: Partial<DiffViewLabels>;
    className?: string;
};

/**
 * The words `DiffView` writes itself. A word that takes a number or a name is
 * a function of it. Numbers come as numbers. The side labels come as the view
 * draws them, with any hidden characters as markers: nodes to place in what
 * the function returns, such as `<>Ligne de {side}</>`, not to write into a
 * string. The markers themselves (`⟨U+202F⟩`, their titles and what a screen
 * reader hears for them), which `CodeView` draws too, stay English.
 */
export type DiffViewLabels = {
    /** The diff's name, for a screen reader; `label` is null without one: `Changes to flow.yaml from v6 to v7`. */
    name: (oldLabel: ReactNode, newLabel: ReactNode, label: ReactNode | null) => ReactNode;
    /** The two sides in the header: `v6 → v7`. The arrow points from the old side to the new, so a right-to-left page may turn it. */
    sides: (oldLabel: ReactNode, newLabel: ReactNode) => ReactNode;
    /** The lines added and removed, for a screen reader: `2 added, 1 removed`. */
    summary: (added: number, removed: number) => string;
    /**
     * The warning above a text with hidden or bidirectional characters, or long runs of whitespace: `This text has hidden
     * or bidirectional Unicode characters, … Each is shown as a marker, such as ⟨U+202E⟩.` When runs past the budgets
     * (`perView` markers in the lines, `perLabel` in a label) are drawn as plain text, it also says how many, and shows
     * `sample`. When it gives null, the warning is not drawn, and the characters are still marked; when it gives
     * undefined, as from a branch it missed, the English is drawn.
     */
    hiddenCharacters: (warning: HiddenCharactersWarning) => ReactNode;
    /** An added line's change, for a screen reader: `added`. */
    added: string;
    /** A removed line's change, for a screen reader: `removed`. */
    removed: string;
    /** The layout switch's name: `Layout`. */
    layout: string;
    /** One column: `Unified`. */
    unified: string;
    /** Side by side: `Side by side`. */
    split: string;
    /** Why side by side is off in a narrow view, for a screen reader: `Side by side needs a wider view.` */
    splitNeedsWidth: string;
    /** Identical texts: `No changes.` */
    noChanges: string;
    /** Texts that differ only in their line endings: `No changes. Only the line endings differ: ` and the note. */
    onlyEndingsDiffer: (note: ReactNode) => ReactNode;
    /** Line endings that differ beside changed lines: `The line endings differ: ` and the note. */
    endingsDiffer: (note: ReactNode) => ReactNode;
    /** The note when both sides use one kind: `2 lines end differently in v6 and v7, which both use mixed line endings.` */
    endingsDifferOn: (count: number, oldLabel: ReactNode, newLabel: ReactNode, ending: string) => ReactNode;
    /** The note when the sides use two kinds: `v6 uses CRLF and v7 uses LF.` */
    endingsUse: (oldLabel: ReactNode, oldEnding: string, newLabel: ReactNode, newEnding: string) => ReactNode;
    /** A kind of line ending, as the notes name it: `LF`, `CRLF`, `CR`, `mixed line endings` or `no line breaks`. */
    lineEnding: (ending: LineEnding) => string;
    /** The note on a diff that ran out of time: `This diff is approximate: …`. */
    approximate: string;
    /** The note on changed lines marked whole: `Some changed lines are marked whole: …`. */
    wordsApproximate: string;
    /** The note on rows not drawn yet: `Only the first 5,000 of 5,003 rows are drawn, … 3 changed lines are not drawn yet.` */
    rowsCut: (drawn: number, all: number, changedLeft: number) => string;
    /** A fold's button: `Show 6 unchanged lines`. */
    showUnchanged: (count: number) => string;
    /** The button that draws more, in rows side by side: `Show 5,000 more lines`. */
    showMore: (count: number, unit: 'line' | 'row') => string;
    /** The cue on a row past the right edge, as its title and for a screen reader: `Line 2 continues past the right edge (240 columns)`. */
    pastEdge: (line: number, columns: number) => string;
    /** The note on a changed last line with no final newline: `No newline at end of file`. */
    noNewline: string;
    /** A line number column's header, for a screen reader: `v6 line`. */
    lineColumn: (side: ReactNode) => ReactNode;
    /** The change column's header, for a screen reader: `Change`. */
    changeColumn: string;
    /** The code column's header in one column, for a screen reader: `Code`. */
    codeColumn: string;
};

/** Below this width, side by side is too cramped and the view shows unified. */
export const SPLIT_MIN_WIDTH = 720;

const ENDING_NAMES: Record<LineEnding, string> = { lf: 'LF', crlf: 'CRLF', cr: 'CR', mixed: 'mixed line endings', none: 'no line breaks' };

const count = (value: number) => value.toLocaleString('en-US');

const LABELS: DiffViewLabels = {
    name: (oldLabel, newLabel, label) => (
        <>
            Changes{label !== null && <> to {label}</>} from {oldLabel} to {newLabel}
        </>
    ),
    sides: (oldLabel, newLabel) => (
        <>
            {oldLabel} → {newLabel}
        </>
    ),
    summary: (added, removed) => `${added} added, ${removed} removed`,
    hiddenCharacters: (warning) => hiddenCharactersWords(warning),
    added: 'added',
    removed: 'removed',
    layout: 'Layout',
    unified: 'Unified',
    split: 'Side by side',
    splitNeedsWidth: 'Side by side needs a wider view.',
    noChanges: 'No changes.',
    onlyEndingsDiffer: (note) => <>No changes. Only the line endings differ: {note}</>,
    endingsDiffer: (note) => <>The line endings differ: {note}</>,
    endingsDifferOn: (lines, oldLabel, newLabel, ending) => (
        <>
            {count(lines)} {lines === 1 ? 'line ends' : 'lines end'} differently in {oldLabel} and {newLabel}, which both use {ending}.
        </>
    ),
    endingsUse: (oldLabel, oldEnding, newLabel, newEnding) => (
        <>
            {oldLabel} uses {oldEnding} and {newLabel} uses {newEnding}.
        </>
    ),
    lineEnding: (ending) => ENDING_NAMES[ending],
    approximate:
        'This diff is approximate: the texts were too far apart to compare exactly in time, so some unchanged lines may show as removed and added.',
    wordsApproximate: 'Some changed lines are marked whole: marking their changed words would take too long.',
    rowsCut: (drawn, all, changedLeft) =>
        `Only the first ${count(drawn)} of ${count(all)} rows are drawn, so the page stays quick: the button after them shows more. ` +
        (changedLeft > 0 ? `${count(changedLeft)} changed ${changedLeft === 1 ? 'line is' : 'lines are'} not drawn yet.` : 'Every changed line is drawn.'),
    showUnchanged: (lines) => `Show ${lines} unchanged lines`,
    showMore: (rows, unit) => showMoreWords(rows, unit),
    pastEdge: pastEdgeWords,
    noNewline: 'No newline at end of file',
    lineColumn: (side) => <>{side} line</>,
    changeColumn: 'Change',
    codeColumn: 'Code',
};

/** The words a row draws, which its memo compares. */
type RowWords = Pick<DiffViewLabels, 'added' | 'removed' | 'noNewline'>;

/**
 * Whether the element is narrower than side by side needs, from a ResizeObserver; wide until
 * measured. The same observer, the view's only one, tells `onResize` of each resize.
 */
function useNarrow(onResize: (rows: boolean) => void): [React.RefObject<HTMLDivElement | null>, boolean] {
    const ref = useRef<HTMLDivElement | null>(null);
    const [narrow, setNarrow] = useState(false);
    const resized = useRef(onResize);
    resized.current = onResize;

    useEffect(() => {
        const element = ref.current;

        if (!element) {
            return;
        }

        const observer = new ResizeObserver((entries) => {
            const width = entries.at(-1)?.contentRect.width;

            if (width !== undefined && width > 0) {
                setNarrow(width < SPLIT_MIN_WIDTH);
            }

            resized.current(false);
        });
        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    return [ref, narrow];
}

/** The + or − of a changed line, with its change in words for a screen reader. */
function ChangeMark({ line, words }: { line: DiffLine | undefined; words: RowWords }) {
    if (!line || line.kind === 'equal') {
        return null;
    }

    return (
        <>
            <span aria-hidden="true">{line.kind === 'added' ? '+' : '−'}</span>
            <span className="sr-only">{words[line.kind]}</span>
        </>
    );
}

const ROW_BACKGROUND = { equal: undefined, added: 'bg-diff-added', removed: 'bg-diff-removed' };
const NUMBER_CELL = 'w-px select-none whitespace-nowrap px-2 text-right align-top tabular-nums text-code-line-number';
const MARK_CELL = 'w-px select-none px-1 text-center align-top text-foreground';
const CODE_CELL = 'whitespace-pre pr-4 align-top';
// Side by side, each side keeps half the width, so a long line wraps inside its own side.
const SPLIT_CODE_CELL = 'whitespace-pre-wrap [overflow-wrap:anywhere] pr-4 align-top';

type Tokens = { old: CodeToken[][]; new: CodeToken[][] };

type Sides = {
    tokens: Tokens;
    marks: Map<DiffLine, WordSegment[]>;
    /** How many markers each drawn line may draw: its share of the view's, in the order the rows are drawn. */
    budgets: Map<DiffLine, number>;
};

/** A line's tokens: a removed line's as the old version reads, an unchanged or added line's as the new version reads. */
const tokensOf = (line: DiffLine, tokens: Tokens): CodeToken[] =>
    (line.kind === 'removed' ? tokens.old[line.oldNumber - 1] : tokens.new[line.newNumber - 1]) ?? [{ kind: 'text', text: line.text }];

/** A row as drawn: a line in one column, a pair of lines side by side, or a closed fold. */
type Row = { kind: 'line'; line: DiffLine } | { kind: 'pair'; row: PairedRow } | { kind: 'fold'; id: number; lines: DiffLine[] };

/** The rows of a diff in a layout, after folding. */
function rowsOf(shown: ShownRow[], mode: DiffViewMode): Row[] {
    const rows: Row[] = [];

    for (const run of shown) {
        if (run.kind === 'fold') {
            rows.push(run);
        } else if (mode === 'unified') {
            for (const line of run.lines) {
                rows.push({ kind: 'line', line });
            }
        } else {
            for (const row of pairChanges(run.lines)) {
                rows.push({ kind: 'pair', row });
            }
        }
    }

    return rows;
}

/** The lines a row draws, each once. */
const linesOf = (row: Row): DiffLine[] =>
    row.kind === 'line' ? [row.line] : row.kind === 'fold' ? [] : row.row.old === row.row.new ? [row.row.old!] : [row.row.old, row.row.new].filter((line) => line !== undefined);

/**
 * The rows drawn: the first `limit` rows of lines, with the folds among them. Also how many rows
 * there are in all, how many are left, how many changed lines those hold, and the first line left.
 */
function cutRows(rows: Row[], limit: number) {
    let drawnRows = 0;
    let at = 0;

    for (; at < rows.length; at++) {
        if (rows[at].kind !== 'fold') {
            if (drawnRows === limit) {
                break;
            }

            drawnRows++;
        }
    }

    let left = 0;
    let changedLeft = 0;
    let firstLeft: DiffLine | undefined;

    for (let index = at; index < rows.length; index++) {
        const lines = linesOf(rows[index]);

        if (lines.length > 0) {
            left++;
            firstLeft ??= lines[0];
            changedLeft += lines.filter((line) => line.kind !== 'equal').length;
        }
    }

    return { drawn: rows.slice(0, at), all: drawnRows + left, left, changedLeft, firstLeft };
}

/**
 * Plans the markers of the rows drawn, in order: one column draws each line once, and side by side
 * draws an unchanged line twice, so it takes its markers twice. Folded lines and rows not drawn yet
 * take none.
 */
function planRows(rows: Row[], tokens: Tokens) {
    const order: DiffLine[] = [];
    const weights: number[] = [];

    for (const row of rows) {
        for (const line of linesOf(row)) {
            order.push(line);
            weights.push(row.kind === 'pair' && line.kind === 'equal' ? 2 : 1);
        }
    }

    const drawn = order.map((line) => (line.carriageReturn ? [...tokensOf(line, tokens), { kind: 'text' as const, text: '\r' }] : tokensOf(line, tokens)));
    const plan = planMarkers(drawn.map(lineText), { weight: (index) => weights[index], keys: (index) => keyRanges(drawn[index]) });

    return { budgets: new Map(order.map((line, index) => [line, plan.budgets[index]])), asText: plan.asText, sample: plan.sample };
}

/**
 * A line's code: its tokens, its changed words, and a note when it has no final newline. A removed
 * line is coloured as the old version reads; an unchanged or added line as the new version reads.
 */
function LineCode({ line, sides, side, words }: { line: DiffLine; sides: Sides; side: 'old' | 'new'; words: RowWords }) {
    // Side by side, a lone CR is marked only on the side whose line it ends.
    const carriageReturn = line.carriageReturn !== undefined && (line.carriageReturn === 'both' || line.carriageReturn === side);

    return (
        <>
            <CodeTokens
                tokens={tokensOf(line, sides.tokens)}
                marks={sides.marks.get(line)}
                markAs={line.kind === 'removed' ? 'removed' : 'added'}
                budget={sides.budgets.get(line) ?? 0}
                carriageReturn={carriageReturn}
            />
            <NoNewline line={line} words={words} />
        </>
    );
}

/** The note on a changed last line that has no final newline. */
function NoNewline({ line, words }: { line: DiffLine; words: RowWords }) {
    return line.kind !== 'equal' && line.noNewline ? (
        <>
            {' '}
            <span className="select-none font-sans text-code-line-number italic">{words.noNewline}</span>
        </>
    ) : null;
}

/** The key a unified row's code cell has for its drawn width, when the view reads it (data-measure). */
const measureKey = (line: DiffLine) => `${line.oldNumber ?? ''}:${line.newNumber ?? ''}`;

/**
 * One line in one column, as a row: both line numbers, the + or −, its code from its model, and the
 * right-edge cue, in the words `cue` gives, when it draws past the region's edge. Memoised on plain
 * values, the line's model and the view's row words, so when the region resizes only the rows whose
 * cue comes or goes draw again, and not their code (CodeLine).
 */
const UnifiedRow = memo(function UnifiedRow({
    line,
    model,
    focusTarget,
    cue,
    words,
}: {
    line: DiffLine;
    model: LineModel;
    focusTarget: boolean;
    cue: string | undefined;
    words: RowWords;
}) {
    return (
        <tr data-kind={line.kind} {...focusProps(focusTarget, ROW_BACKGROUND[line.kind])}>
            <td className={NUMBER_CELL}>{line.oldNumber}</td>
            <td className={NUMBER_CELL}>{line.newNumber}</td>
            <td className={MARK_CELL}>
                <ChangeMark line={line} words={words} />
            </td>
            {/* A row with characters outside the narrow set may draw wider than it counts: the view reads its drawn width (data-measure). */}
            <td className={CODE_CELL} data-measure={model.narrow ? undefined : measureKey(line)}>
                <CodeLine model={model} markAs={line.kind === 'removed' ? 'removed' : 'added'} />
                <NoNewline line={line} words={words} />
                {cue !== undefined && <EdgeCue words={cue} />}
            </td>
        </tr>
    );
});

/**
 * Makes the row of the line to focus reachable by script, marks it for the effect that focuses it, and shows its focus.
 * outline-none sets the outline style to none, so focus-visible:outline-solid gives it back.
 */
function focusProps(target: boolean, className?: string) {
    return {
        className: cn(className, target && 'outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground'),
        ...(target ? { tabIndex: -1, 'data-focus-target': '' } : {}),
    };
}

/** A row that stands for folded unchanged lines, with a button, in `words`, that shows them. */
function FoldRow({ words, columns, onShow }: { words: string; columns: number; onShow: () => void }) {
    return (
        <tr className="select-none bg-muted/50">
            <td colSpan={columns} className="px-2 py-0.5">
                <button
                    type="button"
                    onClick={onShow}
                    className="inline-flex items-center gap-1.5 rounded-sm px-1 font-sans text-xs text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-foreground"
                >
                    <UnfoldVertical aria-hidden className="size-3.5" />
                    {words}
                </button>
            </td>
        </tr>
    );
}

/**
 * Two versions of a text compared line by line: unified or side by side, with line numbers for
 * both sides, changed words marked inside changed lines, and long unchanged runs folded. Change is
 * never shown by colour alone: each changed line has a + or − and says "added" or "removed" to a
 * screen reader. It draws the first LINES_PER_PAGE rows after folding, and a button draws as many
 * more each time.
 */
export function DiffView({
    oldText,
    newText,
    oldLabel,
    newLabel,
    label,
    language,
    defaultMode = 'unified',
    mode: heldMode,
    onModeChange,
    context = 3,
    labels,
    className,
}: DiffViewProps) {
    const words = withDefaults(LABELS, labels);
    // Strings, so a host that passes new labels on each render draws no row again for it.
    const rowWords = useMemo<RowWords>(
        () => ({ added: words.added, removed: words.removed, noNewline: words.noNewline }),
        [words.added, words.removed, words.noNewline],
    );
    const nameId = useId();
    const narrowNoteId = useId();
    const [ownMode, setOwnMode] = useState<DiffViewMode>(defaultMode);
    const region = useRef<HTMLDivElement>(null);
    const probe = useRef<HTMLSpanElement>(null);
    // The view's one ResizeObserver tells the edge's measure of each resize (see useEdge below).
    const measureOnResize = useRef<(rows: boolean) => void>(() => {});
    const [rootRef, narrow] = useNarrow((rows) => measureOnResize.current(rows));
    const chosen = heldMode ?? ownMode;
    const shown: DiffViewMode = narrow ? 'unified' : chosen;
    // In one column, a row wider than the region gets a cue at its right edge. Side by side wraps each
    // line inside its half, so none needs one, and the view measures nothing there.
    const [edge, measureEdge] = useEdge(region, probe, 'tr[data-kind] > td:last-child', shown === 'unified');
    measureOnResize.current = measureEdge;

    const diff = useMemo(() => diffLines(oldText, newText), [oldText, newText]);
    const folded = useMemo(() => foldUnchanged(diff.lines, context), [diff, context]);
    const [expanded, setExpanded] = useState<{ for: FoldedRow[]; ids: Set<number> }>({ for: folded, ids: new Set() });
    const expandedIds = useMemo(() => (expanded.for === folded ? expanded.ids : new Set<number>()), [expanded, folded]);
    // One word-mark budget for the whole diff, so a big rewrite can't stall the render.
    const marked = useMemo(() => markChangedWords(diff.lines), [diff]);
    const tokens = useMemo<Tokens>(() => ({ old: codeLines(oldText, language), new: codeLines(newText, language) }), [oldText, newText, language]);
    // The rows drawn: a page of them after folding, and another for each press of the button after them.
    const rows = useMemo(() => rowsOf(openFolds(folded, expandedIds), shown), [folded, expandedIds, shown]);
    const [pages, setPages] = useState<{ for: FoldedRow[]; rows: number }>({ for: folded, rows: LINES_PER_PAGE });
    const rowLimit = pages.for === folded ? pages.rows : LINES_PER_PAGE;
    const cut = useMemo(() => cutRows(rows, rowLimit), [rows, rowLimit]);
    // The view draws at most MAX_MARKERS_PER_VIEW markers over the rows it draws, and plain text after them.
    const plan = useMemo(() => planRows(cut.drawn, tokens), [cut, tokens]);
    const sides = useMemo<Sides>(() => ({ tokens, marks: marked.marks, budgets: plan.budgets }), [tokens, marked, plan]);
    const notice = useMemo(() => {
        const sideLabels = [oldLabel, newLabel, label ?? ''];
        const texts = textsDrawnAsText(sideLabels);

        return {
            first: firstHiddenInCode(oldText, tokens.old) ?? firstHiddenInCode(newText, tokens.new) ?? sideLabels.map((text) => firstHiddenMarker(text)).find(Boolean),
            asText: { count: plan.asText + texts.count, sample: plan.sample ?? texts.sample },
        };
    }, [oldText, newText, tokens, oldLabel, newLabel, label, plan]);
    // The first line an opened fold shows takes focus, as the button that was focused has gone. Each
    // opening is a new request, and the effect focuses once for it: a later render that moves the
    // line to another row (a new layout, a narrower view, a new context) leaves focus alone.
    const [focusRequest, setFocusRequest] = useState<{ line: DiffLine } | null>(null);
    const focusLine = focusRequest?.line ?? null;
    const table = useRef<HTMLTableElement>(null);

    useEffect(() => {
        if (focusRequest) {
            table.current?.querySelector<HTMLElement>('tr[data-focus-target]')?.focus();
        }
    }, [focusRequest]);

    // How each unified line draws, worked out once: nothing in it depends on the region's width.
    const models = useMemo(() => {
        const out = new Map<DiffLine, LineModel>();

        for (const row of cut.drawn) {
            if (row.kind === 'line') {
                out.set(
                    row.line,
                    lineModel(tokensOf(row.line, tokens), {
                        marks: marked.marks.get(row.line),
                        budget: plan.budgets.get(row.line) ?? 0,
                        carriageReturn: row.line.carriageReturn !== undefined,
                    }),
                );
            }
        }

        return out;
    }, [cut, tokens, marked, plan]);

    // Measured before the first paint and when the drawn rows or the layout change, in a layout
    // effect, as the line numbers before the code can widen and new rows may need reading.
    useLayoutEffect(() => {
        measureEdge(true);
    }, [models, shown, measureEdge]);

    const numberWidth = `calc(${String(Math.max(tokens.old.length, tokens.new.length)).length}ch + 1rem)`;

    // Two sides that mix their line endings in the same way can still end the same lines differently.
    const { old: oldEnding, new: newEnding, differOn } = diff.endings;
    const sameKind = oldEnding === newEnding;
    const endingsDiffer = (oldEnding !== 'none' && newEnding !== 'none' && !sameKind) || differOn > 0;
    const endingsNote = sameKind
        ? words.endingsDifferOn(differOn, <Visible text={oldLabel} />, <Visible text={newLabel} />, words.lineEnding(oldEnding))
        : words.endingsUse(<Visible text={oldLabel} />, words.lineEnding(oldEnding), <Visible text={newLabel} />, words.lineEnding(newEnding));

    const changeMode = (next: string) => {
        if (next !== 'unified' && next !== 'split') {
            return;
        }

        if (heldMode === undefined) {
            setOwnMode(next);
        }

        onModeChange?.(next);
    };

    const expand = (id: number, first: DiffLine) => {
        setExpanded({ for: folded, ids: new Set(expandedIds).add(id) });
        setFocusRequest({ line: first });
    };
    const showMore = () => {
        setPages({ for: folded, rows: rowLimit + LINES_PER_PAGE });

        if (cut.firstLeft) {
            setFocusRequest({ line: cut.firstLeft });
        }
    };
    const unifiedRow = (line: DiffLine) => {
        const model = models.get(line)!;
        const columns = overflow(model, measureKey(line), edge);

        return (
            <UnifiedRow
                key={`line-${line.oldNumber ?? ''}-${line.newNumber ?? ''}`}
                line={line}
                model={model}
                focusTarget={line === focusLine}
                cue={columns === undefined ? undefined : words.pastEdge((line.kind === 'removed' ? line.oldNumber : line.newNumber) ?? 0, columns)}
                words={rowWords}
            />
        );
    };

    const splitSide = (line: DiffLine | undefined, side: 'old' | 'new') => {
        // A side with no line here (the other side added or removed one) is greyed across its cells.
        const background = line ? ROW_BACKGROUND[line.kind] : 'bg-muted/40';

        return (
            <>
                <td className={cn(NUMBER_CELL, background, side === 'new' && 'border-l')}>{side === 'old' ? line?.oldNumber : line?.newNumber}</td>
                <td className={cn(MARK_CELL, background)}>
                    <ChangeMark line={line} words={rowWords} />
                </td>
                <td className={cn(SPLIT_CODE_CELL, background)}>{line && <LineCode line={line} sides={sides} side={side} words={rowWords} />}</td>
            </>
        );
    };

    const splitRow = (row: PairedRow) => (
        <tr key={`pair-${row.old?.oldNumber ?? ''}-${row.new?.newNumber ?? ''}`} {...focusProps(focusLine !== null && (row.old === focusLine || row.new === focusLine))}>
            {splitSide(row.old, 'old')}
            {splitSide(row.new, 'new')}
        </tr>
    );

    return (
        <div ref={rootRef} className={cn('flex min-h-0 flex-col overflow-hidden rounded-md border bg-background text-sm text-foreground', className)}>
            <span id={nameId} className="sr-only select-none">
                {words.name(<Visible text={oldLabel} still />, <Visible text={newLabel} still />, label ? <Visible text={label} still /> : null)}
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1">
                {label && (
                    <span className="min-w-0 truncate font-medium">
                        <Visible text={label} />
                    </span>
                )}
                <span className="text-code-line-number">{words.sides(<Visible text={oldLabel} />, <Visible text={newLabel} />)}</span>
                {!diff.identical && (
                    <span className="font-mono text-xs tabular-nums">
                        <span aria-hidden="true">
                            +{diff.added} −{diff.removed}
                        </span>
                        <span className="sr-only">{words.summary(diff.added, diff.removed)}</span>
                    </span>
                )}
                {!diff.identical && (
                    <ToggleGroup type="single" size="sm" variant="outline" value={shown} onValueChange={changeMode} aria-label={words.layout} className="ml-auto">
                        <ToggleGroupItem value="unified" className="px-2.5">
                            {words.unified}
                        </ToggleGroupItem>
                        <ToggleGroupItem value="split" disabled={narrow} aria-describedby={narrow ? narrowNoteId : undefined} className="px-2.5">
                            {words.split}
                        </ToggleGroupItem>
                    </ToggleGroup>
                )}
                {narrow && (
                    <span id={narrowNoteId} className="sr-only">
                        {words.splitNeedsWidth}
                    </span>
                )}
            </div>
            {notice.first && (
                <HiddenCharactersNotice first={notice.first} asText={notice.asText} words={words.hiddenCharacters(hiddenCharactersWarning(notice.first, notice.asText))} />
            )}
            {diff.identical ? (
                <p className="px-3 py-2">{endingsDiffer ? words.onlyEndingsDiffer(endingsNote) : words.noChanges}</p>
            ) : (
                <>
                    {endingsDiffer && <p className="border-b px-3 py-1 text-xs">{words.endingsDiffer(endingsNote)}</p>}
                    {diff.approximate && <p className="border-b px-3 py-1 text-xs">{words.approximate}</p>}
                    {marked.approximate && <p className="border-b px-3 py-1 text-xs">{words.wordsApproximate}</p>}
                    {cut.left > 0 && <p className="border-b px-3 py-1 text-xs">{words.rowsCut(cut.all - cut.left, cut.all, cut.changedLeft)}</p>}
                    <div
                        ref={region}
                        role="region"
                        aria-labelledby={nameId}
                        tabIndex={0}
                        className="relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-inset"
                    >
                        <CharacterProbe probe={probe} />
                        <table
                            ref={table}
                            aria-labelledby={nameId}
                            data-mode={shown}
                            className={cn('w-full border-collapse font-mono text-xs leading-5 [tab-size:4]', shown === 'split' && 'table-fixed')}
                        >
                            {shown === 'split' && (
                                // Fixed widths for the numbers and marks, the same on both sides, leave the two code columns equal halves of the rest.
                                <colgroup>
                                    {(['old', 'new'] as const).map((side) => (
                                        <Fragment key={side}>
                                            <col style={{ width: numberWidth }} />
                                            <col style={{ width: 'calc(1ch + 0.5rem)' }} />
                                            <col />
                                        </Fragment>
                                    ))}
                                </colgroup>
                            )}
                            <thead className="sr-only select-none">
                                {shown === 'unified' ? (
                                    <tr>
                                        <th scope="col">{words.lineColumn(<Visible text={oldLabel} still />)}</th>
                                        <th scope="col">{words.lineColumn(<Visible text={newLabel} still />)}</th>
                                        <th scope="col">{words.changeColumn}</th>
                                        <th scope="col">{words.codeColumn}</th>
                                    </tr>
                                ) : (
                                    <tr>
                                        <th scope="col">{words.lineColumn(<Visible text={oldLabel} still />)}</th>
                                        <th scope="col">{words.changeColumn}</th>
                                        <th scope="col">
                                            <Visible text={oldLabel} still />
                                        </th>
                                        <th scope="col">{words.lineColumn(<Visible text={newLabel} still />)}</th>
                                        <th scope="col">{words.changeColumn}</th>
                                        <th scope="col">
                                            <Visible text={newLabel} still />
                                        </th>
                                    </tr>
                                )}
                            </thead>
                            <tbody>
                                {cut.drawn.map((row) =>
                                    row.kind === 'line' ? (
                                        unifiedRow(row.line)
                                    ) : row.kind === 'pair' ? (
                                        splitRow(row.row)
                                    ) : (
                                        <FoldRow
                                            key={`fold-${row.id}`}
                                            words={words.showUnchanged(row.lines.length)}
                                            columns={shown === 'unified' ? 4 : 6}
                                            onShow={() => expand(row.id, row.lines[0])}
                                        />
                                    ),
                                )}
                                {cut.left > 0 && (
                                    <tr className="select-none bg-muted/50">
                                        <td colSpan={shown === 'unified' ? 4 : 6} className="px-2 py-0.5">
                                            <ShowMoreLines
                                                count={Math.min(LINES_PER_PAGE, cut.left)}
                                                onShow={showMore}
                                                words={words.showMore(Math.min(LINES_PER_PAGE, cut.left), shown === 'unified' ? 'line' : 'row')}
                                            />
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </div>
    );
}
