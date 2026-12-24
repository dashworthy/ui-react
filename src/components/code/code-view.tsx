import { Check, CircleX, Copy, Info, TriangleAlert, WrapText } from 'lucide-react';
import { Fragment, memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent } from 'react';
import { MAX_MARKERS_PER_TEXT, MAX_MARKERS_PER_VIEW, firstHiddenMarker, planMarkers } from '../../lib/code/hidden-markers';
import { linesEndingInCarriageReturn } from '../../lib/code/tokens';
import type { CodeLanguage, CodeToken } from '../../lib/code/tokens';
import { cn } from '../../lib/utils';
import { Button } from '../button';
import { Toggle } from '../toggle';
import {
    CharacterProbe,
    CodeLine,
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
    pastEdgeWords,
    textsDrawnAsText,
    useEdge,
} from './code-tokens';
import type { LineModel } from './code-tokens';
import { useCopy } from './use-copy';

export type CodeMarkerSeverity = 'error' | 'warning' | 'info';

/** A message pinned to a line, such as a problem found when checking the code. Lines count from 1. */
export type CodeMarker = { line: number; severity: CodeMarkerSeverity; message: string };

export type CodeViewProps = {
    code: string;
    /** Names the code, such as "flow.yaml, v7". Shown in the header and used as the table's name. */
    label: string;
    /** Colours the code. Without one, the code is shown as plain text. */
    language?: CodeLanguage;
    /** Shows a Copy button. Defaults to true. */
    copyable?: boolean;
    /** Shows a toggle that wraps long lines. */
    wrapToggle?: boolean;
    /** Whether long lines start wrapped. */
    defaultWrap?: boolean;
    /** Lines to highlight, counting from 1. */
    highlightLines?: number[];
    /** A line to scroll into view and mark as the current one, as a `#L12` link would. */
    scrollToLine?: number;
    /**
     * Messages pinned to lines. A line that is not a whole number counts as the whole number below
     * it (2.7 is line 2). A marker outside the code, before line 1 or past the last line, is shown
     * after the last line, on its own.
     */
    markers?: CodeMarker[];
    className?: string;
};

const SEVERITY_ORDER: CodeMarkerSeverity[] = ['error', 'warning', 'info'];

/** At most this many messages show under one line (or after the code); one more row counts the rest. */
export const MAX_MESSAGES_PER_LINE = 100;

const SEVERITY_RANK: Record<CodeMarkerSeverity, number> = { error: 0, warning: 1, info: 2 };

/** A line's messages, errors first, then warnings, then notes, each in the order given: the cap then cuts the least severe. */
const bySeverity = (markers: CodeMarker[]) => [...markers].sort((a, b) => (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3));

/** The messages past the cap, by severity: "1 error, 2 notes". */
function severities(markers: CodeMarker[]): string {
    const words: Record<CodeMarkerSeverity, [string, string]> = { error: ['error', 'errors'], warning: ['warning', 'warnings'], info: ['note', 'notes'] };

    return SEVERITY_ORDER.map((level) => {
        const count = markers.filter((marker) => marker.severity === level).length;

        return count > 0 ? `${count.toLocaleString('en-US')} ${words[level][count === 1 ? 0 : 1]}` : '';
    })
        .filter(Boolean)
        .join(', ');
}

/** What the row past the cap says: "2 more messages on line 4: 1 error, 1 note". */
function moreMessages(hidden: CodeMarker[], where?: string): string {
    const count = `${hidden.length.toLocaleString('en-US')} more ${hidden.length === 1 ? 'message' : 'messages'}`;

    return `${where ? `${count} ${where}` : count}: ${severities(hidden)}`;
}

const SEVERITY: Record<CodeMarkerSeverity, { word: string; Icon: typeof CircleX; className: string }> = {
    // The bar, not the faint tint, is what sets a message apart from the panel: 3:1 or more in both themes.
    error: { word: 'Error', Icon: CircleX, className: 'border-code-marker-error bg-code-marker-error/10' },
    warning: { word: 'Warning', Icon: TriangleAlert, className: 'border-code-marker-warning bg-code-marker-warning/15' },
    info: { word: 'Note', Icon: Info, className: 'border-code-marker-info bg-code-marker-info/10' },
};

/**
 * Where an offset into a textarea's value falls in the code it holds: the value has LF for each CR
 * and CRLF of the code, so a CRLF is one character of the value and two of the code.
 */
