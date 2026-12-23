import { ChevronDown, CircleX, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { countProblems, groupProblems, isProblem, lineOf, problemsSummary, severityOf } from '../../lib/problems/problems';
import type { Problem, ProblemGroup, ProblemSeverity, ProblemTarget } from '../../lib/problems/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../collapsible';
import { markHiddenCharacters } from '../../lib/hidden-characters';

export type ProblemsListProps = {
    /** In the order to show them; groups follow the order each element first appears in. */
    problems: readonly Problem[];
    /**
     * Called with a problem's element and the problem when it is clicked, or on Enter or Space,
     * so the host can select that node or edge, or focus that field. Without it, problems are text.
     */
    onSelect?: (target: ProblemTarget, problem: Problem) => void;
    /** With no problems: `message` (the default) says No problems; `hidden` shows nothing. */
    empty?: 'message' | 'hidden';
    /** Whether the heading folds the list. On by default; the count stays in view either way. */
    collapsible?: boolean;
    /** Whether the list starts open, when the host does not hold `open`. Open by default. */
    defaultOpen?: boolean;
    /** The list's open state, when the host holds it. */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** The heading's level, to fit the page's outline. 2 by default. */
    headingLevel?: 2 | 3 | 4 | 5 | 6;
    /** The name of the group of problems about the whole rather than one element. `General` by default. */
    wholeLabel?: string;
    /** Classes for the list's outer box, such as its margin. Dropped while `empty="hidden"` shows nothing, so it takes no space. */
    className?: string;
};

// Badges, not coloured text: the theme's warning is too light to read as text on a light card.
const SEVERITY: Record<ProblemSeverity, { word: string; Icon: typeof CircleX; variant: 'destructive' | 'warning' }> = {
    error: { word: 'Error', Icon: CircleX, variant: 'destructive' },
    warning: { word: 'Warning', Icon: TriangleAlert, variant: 'warning' },
};

/*
 | Focus is an outline of the foreground colour, well over 3:1 on the card in both themes, not the
 | theme's faint ring. Tailwind 4's outline-none sets the style to none, hence outline-solid; and
 | forced colours keep an outline where they drop a ring's shadow.
 */
const FOCUS = 'outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground';

/** How many rows the list draws at first, and how many more each press of its button adds. */
const PAGE = 500;

/** The groups cut to their first `limit` rows, counted across the groups in order, each with the number of its first row. */
function firstRows(groups: readonly ProblemGroup[], limit: number): (ProblemGroup & { first: number })[] {
    const shown: (ProblemGroup & { first: number })[] = [];
    let first = 0;

    for (const group of groups) {
        if (first >= limit) break;

        const problems = group.problems.slice(0, limit - first);

        shown.push({ ...group, problems, first });
        first += problems.length;
    }

    return shown;
}

/** A piece of a problem's data, when it is text; problems that arrive as JSON are not checked by the types. */
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** A row's key: its place, then its id when that is text or a number. Any other id, such as an object from JSON, is left out. */
const rowKey = (index: number, id: unknown) => `${index}:${typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)) ? id : ''}`;

/**
 * A piece of the host's data: isolated, so its direction cannot reorder the text beside it, with the
 * characters that draw as nothing shown as marks, and cut to 500 characters, of which at most the
 * first 10,000 code units are read (see markHiddenCharacters).
 * A span with `dir="auto"` and `unicode-bidi: isolate` isolates as `<bdi>` does, as #26's components have it.
 */
function Data({ children }: { children: string }) {
    // Marked once for each text, not on every draw of the list.
    const shown = useMemo(() => markHiddenCharacters(children), [children]);

    return (
        <span dir="auto" className="[unicode-bidi:isolate]">
            {shown}
        </span>
    );
}

/**
 * Announces `summary`, with `announce`, once each time it changes after the first draw: an unchanged
 * count is never read out again, however often the list draws. The first summary, on the first
 * render or at hydration, is only noted, so a page that loads with problems is not talked over.
 */
function useAnnouncement(summary: string, announce: (text: string) => void) {
    const last = useRef<string | null>(null);

    useEffect(() => {
        if (last.current === null) {
            last.current = summary;
            return;
        }

        if (last.current === summary) return;
        last.current = summary;
        announce(summary);
    }, [summary, announce]);
}

/**
 * Why something cannot be saved: each problem with its severity in words, grouped by the element it
 * is about, under a heading that counts them. With `onSelect`, a problem about an element is a
 * button that takes the host to it.
 */
export function ProblemsList({
    problems,
    onSelect,
    empty = 'message',
    collapsible = true,
    defaultOpen = true,
    open,
    onOpenChange,
    headingLevel = 2,
    wholeLabel = 'General',
    className,
}: ProblemsListProps) {
    const headingId = useId();
    // Entries that are not problems, such as null or a hole, are left out of the count and the rows alike.
    const entries = useMemo(() => problems.filter(isProblem), [problems]);
    const counts = useMemo(() => countProblems(entries), [entries]);
    const groups = useMemo(() => groupProblems(entries), [entries]);
    const [limit, setLimit] = useState(PAGE);
    const shown = useMemo(() => firstRows(groups, limit), [groups, limit]);
    const drawn = Math.min(limit, counts.total);
    const [focusRow, setFocusRow] = useState<number | null>(null);
    const listRef = useRef<HTMLUListElement>(null);
    const summary = problemsSummary(counts);
    // What the status region says last: a new count, or how many a press of Show more left shown.
    const [announcement, setAnnouncement] = useState('');

    useAnnouncement(summary, setAnnouncement);
    const [localOpen, setLocalOpen] = useState(defaultOpen);
    const isOpen = open ?? localOpen;
    const Heading = `h${headingLevel}` as const;
    const hasProblems = counts.total > 0;
    const shows = hasProblems || empty === 'message';
    const folds = collapsible && hasProblems;

    const setOpen = (next: boolean) => {
        if (open === undefined) setLocalOpen(next);
        onOpenChange?.(next);
    };

    // Focus stays on the button while it stays, and the status region says how many are now shown,
    // as the button's name does not change; when it goes, focus goes to the first row it drew.
    const showMore = () => {
        if (limit + PAGE >= counts.total) setFocusRow(limit);
        else setAnnouncement(`${limit + PAGE} of ${counts.total} shown`);
        setLimit(limit + PAGE);
    };

    useEffect(() => {
        if (focusRow === null) return;

        const row = listRef.current?.querySelector<HTMLElement>(`[data-row="${focusRow}"]`);

        (row?.querySelector<HTMLElement>('button') ?? row)?.focus();
    }, [focusRow]);

    const list = hasProblems && (
        <>
            <ul ref={listRef} className="divide-y divide-border">
                {shown.map((group) => (
                    <ProblemGroupItem
                        key={group.key}
                        target={group.target}
                        problems={group.problems}
                        first={group.first}
                        focusRow={focusRow}
                        wholeLabel={wholeLabel}
                        onSelect={onSelect}
                    />
                ))}
            </ul>
            {drawn < counts.total && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2">
                    <button type="button" onClick={showMore} className={cn('rounded-md px-1.5 py-1 text-start font-medium hover:bg-accent', FOCUS)}>
                        Show {Math.min(PAGE, counts.total - drawn)} more
                    </button>
                    <span className="text-xs text-muted-foreground">
                        {drawn} of {counts.total} shown
                    </span>
                </div>
            )}
        </>
    );

    return (
        // With nothing to show, only the live region is drawn, in a box that takes no space and
        // drops the host's class; the same region stays, so the change to problems is heard.
        <div data-slot="problems-list" className={shows ? cn('text-sm', className) : 'contents'}>
            {shows && (
                <section aria-labelledby={headingId} className="rounded-lg border bg-card text-card-foreground">
                    <Collapsible open={folds ? isOpen : true} onOpenChange={setOpen}>
                        <Heading id={headingId} className="text-sm font-semibold">
                            {folds ? (
                                <CollapsibleTrigger className={cn('flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start hover:bg-accent', FOCUS)}>
                                    {summary}
                                    <ChevronDown
                                        aria-hidden="true"
                                        className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', isOpen && 'rotate-180')}
                                    />
                                </CollapsibleTrigger>
                            ) : (
                                <span className="block px-3 py-2">{summary}</span>
                            )}
                        </Heading>
                        {list && <CollapsibleContent className="border-t">{list}</CollapsibleContent>}
                    </Collapsible>
                </section>
            )}
            <p role="status" aria-live="polite" className="sr-only">
                {announcement}
            </p>
        </div>
    );
}

