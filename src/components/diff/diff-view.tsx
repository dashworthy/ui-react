import { UnfoldVertical } from 'lucide-react';
import { Fragment, memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CodeLanguage, CodeToken } from '../../lib/code/tokens';
import { firstHiddenMarker, planMarkers } from '../../lib/code/hidden-markers';
import { diffLines, foldUnchanged, markChangedWords, openFolds, pairChanges } from '../../lib/diff/line-diff';
import type { DiffLine, FoldedRow, LineEnding, PairedRow, ShownRow, WordSegment } from '../../lib/diff/line-diff';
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
    keyRanges,
    lineModel,
    lineText,
    overflow,
    textsDrawnAsText,
    useEdge,
} from '../code/code-tokens';
import type { LineModel } from '../code/code-tokens';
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
    className?: string;
};

/** Below this width, side by side is too cramped and the view shows unified. */
export const SPLIT_MIN_WIDTH = 720;

const ENDING_NAMES: Record<LineEnding, string> = { lf: 'LF', crlf: 'CRLF', cr: 'CR', mixed: 'mixed line endings', none: 'no line breaks' };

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
function ChangeMark({ line }: { line: DiffLine | undefined }) {
    if (!line || line.kind === 'equal') {
        return null;
    }

    return (
        <>
            <span aria-hidden="true">{line.kind === 'added' ? '+' : '−'}</span>
            <span className="sr-only">{line.kind}</span>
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

const count = (value: number) => value.toLocaleString('en-US');

/**
 * A line's code: its tokens, its changed words, and a note when it has no final newline. A removed
 * line is coloured as the old version reads; an unchanged or added line as the new version reads.
 */
function LineCode({ line, sides, side }: { line: DiffLine; sides: Sides; side: 'old' | 'new' }) {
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
            <NoNewline line={line} />
        </>
    );
}

/** The note on a changed last line that has no final newline. */
function NoNewline({ line }: { line: DiffLine }) {
    return line.kind !== 'equal' && line.noNewline ? (
        <>
            {' '}
            <span className="select-none font-sans text-code-line-number italic">No newline at end of file</span>
        </>
    ) : null;
}

/** The key a unified row's code cell has for its drawn width, when the view reads it (data-measure). */
const measureKey = (line: DiffLine) => `${line.oldNumber ?? ''}:${line.newNumber ?? ''}`;

/**
 * One line in one column, as a row: both line numbers, the + or −, its code from its model, and the
 * right-edge cue when it draws `cue` columns, past the region's edge. Memoised on plain values and
 * the line's model, so when the region resizes only the rows whose cue comes or goes draw again,
 * and not their code (CodeLine).
 */
const UnifiedRow = memo(function UnifiedRow({ line, model, focusTarget, cue }: { line: DiffLine; model: LineModel; focusTarget: boolean; cue: number | undefined }) {
    return (
        <tr data-kind={line.kind} {...focusProps(focusTarget, ROW_BACKGROUND[line.kind])}>
            <td className={NUMBER_CELL}>{line.oldNumber}</td>
            <td className={NUMBER_CELL}>{line.newNumber}</td>
            <td className={MARK_CELL}>
                <ChangeMark line={line} />
            </td>
            {/* A row with characters outside the narrow set may draw wider than it counts: the view reads its drawn width (data-measure). */}
            <td className={CODE_CELL} data-measure={model.narrow ? undefined : measureKey(line)}>
                <CodeLine model={model} markAs={line.kind === 'removed' ? 'removed' : 'added'} />
                <NoNewline line={line} />
                {cue !== undefined && <EdgeCue line={(line.kind === 'removed' ? line.oldNumber : line.newNumber) ?? 0} columns={cue} />}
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

/** A row that stands for folded unchanged lines, with a button that shows them. */
function FoldRow({ count, columns, onShow }: { count: number; columns: number; onShow: () => void }) {
    return (
        <tr className="select-none bg-muted/50">
            <td colSpan={columns} className="px-2 py-0.5">
                <button
                    type="button"
                    onClick={onShow}
                    className="inline-flex items-center gap-1.5 rounded-sm px-1 font-sans text-xs text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-foreground"
                >
                    <UnfoldVertical aria-hidden className="size-3.5" />
                    Show {count} unchanged lines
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
    className,
}: DiffViewProps) {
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
    const words = useMemo(() => markChangedWords(diff.lines), [diff]);
    const tokens = useMemo<Tokens>(() => ({ old: codeLines(oldText, language), new: codeLines(newText, language) }), [oldText, newText, language]);
    // The rows drawn: a page of them after folding, and another for each press of the button after them.
    const rows = useMemo(() => rowsOf(openFolds(folded, expandedIds), shown), [folded, expandedIds, shown]);
    const [pages, setPages] = useState<{ for: FoldedRow[]; rows: number }>({ for: folded, rows: LINES_PER_PAGE });
    const rowLimit = pages.for === folded ? pages.rows : LINES_PER_PAGE;
    const cut = useMemo(() => cutRows(rows, rowLimit), [rows, rowLimit]);
    // The view draws at most MAX_MARKERS_PER_VIEW markers over the rows it draws, and plain text after them.
    const plan = useMemo(() => planRows(cut.drawn, tokens), [cut, tokens]);
    const sides = useMemo<Sides>(() => ({ tokens, marks: words.marks, budgets: plan.budgets }), [tokens, words, plan]);
    const notice = useMemo(() => {
        const labels = [oldLabel, newLabel, label ?? ''];
        const texts = textsDrawnAsText(labels);

        return {
            first: firstHiddenInCode(oldText, tokens.old) ?? firstHiddenInCode(newText, tokens.new) ?? labels.map((text) => firstHiddenMarker(text)).find(Boolean),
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
                        marks: words.marks.get(row.line),
                        budget: plan.budgets.get(row.line) ?? 0,
                        carriageReturn: row.line.carriageReturn !== undefined,
                    }),
                );
            }
        }

        return out;
    }, [cut, tokens, words, plan]);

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
    const endingsNote = sameKind ? (
        <>
            {differOn.toLocaleString('en-US')} {differOn === 1 ? 'line ends' : 'lines end'} differently in <Visible text={oldLabel} /> and{' '}
            <Visible text={newLabel} />, which both use {ENDING_NAMES[oldEnding]}.
        </>
    ) : (
        <>
            <Visible text={oldLabel} /> uses {ENDING_NAMES[oldEnding]} and <Visible text={newLabel} /> uses {ENDING_NAMES[newEnding]}.
        </>
    );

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

        return (
            <UnifiedRow
                key={`line-${line.oldNumber ?? ''}-${line.newNumber ?? ''}`}
                line={line}
                model={model}
                focusTarget={line === focusLine}
                cue={overflow(model, measureKey(line), edge)}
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
                    <ChangeMark line={line} />
                </td>
                <td className={cn(SPLIT_CODE_CELL, background)}>{line && <LineCode line={line} sides={sides} side={side} />}</td>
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
                Changes
                {label && (
                    <>
                        {' '}
                        to <Visible text={label} still />
                    </>
                )}{' '}
                from <Visible text={oldLabel} still /> to <Visible text={newLabel} still />
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1">
                {label && (
                    <span className="min-w-0 truncate font-medium">
                        <Visible text={label} />
                    </span>
                )}
                <span className="text-code-line-number">
                    <Visible text={oldLabel} /> → <Visible text={newLabel} />
                </span>
                {!diff.identical && (
                    <span className="font-mono text-xs tabular-nums">
                        <span aria-hidden="true">
                            +{diff.added} −{diff.removed}
                        </span>
                        <span className="sr-only">
                            {diff.added} added, {diff.removed} removed
                        </span>
                    </span>
                )}
                {!diff.identical && (
                    <ToggleGroup type="single" size="sm" variant="outline" value={shown} onValueChange={changeMode} aria-label="Layout" className="ml-auto">
                        <ToggleGroupItem value="unified" className="px-2.5">
                            Unified
                        </ToggleGroupItem>
                        <ToggleGroupItem value="split" disabled={narrow} aria-describedby={narrow ? narrowNoteId : undefined} className="px-2.5">
                            Side by side
                        </ToggleGroupItem>
                    </ToggleGroup>
                )}
                {narrow && (
                    <span id={narrowNoteId} className="sr-only">
                        Side by side needs a wider view.
                    </span>
                )}
            </div>
            <HiddenCharactersNotice first={notice.first} asText={notice.asText} />
            {diff.identical ? (
                <p className="px-3 py-2">{endingsDiffer ? <>No changes. Only the line endings differ: {endingsNote}</> : 'No changes.'}</p>
            ) : (
                <>
                    {endingsDiffer && <p className="border-b px-3 py-1 text-xs">The line endings differ: {endingsNote}</p>}
                    {diff.approximate && (
                        <p className="border-b px-3 py-1 text-xs">
                            This diff is approximate: the texts were too far apart to compare exactly in time, so some unchanged lines may show as
                            removed and added.
                        </p>
                    )}
                    {words.approximate && (
                        <p className="border-b px-3 py-1 text-xs">Some changed lines are marked whole: marking their changed words would take too long.</p>
                    )}
                    {cut.left > 0 && (
                        <p className="border-b px-3 py-1 text-xs">
                            Only the first {count(cut.all - cut.left)} of {count(cut.all)} rows are drawn, so the page stays quick: the button after them shows
                            more.{' '}
                            {cut.changedLeft > 0
                                ? `${count(cut.changedLeft)} changed ${cut.changedLeft === 1 ? 'line is' : 'lines are'} not drawn yet.`
                                : 'Every changed line is drawn.'}
                        </p>
                    )}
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
                                        <th scope="col">
                                            <Visible text={oldLabel} still /> line
                                        </th>
                                        <th scope="col">
                                            <Visible text={newLabel} still /> line
                                        </th>
                                        <th scope="col">Change</th>
                                        <th scope="col">Code</th>
                                    </tr>
                                ) : (
                                    <tr>
                                        <th scope="col">
                                            <Visible text={oldLabel} still /> line
                                        </th>
                                        <th scope="col">Change</th>
                                        <th scope="col">
                                            <Visible text={oldLabel} still />
                                        </th>
                                        <th scope="col">
                                            <Visible text={newLabel} still /> line
                                        </th>
                                        <th scope="col">Change</th>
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
                                            count={row.lines.length}
                                            columns={shown === 'unified' ? 4 : 6}
                                            onShow={() => expand(row.id, row.lines[0])}
                                        />
                                    ),
                                )}
                                {cut.left > 0 && (
                                    <tr className="select-none bg-muted/50">
                                        <td colSpan={shown === 'unified' ? 4 : 6} className="px-2 py-0.5">
                                            <ShowMoreLines count={Math.min(LINES_PER_PAGE, cut.left)} onShow={showMore} noun={shown === 'unified' ? 'line' : 'row'} />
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
