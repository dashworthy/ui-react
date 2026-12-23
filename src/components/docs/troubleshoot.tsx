import { Fragment, useEffect, useRef, useState } from 'react';

import { fragmentTarget, showTarget } from '../../lib/docs/fragment';
import { FOCUS } from '../../lib/docs/tokens';
import { parseTroubleshoot } from '../../lib/docs/troubleshoot-spec';
import type { TroubleshootEntry } from '../../lib/docs/troubleshoot-spec';
import { cn } from '../../lib/utils';
import { ShellCommandLine, ShellInline, useShellCli } from './shell-code';
import type { ShellCli } from './shell-code';
import { OUTPUT_LEAD, TERMINAL_TOKEN_CLASSES, TerminalPrefix } from './terminal';

/*
 * Troubleshooting cards, drawn from a text spec (see parseTroubleshoot):
 * one row for each symptom a reader may meet, each opening on its fix and a
 * terminal with the mistake, then the right way. A screen reader hears
 * "Wrong:" before the mistake and "Right:" before the right way, which the
 * eye tells apart by the dashed rule between them. Each row has an id from
 * its symptom, so a link to `#trouble-<symptom>` opens it and, in a shadow
 * root, where the browser looks the fragment up in the document only, goes
 * to it with fragment.ts.
 */

/** A row's id: `trouble-` and its symptom in lower case, with a dash for each run of other characters. */
function rowId(symptom: string): string {
    return `trouble-${symptom
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}`;
}

/** Each row's id, with `-2`, `-3`… after one that an earlier row has, so no two rows share an id. */
function rowIds(entries: readonly TroubleshootEntry[]): string[] {
    const used = new Set<string>();
    // The next suffix to try for each id, so many rows of one symptom take linear time.
    const next = new Map<string, number>();

    return entries.map((entry) => {
        const base = rowId(entry.symptom);
        let id = base;
        let n = next.get(base) ?? 2;

        while (used.has(id)) {
            id = `${base}-${n}`;
            n += 1;
        }

        next.set(base, n);
        used.add(id);

        return id;
    });
}

/** Whether `code` is a command of `cli`: it starts with the tool's name, as a word. */
function isCommand(code: string, cli: ShellCli | null): boolean {
    return (
        cli !== null &&
        code.startsWith(cli.name) &&
        !/\w/.test(code.charAt(cli.name.length))
    );
}

/** Text with `code` spans: a command of the CLI coloured, any other code quiet. */
function Prose({ text, cli }: { text: string; cli: ShellCli | null }) {
    // Split at each backtick: the odd parts are code, but for a last one
    // whose backtick has no partner, and an empty pair, which show as text.
    const parts = text.split('`');

    return (
        <>
            {parts.map((part, i) => {
                if (i % 2 === 0) {
                    return <Fragment key={i}>{part}</Fragment>;
                }

                if (part === '' || i === parts.length - 1) {
                    return <Fragment key={i}>{i === parts.length - 1 ? `\`${part}` : '``'}</Fragment>;
                }

                return isCommand(part, cli) ? (
                    <ShellInline key={i} code={part} cli={cli} />
                ) : (
                    <code
                        key={i}
                        className="rounded-[2px] bg-[#f1f2f4] px-[2px] py-[1px] font-mono text-[0.9em] text-docs-ink"
                    >
                        {part}
                    </code>
                );
            })}
        </>
    );
}

/** A line of a troubleshoot terminal: a command, a ✕ error, a ✓ success, a # comment, or output. */
function TroubleLine({ line, cli }: { line: string; cli: ShellCli | null }) {
    if (line.startsWith('$ ')) {
        return <ShellCommandLine text={line.slice(2)} cli={cli} />;
    }

    if (line.startsWith('# ')) {
        return (
            <span
                className={cn(
                    'block whitespace-pre-wrap',
                    TERMINAL_TOKEN_CLASSES.comment,
                )}
            >
                {line}
            </span>
        );
    }

    const mark = /^([✕✓]) (.*)$/.exec(line);

    if (mark) {
        return (
            <span
                className={cn(
                    'block pl-[4ch] indent-[-4ch] whitespace-pre-wrap',
                    mark[1] === '✕'
                        ? TERMINAL_TOKEN_CLASSES.bad
                        : TERMINAL_TOKEN_CLASSES.good,
                )}
            >
                {'  '}
                {mark[1]} {mark[2]}
            </span>
        );
    }

    // The lead-in sits in a cell of fixed width, as the terminal's output does: its ⎿ may come from a wider fallback font.
    return (
        <span className={cn('flex', TERMINAL_TOKEN_CLASSES.output)}>
            <TerminalPrefix className={cn('w-[5ch] flex-none', TERMINAL_TOKEN_CLASSES.lead)}>
                {OUTPUT_LEAD}
            </TerminalPrefix>
            <span className="min-w-0 whitespace-pre-wrap">{line}</span>
        </span>
    );
}