function codeOffset(code: string, offset: number): number {
    let at = 0;

    for (let shown = 0; shown < offset && at < code.length; shown++) {
        at += code.startsWith('\r\n', at) ? 2 : 1;
    }

    return at;
}

/** Where a marker outside the code points: "Line 40 (past the end)", or "No line" for a line that is not a number. */
function placeOutside(marker: CodeMarker): string {
    const line = Math.floor(marker.line);

    return Number.isFinite(line) ? `Line ${line} (${line < 1 ? 'before the start' : 'past the end'})` : 'No line';
}

/**
 * A marker's message, with its severity as an icon and, for screen readers, in words, after where it
 * points when that is not its row's line. It draws at most `budget` markers: its share of the pool
 * all the view's messages share.
 */
function MarkerNote({ marker, place, className, budget }: { marker: CodeMarker; place?: string; className?: string; budget: number }) {
    const { word, Icon, className: severityClass } = SEVERITY[marker.severity];

    return (
        <div className={cn('flex select-none items-start gap-1.5 rounded-sm border-l-2 px-2 py-1 font-sans text-foreground', severityClass, className)}>
            <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
                <span className="sr-only">{word}:</span> {place && `${place}: `}
                <Visible text={marker.message} budget={budget} />
            </span>
        </div>
    );
}

/** A marker's message in a row of its own, under the line it is about. Memoised, so a view that draws again for its cue leaves it alone. */
const MarkerRow = memo(function MarkerRow({ marker, place, wrap, budget }: { marker: CodeMarker; place?: string; wrap: boolean; budget: number }) {
    return (
        <tr data-marker={marker.severity} className="select-none">
            <td />
            <td className={cn('py-1 pr-4', wrap ? 'whitespace-normal' : 'whitespace-nowrap')}>
                <MarkerNote marker={marker} place={place} budget={budget} />
            </td>
        </tr>
    );
});

/**
 * One line of the code as a row: its number, its code from its model, and the right-edge cue when
 * it draws `cue` columns, past the region's edge. Memoised on plain values, so when the region
 * resizes only the rows whose cue comes or goes draw again, and not their code (CodeLine).
 */