function ProblemGroupItem({
    target,
    problems,
    first,
    focusRow,
    wholeLabel,
    onSelect,
}: {
    target?: ProblemTarget;
    problems: Problem[];
    /** The list-wide number of the group's first row. */
    first: number;
    /** The row the list sent focus to, which takes focus even when it is text. */
    focusRow: number | null;
    wholeLabel: string;
    onSelect?: ProblemsListProps['onSelect'];
}) {
    const labelId = useId();
    const kind = target && text(target.kind);
    const label = target && text(target.label);
    // The list is named by the kind and label alone; the colon after them is only for its buttons.
    const listLabel = target ? [kind && `${labelId}-kind`, label && `${labelId}-name`].filter(Boolean).join(' ') || undefined : labelId;

    return (
        <li className="px-3 py-2">
            <p id={labelId} className="mb-1 min-w-0 break-words text-xs font-medium text-muted-foreground">
                {target ? (
                    <>
                        {kind && (
                            <span id={`${labelId}-kind`} className="uppercase tracking-wide">
                                <Data>{kind}</Data>
                            </span>
                        )}
                        {kind && label && ' '}
                        {label && (
                            <span id={`${labelId}-name`} className="text-foreground">
                                <Data>{label}</Data>
                            </span>
                        )}
                        {/* For the buttons' names, `Stage review: To: …`. Drawn at no size, not sr-only: Chromium puts a
                            space before an element that is not inline in a name, as sr-only's absolute one is. */}
                        {(kind || label) && <span className="text-[0px]">:</span>}
                    </>
                ) : (
                    wholeLabel
                )}
            </p>
            <ul aria-labelledby={listLabel} className="space-y-1">
                {problems.map((problem, index) => (
                    // The place first, so a host's id can neither equal another row's key nor repeat
                    // one; the rows hold no state of their own.
                    <li
                        key={rowKey(index, problem.id)}
                        data-row={first + index}
                        tabIndex={first + index === focusRow && !(target && onSelect) ? -1 : undefined}
                        className={first + index === focusRow ? cn('rounded-md', FOCUS) : undefined}
                    >
                        {target && onSelect ? (
                            // Named from the text drawn for it, the group's label among it, so no copy of
                            // the label is drawn in each button: `Error Stage review: To: No stage is named ship.`
                            <button
                                type="button"
                                onClick={() => onSelect(target, problem)}
                                aria-labelledby={[`${labelId}-${index}-severity`, labelId, `${labelId}-${index}-text`, lineOf(problem) !== undefined && `${labelId}-${index}-line`]
                                    .filter(Boolean)
                                    .join(' ')}
                                className={cn('group w-full rounded-md px-1.5 py-1 text-start hover:bg-accent', FOCUS)}
                            >
                                <ProblemText problem={problem} id={`${labelId}-${index}`} />
                            </button>
                        ) : (
                            <div className="px-1.5 py-1">
                                <ProblemText problem={problem} />
                            </div>
                        )}
                    </li>
                ))}
            </ul>
        </li>
    );
}

/** A problem's severity in words, its field and message, and its line; with `id`, each part has an id that starts with it, for a button's name. */
function ProblemText({ problem, id }: { problem: Problem; id?: string }) {
    const { word, Icon, variant } = SEVERITY[severityOf(problem)];
    const field = text(problem.field);
    const message = text(problem.message);
    const line = lineOf(problem);

    return (
        // Two columns, so a long message wraps beside its badge rather than under it.
        <span className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-0.5">
            <Badge variant={variant} id={id && `${id}-severity`}>
                <Icon aria-hidden="true" />
                {word}
            </Badge>
            <span id={id && `${id}-text`} className="min-w-0 break-words">
                {field && (
                    <span className="font-medium">
                        <Data>{field}</Data>
                        {': '}
                    </span>
                )}
                {message !== undefined && <Data>{message}</Data>}
            </span>
            {line !== undefined && (
                // The muted colour is 4.34:1 on the hover's accent in light, so a hovered problem's line takes the accent's own foreground.
                <span id={id && `${id}-line`} className="col-start-2 text-xs text-muted-foreground group-hover:text-accent-foreground">
                    line {line}
                </span>
            )}
        </span>
    );
}