/** One troubleshoot entry: a row that opens on the fix and a terminal with the mistake, then the right way. */
function TroubleEntry({
    entry,
    id,
    first,
    cli,
}: {
    entry: TroubleshootEntry;
    id: string;
    first: boolean;
    cli: ShellCli | null;
}) {
    const [isOpen, setIsOpen] = useState(first);
    const row = useRef<HTMLDetailsElement>(null);

    // A link to the row opens it: when the page loads on its hash, and when the hash moves to it.
    useEffect(() => {
        const openIfLinked = () => {
            const details = row.current;

            if (details === null || window.location.hash.slice(1) !== id) {
                return;
            }

            setIsOpen(true);

            // A browser looks a fragment up in the document only, so in a shadow root it scrolls nowhere: go to the row as it would.
            const root = details.getRootNode();

            if (root instanceof ShadowRoot && fragmentTarget(root, window.location.hash) === details) {
                showTarget(root, details);
            }
        };

        openIfLinked();
        window.addEventListener('hashchange', openIfLinked);

        return () => window.removeEventListener('hashchange', openIfLinked);
    }, [id]);

    return (
        <details
            ref={row}
            id={id}
            open={isOpen}
            onToggle={(event) => setIsOpen(event.currentTarget.open)}
            className="group scroll-mt-24 [border-bottom-style:solid] [border-bottom-width:1px] border-docs-line"
        >
            {/* The docs' focus: a solid accent outline and a white ring, drawn in a shadow root too. */}
            <summary
                className={cn(
                    'flex cursor-pointer list-none items-start gap-3 px-1 py-4 focus-visible:rounded-[2px] [&::-webkit-details-marker]:hidden',
                    FOCUS.ring,
                )}
            >
                <span
                    aria-hidden="true"
                    className="mt-[7px] size-2 flex-none rounded-full bg-[#e11d48]"
                />
                <span className="flex-1">
                    <span className="block text-[16px] font-medium text-docs-ink">
                        {entry.symptom}
                    </span>
                    {/* The exact message, for search and screen readers. */}
                    <span className="sr-only">{entry.message}</span>
                </span>
                <span
                    aria-hidden="true"
                    className="font-mono text-[13px] text-slate-500"
                >
                    <span className="group-open:hidden">+</span>
                    <span className="hidden group-open:inline">−</span>
                </span>
            </summary>
            <div className="mb-[18px] ml-5">
                <p className="mb-2.5 text-[14.5px] leading-[1.6] text-docs-ink">
                    <Prose text={entry.fix} cli={cli} />
                </p>
                <div className="overflow-hidden rounded-[6px] border-solid [border-width:1px] border-docs-ink/15">
                    <div className="bg-docs-terminal px-4 py-3 font-mono text-[12.5px] leading-[1.8] [overflow-wrap:anywhere] text-slate-200">
                        <span className="sr-only">{'Wrong: '}</span>
                        {entry.wrong.map((line, n) => (
                            <TroubleLine key={`t${n}`} line={line} cli={cli} />
                        ))}
                        <div
                            aria-hidden="true"
                            className="mt-2.5 mb-2 [border-top-style:dashed] [border-top-width:1px] border-slate-500"
                        />
                        <span className="sr-only">{'Right: '}</span>
                        {entry.right.map((line, n) => (
                            <TroubleLine key={`r${n}`} line={line} cli={cli} />
                        ))}
                    </div>
                </div>
            </div>
        </details>
    );
}

export type TroubleshootCardsProps = (
    | {
          /** The entries, as text: `symptom:`, `message:`, `fix:`, `try:` and `then:` (see parseTroubleshoot). */
          source: string;
          entries?: never;
      }
    | {
          /** Entries the host read or built itself. */
          entries: TroubleshootEntry[];
          source?: never;
      }
) & {
    /**
     * The tool whose commands to colour, in the terminals and in a fix's code
     * that starts with its name; the nearest ShellCliProvider's when left out.
     */
    cli?: ShellCli | null;
};

/**
 * Troubleshooting: one row per symptom, the first open; open a row for its
 * fix and a terminal with the mistake, then the right way. A source that
 * does not parse is shown as it is, as plain text.
 */
export function TroubleshootCards({
    source,
    entries,
    cli,
}: TroubleshootCardsProps) {
    const provided = useShellCli();
    const tool = cli === undefined ? provided : cli;
    const parsed = entries ?? parseTroubleshoot(source ?? '');

    if (parsed === null) {
        return <TroubleshootSource source={source ?? ''} />;
    }

    const ids = rowIds(parsed);

    return (
        <div className="not-prose my-6 max-w-[760px] [border-top-style:solid] [border-top-width:1px] border-docs-line">
            {parsed.map((entry, i) => (
                <TroubleEntry
                    key={i}
                    entry={entry}
                    id={ids[i]}
                    first={i === 0}
                    cli={tool}
                />
            ))}
        </div>
    );
}

/** A spec that does not parse, shown as it is in a plain code block. */
function TroubleshootSource({ source }: { source: string }) {
    return (
        <pre className="not-prose my-6 overflow-x-auto rounded-[2px] border-solid [border-width:1px] border-docs-ink/15 bg-docs-terminal px-5 py-[18px] font-mono text-[13.5px] leading-[1.75] text-slate-200">
            <code>{source}</code>
        </pre>
    );
}