const CodeRow = memo(function CodeRow({
    number,
    model,
    wrap,
    highlighted,
    current,
    focusTarget,
    severity,
    cue,
    register,
}: {
    number: number;
    model: LineModel;
    wrap: boolean;
    highlighted: boolean;
    current: boolean;
    focusTarget: boolean;
    severity: CodeMarkerSeverity | undefined;
    cue: number | undefined;
    register: (number: number, row: HTMLTableRowElement | null) => void;
}) {
    return (
        <tr
            ref={(row) => register(number, row)}
            data-line={number}
            data-highlighted={highlighted || undefined}
            data-severity={severity}
            aria-current={current ? 'location' : undefined}
            tabIndex={focusTarget ? -1 : undefined}
            className={cn(
                (highlighted || current) && 'bg-code-highlight',
                // A bar in the gutter, as the tint alone is too faint to see: wider on the current line.
                current ? 'shadow-[inset_5px_0_0] shadow-code-key' : highlighted && 'shadow-[inset_3px_0_0] shadow-code-line-number',
                focusTarget && 'outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground',
            )}
        >
            <td className="w-px select-none whitespace-nowrap px-3 text-right align-top tabular-nums text-code-line-number">{number}</td>
            {/* A row with characters outside the narrow set may draw wider than it counts: the view reads its drawn width (data-measure). */}
            <td className={cn('pr-4 align-top', wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre')} data-measure={model.narrow ? undefined : number}>
                <CodeLine model={model} />
                {cue !== undefined && <EdgeCue words={pastEdgeWords(number, cue)} />}
                {highlighted && <span className="sr-only select-none"> (highlighted)</span>}
            </td>
        </tr>
    );
});

/** The row that stands for the messages past MAX_MESSAGES_PER_LINE on one line, or after the code, and names their severities. */
function MoreMessagesRow({ hidden, where }: { hidden: CodeMarker[]; where: string }) {
    return (
        <tr data-marker="more" className="select-none">
            <td />
            <td className="py-1 pr-4 font-sans text-code-line-number">{moreMessages(hidden, where)}</td>
        </tr>
    );
}

/**
 * A line's messages as rows, errors first, at most MAX_MESSAGES_PER_LINE of them, then one row
 * that counts the rest by severity. Messages outside the code say where they point, so none reads
 * as one on the last line. `budget` gives each drawn message, in drawing order, its share of the pool.
 */
function markerRows(markers: CodeMarker[], wrap: boolean, where: string, key: string, budget: () => number, outside = false) {
    const sorted = bySeverity(markers);
    const rows = sorted
        .slice(0, MAX_MESSAGES_PER_LINE)
        .map((marker, index) => (
            <MarkerRow key={`${key}-${index}`} marker={marker} place={outside ? placeOutside(marker) : undefined} wrap={wrap} budget={budget()} />
        ));

    if (sorted.length > MAX_MESSAGES_PER_LINE) {
        rows.push(<MoreMessagesRow key={`${key}-more`} hidden={sorted.slice(MAX_MESSAGES_PER_LINE)} where={where} />);
    }

    return rows;
}

/**
 * The messages a view draws, in the order it draws them: at most MAX_MESSAGES_PER_LINE of each drawn
 * line's (lines `from` to `to`), errors first, then of those outside the code.
 */
function drawnMessages(markersByLine: Map<number, CodeMarker[]>, outside: CodeMarker[], from: number, to: number): string[] {
    const out: string[] = [];
    const take = (list: CodeMarker[]) => {
        for (const marker of bySeverity(list).slice(0, MAX_MESSAGES_PER_LINE)) {
            out.push(marker.message);
        }
    };

    for (let line = from; line <= to; line++) {
        const list = markersByLine.get(line);

        if (list) {
            take(list);
        }
    }

    take(outside);

    return out;
}

const count = (value: number) => value.toLocaleString('en-US');

/**
 * Read-only code with line numbers, coloured for its language: a Copy button that says how it
 * went, an optional wrap toggle, highlighted lines, a line to scroll to, and messages pinned to
 * lines. It draws LINES_PER_PAGE lines (the first ones, or the page that holds the line to scroll
 * to), and buttons draw as many more each time, after them or before them.
 */
export function CodeView({
    code,
    label,
    language,
    copyable = true,
    wrapToggle = false,
    defaultWrap = false,
    highlightLines,
    scrollToLine,
    markers,
    className,
}: CodeViewProps) {
    const labelId = useId();
    const lines = useMemo(() => codeLines(code, language), [code, language]);
    const carriageReturns = useMemo(() => linesEndingInCarriageReturn(code), [code]);
    // The lines drawn, [start, end): the page of LINES_PER_PAGE that holds the line to scroll to (the
    // first page without one), and another page for each press of the buttons before and after them.
    const target = Number.isFinite(scrollToLine) && scrollToLine! >= 1 && scrollToLine! < lines.length + 1 ? Math.floor(scrollToLine!) : undefined;
    const pageStart = target === undefined ? 0 : Math.floor((target - 1) / LINES_PER_PAGE) * LINES_PER_PAGE;
    const [pages, setPages] = useState<{ for: CodeToken[][]; target: number | undefined; start: number; end: number } | null>(null);
    const { start, end } =
        pages && pages.for === lines && pages.target === target ? pages : { start: pageStart, end: Math.min(lines.length, pageStart + LINES_PER_PAGE) };
    // The view draws at most MAX_MARKERS_PER_VIEW markers over the lines it draws, in order, and plain text after them.
    const plan = useMemo(() => {
        const drawn = lines
            .slice(start, end)
            .map((tokens, index) => (carriageReturns.has(start + index + 1) ? [...tokens, { kind: 'text' as const, text: '\r' }] : tokens));

        return planMarkers(drawn.map(lineText), { keys: (index) => keyRanges(drawn[index]) });
    }, [lines, start, end, carriageReturns]);
    // How each drawn line draws, worked out once: nothing in it depends on the region's width.
    const models = useMemo(
        () => lines.slice(start, end).map((tokens, index) => lineModel(tokens, { budget: plan.budgets[index], carriageReturn: carriageReturns.has(start + index + 1) })),
        [lines, start, end, plan, carriageReturns],
    );
    const [wrap, setWrap] = useState(defaultWrap);
    const root = useRef<HTMLDivElement>(null);
    const { state, copy } = useCopy(code, root);
    // Counts the failed copies the box below the header is open for, so each one selects the code again.
    const [byHand, setByHand] = useState(0);
    const byHandBox = useRef<HTMLTextAreaElement>(null);
    const byHandNoteId = useId();
    const copyButton = useRef<HTMLButtonElement>(null);
    const rowsByLine = useRef(new Map<number, HTMLTableRowElement>());
    const region = useRef<HTMLDivElement>(null);
    const scrolledTo = useRef<number | undefined>(undefined);
    const highlighted = useMemo(() => new Set(highlightLines), [highlightLines]);
    // The first line the button drew takes focus, as the button has moved past it. Each press is a new request.
    const [focusRequest, setFocusRequest] = useState<{ line: number } | null>(null);
    const { markersByLine, outside } = useMemo(() => {
        const byLine = new Map<number, CodeMarker[]>();
        const after: CodeMarker[] = [];

        for (const marker of markers ?? []) {
            const line = Math.floor(marker.line);

            if (line >= 1 && line <= lines.length) {
                // Pushed onto the line's own list: copying it for each marker made 40,000 on one line quadratic.
                const list = byLine.get(line);

                if (list) {
                    list.push(marker);
                } else {
                    byLine.set(line, [marker]);
                }
            } else {
                after.push(marker);
            }
        }

        return { markersByLine: byLine, outside: after };
    }, [markers, lines.length]);
    const messages = useMemo(
        () =>
            lines.length === 0
                ? bySeverity(markers ?? []).slice(0, MAX_MESSAGES_PER_LINE).map((marker) => marker.message)
                : drawnMessages(markersByLine, outside, start + 1, end),
        [lines.length, markers, markersByLine, outside, start, end],
    );
    // All the messages the view draws share one pool of MAX_MARKERS_PER_VIEW markers, in drawing order,
    // apart from the lines' own: each draws at most MAX_MARKERS_PER_TEXT, and plain text past its share.
    const messagePlan = useMemo(() => planMarkers(messages, { max: MAX_MARKERS_PER_VIEW, each: MAX_MARKERS_PER_TEXT }), [messages]);
    // The warning's first marker: in the code (a joiner in a YAML key included), then in the label and the messages.
    const first = useMemo(() => {
        const found = firstHiddenInCode(code, lines) ?? firstHiddenMarker(label);

        if (found) {
            return found;
        }

        for (const marker of markers ?? []) {
            const inMessage = firstHiddenMarker(marker.message);

            if (inMessage) {
                return inMessage;
            }
        }

        return undefined;
    }, [code, lines, label, markers]);
    // What the view draws as plain text past its budgets: in the lines it draws, its label and the messages it draws.
    const asText = useMemo(() => {
        const inLabel = textsDrawnAsText([label]);

        return { count: plan.asText + inLabel.count + messagePlan.asText, sample: plan.sample ?? inLabel.sample ?? messagePlan.sample };
    }, [label, messagePlan, plan]);
    // Messages on lines not drawn yet: the note above the code counts them.
    let messagesLeft = 0;

    for (const [line, list] of markersByLine) {
        messagesLeft += line <= start || line > end ? list.length : 0;
    }

    useEffect(() => {
        if (focusRequest) {
            rowsByLine.current.get(focusRequest.line)?.focus();
        }
    }, [focusRequest]);

    const showMore = () => {
        setPages({ for: lines, target, start, end: Math.min(lines.length, end + LINES_PER_PAGE) });
        setFocusRequest({ line: end + 1 });
    };
    // The lines before the page take focus at the last of them, just above where the reader was.
    const showEarlier = () => {
        setPages({ for: lines, target, start: Math.max(0, start - LINES_PER_PAGE), end });
        setFocusRequest({ line: start });
    };

    // How many columns of code the region shows, and how wide the rows it cannot count draw, for the
    // cue on a row wider than the region: measured before the first paint and when the drawn rows
    // change, in a layout effect, and on each resize of the region, with one ResizeObserver. Wrapped
    // lines need none.
    const probe = useRef<HTMLSpanElement>(null);
    const [edge, measureEdge] = useEdge(region, probe, 'tr[data-line] > td:last-child', !wrap);
    const registerRow = useCallback((number: number, row: HTMLTableRowElement | null) => {
        if (row) {
            rowsByLine.current.set(number, row);
        } else {
            rowsByLine.current.delete(number);
        }
    }, []);

    useEffect(() => {
        const box = region.current;

        if (!box) {
            return;
        }

        const observer = new ResizeObserver(() => measureEdge(false));
        observer.observe(box);

        return () => observer.disconnect();
    }, [measureEdge]);

    useLayoutEffect(() => {
        measureEdge(true);
    }, [models, measureEdge]);

    // Scrolls the code's own region (never the page) to centre the line: once when scrollToLine
    // changes, or when its line first appears, and not again each time the code changes. A view
    // that has no size yet (hidden, or not laid out) waits until it gets one, then scrolls once.
    useEffect(() => {
        if (scrollToLine === undefined) {
            scrolledTo.current = undefined;

            return;
        }

        const row = rowsByLine.current.get(scrollToLine);
        const box = region.current;

        if (scrolledTo.current === scrollToLine || !row || !box) {
            return;
        }

        const scroll = () => {
            const rowBox = row.getBoundingClientRect();

            if (box.clientHeight === 0 || rowBox.height === 0) {
                return false;
            }

            box.scrollTop += rowBox.top - box.getBoundingClientRect().top - (box.clientHeight - rowBox.height) / 2;
            scrolledTo.current = scrollToLine;

            return true;
        };

        if (scroll()) {
            return;
        }

        const observer = new ResizeObserver(() => {
            if (scroll()) {
                observer.disconnect();
            }
        });
        observer.observe(box);
        observer.observe(row);

        return () => observer.disconnect();
    }, [scrollToLine, lines]);

    // Where the clipboard refuses the code, the real code is given selected in a read-only box, as
    // a selection of the view itself could carry what the view adds to show hidden characters.
    useEffect(() => {
        if (byHand > 0) {
            byHandBox.current?.focus();
            byHandBox.current?.setSelectionRange(0, byHandBox.current.value.length);
        }
    }, [byHand]);

    const copyCode = async () => {
        if (!(await copy())) {
            setByHand((count) => count + 1);
        }
    };
    // The box shows each CR and CRLF as LF, as a textarea does: a copy from it gives the code's own line breaks.
    const copyFromBox = (event: ClipboardEvent<HTMLTextAreaElement>) => {
        const { selectionStart, selectionEnd } = event.currentTarget;
        event.clipboardData.setData('text/plain', code.slice(codeOffset(code, selectionStart), codeOffset(code, selectionEnd)));
        event.preventDefault();
    };
    const closeByHand = () => {
        setByHand(0);
        copyButton.current?.focus();
    };

    // Escape in the box closes the box only. It is caught on the window, in the capture phase, before a
    // dialog around the view sees it: a dialog (Radix's dismissable layer) leaves an Escape whose
    // default is prevented alone, so it stays open.
    useEffect(() => {
        if (byHand === 0) {
            return;
        }

        const onKeyDown = (event: KeyboardEvent) => {
            // composedPath()[0], not target: inside a shadow root, the window sees the host as the target.
            if (event.key === 'Escape' && event.composedPath()[0] === byHandBox.current) {
                event.preventDefault();
                setByHand(0);
                copyButton.current?.focus();
            }
        };
        window.addEventListener('keydown', onKeyDown, true);

        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [byHand]);

    // Each drawn message takes its share of the pool in the order it is drawn, the order messagePlan planned.
    let nextMessage = 0;
    const messageBudget = () => messagePlan.budgets[nextMessage++] ?? 0;

    const status =
        state === 'copied'
            ? 'Copied to the clipboard.'
            : state === 'failed'
              ? "Couldn't copy. The code is selected in the box below: press Ctrl+C or ⌘C to copy it."
              : '';

    return (
        <div ref={root} className={cn('flex min-h-0 flex-col overflow-hidden rounded-md border bg-background text-sm text-foreground', className)}>
            <div className="flex items-center gap-2 border-b px-3 py-1">
                <span id={labelId} className="min-w-0 truncate font-medium">
                    <Visible text={label} />
                </span>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                    {wrapToggle && (
                        <Toggle size="sm" pressed={wrap} onPressedChange={setWrap}>
                            <WrapText aria-hidden />
                            Wrap lines
                        </Toggle>
                    )}
                    {copyable && (
                        <Button ref={copyButton} variant="ghost" size="sm" onClick={() => void copyCode()}>
                            {state === 'copied' ? <Check aria-hidden /> : state === 'failed' ? <CircleX aria-hidden /> : <Copy aria-hidden />}
                            {state === 'copied' ? 'Copied' : state === 'failed' ? "Couldn't copy" : 'Copy'}
                        </Button>
                    )}
                </div>
                <span role="status" className="sr-only">
                    {status}
                </span>
            </div>
            <HiddenCharactersNotice first={first} asText={asText} messages={(markers?.length ?? 0) > 0} />
            {end - start < lines.length && (
                <p className="border-b px-3 py-1 text-xs">
                    {start === 0
                        ? `Only the first ${count(end)} of ${count(lines.length)} lines are drawn, so the page stays quick: the button after them shows more.`
                        : `Only lines ${count(start + 1)} to ${count(end)} of ${count(lines.length)} are drawn, so the page stays quick: the ${end < lines.length ? 'buttons before and after them show' : 'button before them shows'} more.`}
                    {messagesLeft > 0 && (
                        <>
                            {' '}
                            {count(messagesLeft)} {messagesLeft === 1 ? 'message is on a line' : 'messages are on lines'} not drawn yet.
                        </>
                    )}
                </p>
            )}
            {byHand > 0 && (
                <div className="flex flex-col gap-1 border-b px-3 py-2">
                    <p id={byHandNoteId} className="text-xs text-code-line-number">
                        The raw code, to copy by hand. It holds any hidden characters the view marks as they are, so it can read differently
                        from the view. It shows each line break as a new line, but copying from it gives the code&apos;s own line breaks.
                    </p>
                    <textarea
                        ref={byHandBox}
                        readOnly
                        aria-label="The code, to copy by hand"
                        aria-describedby={byHandNoteId}
                        // As the textarea holds it, LF for each CR and CRLF: the code itself differs from that, and
                        // React would write it again on each render, which drops the selection.
                        value={code.replace(/\r\n?/g, '\n')}
                        onCopy={copyFromBox}
                        rows={Math.min(8, Math.max(2, lines.length))}
                        wrap="off"
                        spellCheck={false}
                        className="w-full resize-y rounded-sm border bg-background px-2 py-1 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-foreground"
                    />
                    <Button variant="outline" size="sm" className="self-end" onClick={closeByHand}>
                        Close the box
                    </Button>
                </div>
            )}
            <div
                ref={region}
                role="region"
                aria-labelledby={labelId}
                tabIndex={0}
                className="relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-inset"
            >
                <CharacterProbe probe={probe} />
                {lines.length === 0 ? (
                    <div className="px-3 py-2">
                        <p className="text-code-line-number">No lines.</p>
                        {bySeverity(markers ?? [])
                            .slice(0, MAX_MESSAGES_PER_LINE)
                            .map((marker, index) => (
                                <MarkerNote key={index} marker={marker} className="mt-1" budget={messageBudget()} />
                            ))}
                        {(markers?.length ?? 0) > MAX_MESSAGES_PER_LINE && (
                            <p className="mt-1 font-sans text-code-line-number">{moreMessages(bySeverity(markers!).slice(MAX_MESSAGES_PER_LINE))}</p>
                        )}
                    </div>
                ) : (
                    <table aria-labelledby={labelId} data-wrap={String(wrap)} className="w-full border-collapse font-mono text-xs leading-5 [tab-size:4]">
                        <thead className="sr-only select-none">
                            <tr>
                                <th scope="col">Line</th>
                                <th scope="col">Code</th>
                            </tr>
                        </thead>
                        <tbody>
                            {start > 0 && (
                                <tr className="select-none bg-muted/50">
                                    <td colSpan={2} className="px-3 py-0.5">
                                        <ShowMoreLines count={Math.min(LINES_PER_PAGE, start)} onShow={showEarlier} earlier />
                                    </td>
                                </tr>
                            )}
                            {models.map((model, index) => {
                                const number = start + index + 1;
                                const isHighlighted = highlighted.has(number);
                                const isCurrent = number === scrollToLine;
                                const isFocusTarget = number === focusRequest?.line;
                                const lineMarkers = markersByLine.get(number) ?? [];
                                const severity = SEVERITY_ORDER.find((level) => lineMarkers.some((marker) => marker.severity === level));

                                return (
                                    <Fragment key={number}>
                                        <CodeRow
                                            number={number}
                                            model={model}
                                            wrap={wrap}
                                            highlighted={isHighlighted}
                                            current={isCurrent}
                                            focusTarget={isFocusTarget}
                                            severity={severity}
                                            cue={wrap ? undefined : overflow(model, String(number), edge)}
                                            register={registerRow}
                                        />
                                        {markerRows(lineMarkers, wrap, `on line ${number}`, 'line', messageBudget)}
                                    </Fragment>
                                );
                            })}
                            {end < lines.length && (
                                <tr className="select-none bg-muted/50">
                                    <td colSpan={2} className="px-3 py-0.5">
                                        <ShowMoreLines count={Math.min(LINES_PER_PAGE, lines.length - end)} onShow={showMore} />
                                    </td>
                                </tr>
                            )}
                            {markerRows(outside, wrap, 'outside the code', 'outside', messageBudget, true)}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}
