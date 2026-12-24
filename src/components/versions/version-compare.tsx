import { TriangleAlert } from 'lucide-react';
import { Fragment } from 'react';

import { diffLines, markChangedWords, pairChanges } from '../../lib/diff/line-diff';
import type { DiffLine, WordSegment } from '../../lib/diff/line-diff';
import { withDefaults } from '../../lib/labels';
import { cn } from '../../lib/utils';

/** A version the compare offers, by its number, with its name, such as "Version 3". */
export interface VersionCompareOption {
    value: number;
    label: string;
}

/** Unified, one column, or side by side, two. */
export type VersionCompareMode = 'unified' | 'split';

/** Every word the compare writes, each English unless `labels` gives its own. */
export interface VersionCompareLabels {
    /** The From select's name: `Compare from`. */
    from: string;
    /** The To select's name: `Compare to`. */
    to: string;
    /** The region's name, by the two versions' names: `Changes from Version 3 to Version 4`. */
    region: (from: string, to: string) => string;
    /** What a screen reader hears for +N −N: `3 added, 1 removed`. */
    changes: (added: number, removed: number) => string;
    /** The layout buttons' group: `Layout`. */
    layout: string;
    /** The one-column layout's button: `Unified`. */
    unified: string;
    /** The two-column layout's button: `Side by side`. */
    split: string;
    /** When From and To are one version: `No changes: these are the same version.` */
    sameVersion: string;
    /** When two versions have the same text: `No changes.` */
    noChanges: string;
    /** The column headers a screen reader hears: `Old line`, `New line`, `Change`, `Code`, `Old` and `New`. */
    oldLine: string;
    newLine: string;
    change: string;
    code: string;
    old: string;
    new: string;
    /** A changed line's kind, read out in its mark's place: `added` and `removed`. */
    added: string;
    removed: string;
    /** A hidden character's marker, by its code: `Hidden character U+202E`. */
    hidden: (code: string) => string;
    /**
     * The notice for a version holding hidden characters, by its name: `Version 3 holds hidden characters, which can
     * make its text read differently than it shows.`
     */
    holdsHidden: (version: string) => string;
}

export interface VersionCompareProps {
    /** The versions From offers, such as each version and an "Empty" for no text. */
    fromOptions: VersionCompareOption[];
    /** The versions To offers. */
    toOptions: VersionCompareOption[];
    /** The value of the version compared from. */
    from: number;
    /** The value of the version compared to. */
    to: number;
    onFromChange: (value: number) => void;
    onToChange: (value: number) => void;
    /** The From version's text. */
    oldText: string;
    /** The To version's text. */
    newText: string;
    mode: VersionCompareMode;
    onModeChange: (mode: VersionCompareMode) => void;
    /** Words for an app in another language; each one left out stays English. */
    labels?: Partial<VersionCompareLabels>;
    className?: string;
}

const LABELS: VersionCompareLabels = {
    from: 'Compare from',
    to: 'Compare to',
    region: (from, to) => `Changes from ${from} to ${to}`,
    changes: (added, removed) => `${added} added, ${removed} removed`,
    layout: 'Layout',
    unified: 'Unified',
    split: 'Side by side',
    sameVersion: 'No changes: these are the same version.',
    noChanges: 'No changes.',
    oldLine: 'Old line',
    newLine: 'New line',
    change: 'Change',
    code: 'Code',
    old: 'Old',
    new: 'New',
    added: 'added',
    removed: 'removed',
    hidden: (code) => `Hidden character ${code}`,
    holdsHidden: (version) => `${version} holds hidden characters, which can make its text read differently than it shows.`,
};

const ROW = { equal: '', added: 'bg-diff-added', removed: 'bg-diff-removed' };
const WORD = { added: 'bg-diff-added-word', removed: 'bg-diff-removed-word' };
const NUMBER =
    'select-none whitespace-nowrap px-2 text-right align-top text-code-line-number';
const MARK = 'select-none px-1 text-center align-top';
const SELECT =
    'h-7 cursor-pointer rounded-md border border-border bg-background px-1.5 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Characters that draw nothing or steer the text around them, past the C0 controls `isHidden` checks itself: C1
 * controls, the soft hyphen, the zero-width marks, joiners and spaces, the bidirectional embeddings, overrides and
 * isolates, the byte order mark and the tag characters. A version saved before its app refused them may hold them.
 */
