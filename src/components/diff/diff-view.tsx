import { UnfoldVertical } from 'lucide-react';
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CodeLanguage, CodeToken } from '../../lib/code/tokens';
import { diffLines, diffWords, foldUnchanged, pairChanges } from '../../lib/diff/line-diff';
import type { DiffLine, FoldedRow, LineEnding, PairedRow, WordSegment } from '../../lib/diff/line-diff';
import { cn } from '../../lib/utils';
import { CodeTokens, codeLines } from '../code/code-tokens';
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

const ENDING_NAMES: Record<LineEnding, string> = { lf: 'LF', crlf: 'CRLF', mixed: 'mixed line endings', none: 'no line breaks' };

/** Whether the element is narrower than side by side needs, from a ResizeObserver; wide until measured. */
function useNarrow(): [React.RefObject<HTMLDivElement | null>, boolean] {
    const ref = useRef<HTMLDivElement | null>(null);
    const [narrow, setNarrow] = useState(false);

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

type Sides = {
    oldTokens: CodeToken[][];
    newTokens: CodeToken[][];
    marks: Map<DiffLine, WordSegment[]>;
};

/** A line's code: its tokens, its changed words, and a note when it has no final newline. */
function LineCode({ line, sides }: { line: DiffLine; sides: Sides }) {
    const tokens = line.kind === 'added' ? sides.newTokens[line.newNumber - 1] : sides.oldTokens[line.oldNumber - 1];

    return (
        <>
            <CodeTokens
                tokens={tokens ?? [{ kind: 'text', text: line.text }]}
                marks={sides.marks.get(line)}
                markAs={line.kind === 'removed' ? 'removed' : 'added'}
            />
            {line.kind !== 'equal' && line.noNewline && (
                <>
                    {' '}
                    <span className="font-sans text-code-line-number italic">No newline at end of file</span>
                </>
            )}
        </>
    );
}

/** A row that stands for folded unchanged lines, with a button that shows them. */
function FoldRow({ count, columns, onShow }: { count: number; columns: number; onShow: () => void }) {
    return (
        <tr className="bg-muted/50">
            <td colSpan={columns} className="px-2 py-0.5">
                <button
                    type="button"
                    onClick={onShow}
                    className="inline-flex items-center gap-1.5 rounded-sm px-1 font-sans text-xs text-foreground outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                    <UnfoldVertical aria-hidden className="size-3.5" />
                    Show {count} unchanged lines
                </button>
            </td>
        </tr>
    );
}

/** The folded rows as table rows, each run of shown lines drawn by `draw`. */
function renderRows(rows: FoldedRow[], expanded: Set<number>, columns: number, expand: (id: number) => void, draw: (lines: DiffLine[]) => ReactNode) {
    const out: ReactNode[] = [];
    let run: DiffLine[] = [];
    const flush = () => {
        if (run.length > 0) {
            out.push(<Fragment key={`run-${out.length}`}>{draw(run)}</Fragment>);
            run = [];
        }
    };

    for (const row of rows) {
        if (row.kind === 'line') {
            run.push(row.line);
        } else if (expanded.has(row.id)) {
            run.push(...row.lines);
        } else {
            flush();
            out.push(<FoldRow key={`fold-${row.id}`} count={row.lines.length} columns={columns} onShow={() => expand(row.id)} />);
        }
    }

    flush();

    return out;
}

/**
 * Two versions of a text compared line by line: unified or side by side, with line numbers for
 * both sides, changed words marked inside changed lines, and long unchanged runs folded. Change is
 * never shown by colour alone: each changed line has a + or − and says "added" or "removed" to a
 * screen reader.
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
    const [rootRef, narrow] = useNarrow();
    const chosen = heldMode ?? ownMode;
    const shown: DiffViewMode = narrow ? 'unified' : chosen;
    const diff = useMemo(() => diffLines(oldText, newText), [oldText, newText]);
    const folded = useMemo(() => foldUnchanged(diff.lines, context), [diff, context]);
    const [expanded, setExpanded] = useState<{ for: FoldedRow[]; ids: Set<number> }>({ for: folded, ids: new Set() });
    const expandedIds = expanded.for === folded ? expanded.ids : new Set<number>();
    const sides = useMemo<Sides>(() => {
        const marks = new Map<DiffLine, WordSegment[]>();

        for (const row of pairChanges(diff.lines)) {
            if (row.old?.kind === 'removed' && row.new?.kind === 'added') {
                const words = diffWords(row.old.text, row.new.text);

                if (words) {
                    marks.set(row.old, words.old);
                    marks.set(row.new, words.new);
                }
            }
        }

        return { oldTokens: codeLines(oldText, language), newTokens: codeLines(newText, language), marks };
    }, [diff, oldText, newText, language]);

    const name = `Changes${label ? ` to ${label}` : ''} from ${oldLabel} to ${newLabel}`;
    const endingsDiffer = diff.endings.old !== 'none' && diff.endings.new !== 'none' && diff.endings.old !== diff.endings.new;
    const endingsNote = `${oldLabel} uses ${ENDING_NAMES[diff.endings.old]} and ${newLabel} uses ${ENDING_NAMES[diff.endings.new]}.`;

    const changeMode = (next: string) => {
        if (next !== 'unified' && next !== 'split') {
            return;
        }

        if (heldMode === undefined) {
            setOwnMode(next);
        }

        onModeChange?.(next);
    };

    const expand = (id: number) => setExpanded({ for: folded, ids: new Set([...expandedIds, id]) });

    const unifiedRows = (lines: DiffLine[]) =>
        lines.map((line, index) => (
            <tr key={index} data-kind={line.kind} className={ROW_BACKGROUND[line.kind]}>
                <td className={NUMBER_CELL}>{line.oldNumber}</td>
                <td className={NUMBER_CELL}>{line.newNumber}</td>
                <td className={MARK_CELL}>
                    <ChangeMark line={line} />
                </td>
                <td className={CODE_CELL}>
                    <LineCode line={line} sides={sides} />
                </td>
            </tr>
        ));

    const splitSide = (line: DiffLine | undefined, side: 'old' | 'new') => {
        // A side with no line here (the other side added or removed one) is greyed across its cells.
        const background = line ? ROW_BACKGROUND[line.kind] : 'bg-muted/40';

        return (
            <>
                <td className={cn(NUMBER_CELL, background, side === 'new' && 'border-l')}>{side === 'old' ? line?.oldNumber : line?.newNumber}</td>
                <td className={cn(MARK_CELL, background)}>
                    <ChangeMark line={line} />
                </td>
                <td className={cn(CODE_CELL, 'w-1/2', background)}>{line && <LineCode line={line} sides={sides} />}</td>
            </>
        );
    };

    const splitRows = (lines: DiffLine[]) =>
        pairChanges(lines).map((row: PairedRow, index) => (
            <tr key={index}>
                {splitSide(row.old, 'old')}
                {splitSide(row.new, 'new')}
            </tr>
        ));

    return (
        <div ref={rootRef} className={cn('flex min-h-0 flex-col overflow-hidden rounded-md border bg-background text-sm text-foreground', className)}>
            <span id={nameId} className="sr-only">
                {name}
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1">
                {label && <span className="min-w-0 truncate font-medium">{label}</span>}
                <span className="text-code-line-number">
                    {oldLabel} → {newLabel}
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
            {diff.identical ? (
                <p className="px-3 py-2">{endingsDiffer ? `No changes. Only the line endings differ: ${endingsNote}` : 'No changes.'}</p>
            ) : (
                <>
                    {endingsDiffer && <p className="border-b px-3 py-1 text-xs">The line endings differ: {endingsNote}</p>}
                    <div role="region" aria-labelledby={nameId} tabIndex={0} className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                        <table aria-labelledby={nameId} data-mode={shown} className="w-full border-collapse font-mono text-xs leading-5 [tab-size:4]">
                            <thead className="sr-only">
                                {shown === 'unified' ? (
                                    <tr>
                                        <th scope="col">{oldLabel} line</th>
                                        <th scope="col">{newLabel} line</th>
                                        <th scope="col">Change</th>
                                        <th scope="col">Code</th>
                                    </tr>
                                ) : (
                                    <tr>
                                        <th scope="col">{oldLabel} line</th>
                                        <th scope="col">Change</th>
                                        <th scope="col">{oldLabel}</th>
                                        <th scope="col">{newLabel} line</th>
                                        <th scope="col">Change</th>
                                        <th scope="col">{newLabel}</th>
                                    </tr>
                                )}
                            </thead>
                            <tbody>
                                {renderRows(folded, expandedIds, shown === 'unified' ? 4 : 6, expand, shown === 'unified' ? unifiedRows : splitRows)}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </div>
    );
}
