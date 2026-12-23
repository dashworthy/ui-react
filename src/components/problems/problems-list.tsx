import { ChevronDown, CircleX, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { countProblems, groupProblems, problemsSummary, severityOf } from '../../lib/problems/problems';
import type { Problem, ProblemSeverity, ProblemTarget } from '../../lib/problems/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../collapsible';
import { markHiddenCharacters } from './hidden-characters';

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

/** A piece of a problem's data, when it is text; problems that arrive as JSON are not checked by the types. */
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

const targetName = (target: ProblemTarget) => {
    const kind = text(target.kind);
    const label = text(target.label) ?? '';

    return markHiddenCharacters(kind ? `${kind} ${label}` : label);
};

/**
 * A piece of the host's data: isolated, so its direction cannot reorder the text beside it, and with
 * its bidi controls and zero-width characters shown as marks. A span, not `<bdi>`, which jsdom does
 * not draw inline, so accessible names there gained stray spaces.
 */
function Data({ children }: { children: string }) {
    return (
        <span dir="auto" className="[unicode-bidi:isolate]">
            {markHiddenCharacters(children)}
        </span>
    );
}

/**
 * Announces `summary` once each time it changes after the first draw, and on the first draw only
 * when there are problems: an unchanged count is never read out again, however often the list draws.
 */
function useAnnouncement(summary: string, total: number) {
    const [announcement, setAnnouncement] = useState('');
    const last = useRef<string | null>(null);

    useEffect(() => {
        const first = last.current === null;

        if (last.current === summary) return;
        last.current = summary;
        if (!first || total > 0) setAnnouncement(summary);
    }, [summary, total]);

    return announcement;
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
    const counts = countProblems(problems);
    const summary = problemsSummary(counts);
    const announcement = useAnnouncement(summary, counts.total);
    const [localOpen, setLocalOpen] = useState(defaultOpen);
    const isOpen = open ?? localOpen;
    const Heading = `h${headingLevel}` as const;
    const hasProblems = counts.total > 0;
    const folds = collapsible && hasProblems;

    const setOpen = (next: boolean) => {
        if (open === undefined) setLocalOpen(next);
        onOpenChange?.(next);
    };

    const list = hasProblems && (
        <ul className="divide-y divide-border">
            {groupProblems(problems).map((group) => (
                <ProblemGroupItem
                    key={group.key}
                    target={group.target}
                    problems={group.problems}
                    wholeLabel={wholeLabel}
                    onSelect={onSelect}
                />
            ))}
        </ul>
    );

    return (
        <div data-slot="problems-list" className={cn('text-sm', className)}>
            {(hasProblems || empty === 'message') && (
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
    wholeLabel,
    onSelect,
}: {
    target?: ProblemTarget;
    problems: Problem[];
    wholeLabel: string;
    onSelect?: ProblemsListProps['onSelect'];
}) {
    const labelId = useId();

    return (
        <li className="px-3 py-2">
            <p id={labelId} className="mb-1 text-xs font-medium text-muted-foreground">
                {target ? (
                    <>
                        {text(target.kind) && (
                            <span className="uppercase tracking-wide">
                                <Data>{text(target.kind)!}</Data>{' '}
                            </span>
                        )}
                        <span className="text-foreground">
                            <Data>{text(target.label) ?? ''}</Data>
                        </span>
                    </>
                ) : (
                    wholeLabel
                )}
            </p>
            <ul aria-labelledby={labelId} className="space-y-1">
                {problems.map((problem, index) => (
                    // The place first, so a host's id can neither equal another row's key nor repeat
                    // one; the rows hold no state of their own.
                    <li key={`${index}:${problem.id ?? ''}`}>
                        {target && onSelect ? (
                            <button
                                type="button"
                                onClick={() => onSelect(target, problem)}
                                className={cn('w-full rounded-md px-1.5 py-1 text-start hover:bg-accent', FOCUS)}
                            >
                                <ProblemText problem={problem} where={targetName(target)} />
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

/** A problem's severity in words, its field and message, and its line; `where` names its element to a screen reader. */
function ProblemText({ problem, where }: { problem: Problem; where?: string }) {
    const { word, Icon, variant } = SEVERITY[severityOf(problem)];
    const field = text(problem.field);
    const message = text(problem.message);

    return (
        // Two columns, so a long message wraps beside its badge rather than under it.
        <span className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-0.5">
            <Badge variant={variant}>
                <Icon aria-hidden="true" />
                {word}
            </Badge>
            {where && <span className="sr-only"> {where}: </span>}
            <span className="min-w-0 break-words">
                {field && (
                    <span className="font-medium">
                        <Data>{field}</Data>
                        {': '}
                    </span>
                )}
                {message !== undefined && <Data>{message}</Data>}
            </span>
            {problem.line !== undefined && <span className="col-start-2 text-xs text-muted-foreground">line {problem.line}</span>}
        </span>
    );
}