const HIDDEN =
    /[\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/u;

/** Whether one character is hidden: one of HIDDEN, or a C0 control other than tab, line feed and carriage return. */
function isHidden(char: string): boolean {
    return (char < ' ' && !'\t\n\r'.includes(char)) || HIDDEN.test(char);
}

/** A run of shown text, or one hidden character, with where it starts in its piece of text. */
interface TextPart {
    start: number;
    text: string;
    hidden: boolean;
}

/** A piece of text's runs of shown text and its hidden characters, one by one. */
function partsOf(text: string): TextPart[] {
    const parts: TextPart[] = [];
    let start = 0;

    for (const char of text) {
        const hidden = isHidden(char);
        const last = parts.at(-1);

        if (hidden || last === undefined || last.hidden) {
            parts.push({ start, text: char, hidden });
        } else {
            last.text += char;
        }

        start += char.length;
    }

    return parts;
}

/** A hidden character drawn as a marker with its code, such as U+202E, in its place, so it can't steer the text. */
function HiddenMark({
    char,
    labels,
}: {
    char: string;
    labels: VersionCompareLabels;
}) {
    // A character always has a code point; codePointAt gives undefined only past a string's end.
    const code = `U+${Number(char.codePointAt(0)).toString(16).toUpperCase().padStart(4, '0')}`;

    return (
        <span
            data-hidden-character=""
            title={labels.hidden(code)}
            className="mx-px rounded-xs border border-destructive/60 px-0.5 text-[10px] text-destructive-foreground"
        >
            <span aria-hidden="true">{code}</span>
            <span className="sr-only">{labels.hidden(code)}</span>
        </span>
    );
}

/** A piece of text with each hidden character in it drawn as its marker. */
function Shown({
    text,
    labels,
}: {
    text: string;
    labels: VersionCompareLabels;
}) {
    return (
        <>
            {partsOf(text).map((part) =>
                part.hidden ? (
                    <HiddenMark
                        key={part.start}
                        char={part.text}
                        labels={labels}
                    />
                ) : (
                    <Fragment key={part.start}>{part.text}</Fragment>
                ),
            )}
        </>
    );
}

/** A line's text: its changed words tinted and underlined, its hidden characters marked. */
function Words({
    line,
    marks,
    labels,
}: {
    line: DiffLine;
    marks: Map<DiffLine, WordSegment[]>;
    labels: VersionCompareLabels;
}) {
    const segments = marks.get(line);

    if (line.kind === 'equal' || segments === undefined) {
        return <Shown text={line.text} labels={labels} />;
    }

    // Each segment is keyed by where it starts in the line.
    const starts = segments.map((_, index) =>
        segments
            .slice(0, index)
            .reduce((length, before) => length + before.text.length, 0),
    );
    const words = segments.map((segment, index) => (
        <span
            key={starts[index]}
            className={cn(
                'rounded-xs',
                segment.changed && [WORD[line.kind], 'underline'],
            )}
        >
            <Shown text={segment.text} labels={labels} />
        </span>
    ));

    return <>{words}</>;
}

/** A changed line's + or −, with its kind for a screen reader. */
function Mark({
    line,
    labels,
}: {
    line: DiffLine | undefined;
    labels: VersionCompareLabels;
}) {
    if (line === undefined || line.kind === 'equal') {
        return null;
    }

    return (
        <>
            <span aria-hidden="true">{line.kind === 'added' ? '+' : '−'}</span>
            <span className="sr-only">{labels[line.kind]}</span>
        </>
    );
}

/** A header cell only a screen reader hears. */
function Header({ width, children }: { width: string; children: string }) {
    return (
        <th scope="col" className="h-0 p-0" style={{ width }}>
            <span className="sr-only">{children}</span>
        </th>
    );
}

/**
 * Two versions of a text, picked with From and To, and their changes, unified or side by side: a bordered block whose
 * header holds the two selects, the lines added and removed, and the layout buttons. The diff is the diff entry's
 * (`diffLines`, with its changed words marked), drawn in full, with no unchanged lines folded. It holds no versions
 * itself: the host gives each side's text and keeps `from`, `to` and the layout, changing them as the person picks. A
 * From option for no text, such as "Empty", shows the To version's whole text as added. A hidden character, one that
 * draws nothing or steers the text around it, is drawn as a marker with its code, and a notice names each version that
 * holds one.
 */
export function VersionCompare({
    fromOptions,
    toOptions,
    from,
    to,
    onFromChange,
    onToChange,
    oldText,
    newText,
    mode,
    onModeChange,
    labels: given,
    className,
}: VersionCompareProps) {
    const labels = withDefaults(LABELS, given);
    const diff = diffLines(oldText, newText);
    const { marks } = markChangedWords(diff.lines);
    const labelOf = (options: VersionCompareOption[], value: number) =>
        options.find((option) => option.value === value)?.label ??
        String(value);
    const same = from === to;
    // Each version shown that holds a hidden character, once, as From and To may be one version.
    const holders = [
        { name: labelOf(fromOptions, from), text: oldText },
        { name: labelOf(toOptions, to), text: newText },
    ].filter(
        (side, index, sides) =>
            partsOf(side.text).some((part) => part.hidden) &&
            sides.findIndex((other) => other.name === side.name) === index,
    );
    const select = (
        name: string,
        value: number,
        options: VersionCompareOption[],
        onChange: (value: number) => void,
    ) => (
        <select
            aria-label={name}
            value={value}
            onChange={(event) => {
                onChange(Number(event.target.value));
            }}
            className={SELECT}
        >
            {options.map((option) => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </select>
    );
    const layoutButton = (value: VersionCompareMode, text: string) => (
        <button
            type="button"
            aria-pressed={mode === value}
            onClick={() => {
                onModeChange(value);
            }}
            className={cn(
                'h-7 cursor-pointer px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                value === 'split' && 'border-l border-border',
                mode === value
                    ? 'bg-muted font-medium'
                    : 'bg-background font-normal',
            )}
        >
            {text}
        </button>
    );

    return (
        <section
            aria-label={labels.region(
                labelOf(fromOptions, from),
                labelOf(toOptions, to),
            )}
            className={cn(
                'overflow-hidden rounded-lg border border-border bg-background text-sm text-foreground',
                className,
            )}
        >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border py-1.5 pr-2 pl-3">
                <div className="flex items-center gap-1.5">
                    {select(labels.from, from, fromOptions, onFromChange)}
                    <span aria-hidden="true" className="text-muted-foreground">
                        →
                    </span>
                    {select(labels.to, to, toOptions, onToChange)}
                </div>
                <span className="font-mono text-xs">
                    <span aria-hidden="true">
                        +{diff.added} −{diff.removed}
                    </span>
                    <span className="sr-only">
                        {labels.changes(diff.added, diff.removed)}
                    </span>
                </span>
                <div
                    role="group"
                    aria-label={labels.layout}
                    className="ml-auto flex overflow-hidden rounded-md border border-border"
                >
                    {layoutButton('unified', labels.unified)}
                    {layoutButton('split', labels.split)}
                </div>
            </div>
            {holders.map((holder) => (
                <p
                    key={holder.name}
                    role="note"
                    className="flex items-start gap-2 border-b border-border px-3 py-2 text-destructive-foreground"
                >
                    <TriangleAlert
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0"
                    />
                    {labels.holdsHidden(holder.name)}
                </p>
            ))}
            {same || diff.identical ? (
                <p className="px-3 py-2">
                    {same ? labels.sameVersion : labels.noChanges}
                </p>
            ) : mode === 'unified' ? (
                <div className="overflow-x-auto">
                    <table className="w-full border-separate border-spacing-0 font-mono text-xs leading-5">
                        <thead>
                            <tr>
                                <Header width="3%">{labels.oldLine}</Header>
                                <Header width="3%">{labels.newLine}</Header>
                                <Header width="2%">{labels.change}</Header>
                                <Header width="92%">{labels.code}</Header>
                            </tr>
                        </thead>
                        <tbody>
                            {diff.lines.map((line) => (
                                <tr
                                    key={`${String(line.oldNumber)}-${String(line.newNumber)}`}
                                    data-kind={line.kind}
                                    className={ROW[line.kind]}
                                >
                                    <td className={NUMBER}>{line.oldNumber}</td>
                                    <td className={NUMBER}>{line.newNumber}</td>
                                    <td className={MARK}>
                                        <Mark line={line} labels={labels} />
                                    </td>
                                    <td className="pr-4 pl-0.5 align-top whitespace-pre">
                                        <Words
                                            line={line}
                                            marks={marks}
                                            labels={labels}
                                        />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <table className="w-full table-fixed border-separate border-spacing-0 font-mono text-xs leading-5">
                    <thead>
                        <tr>
                            <Header width="4%">{labels.oldLine}</Header>
                            <Header width="2%">{labels.change}</Header>
                            <Header width="44%">{labels.old}</Header>
                            <Header width="4%">{labels.newLine}</Header>
                            <Header width="2%">{labels.change}</Header>
                            <Header width="44%">{labels.new}</Header>
                        </tr>
                    </thead>
                    <tbody>
                        {pairChanges(diff.lines).map((row) => (
                            <tr
                                key={`${String(row.old?.oldNumber)}-${String(row.new?.newNumber)}`}
                            >
                                {(['old', 'new'] as const).map((side) => {
                                    const line = row[side];
                                    // The old side holds equal and removed lines, the new side equal and added.
                                    const background =
                                        line === undefined
                                            ? 'bg-[#f7f7f7] dark:bg-muted/60'
                                            : ROW[line.kind];

                                    return [
                                        <td
                                            key={`${side}-number`}
                                            className={cn(
                                                NUMBER,
                                                background,
                                                side === 'new' &&
                                                    'border-l border-border',
                                            )}
                                        >
                                            {side === 'old'
                                                ? line?.oldNumber
                                                : line?.newNumber}
                                        </td>,
                                        <td
                                            key={`${side}-mark`}
                                            className={cn(MARK, background)}
                                        >
                                            <Mark line={line} labels={labels} />
                                        </td>,
                                        <td
                                            key={`${side}-code`}
                                            className={cn(
                                                'pr-4 pl-0.5 align-top break-all whitespace-pre-wrap',
                                                background,
                                            )}
                                        >
                                            {line && (
                                                <Words
                                                    line={line}
                                                    marks={marks}
                                                    labels={labels}
                                                />
                                            )}
                                        </td>,
                                    ];
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </section>
    );
}
