import { Fragment, useState } from 'react';

import { parseTroubleshoot } from '../../lib/docs/troubleshoot-spec';
import type { TroubleshootEntry } from '../../lib/docs/troubleshoot-spec';
import { cn } from '../../lib/utils';
import { ShellCommandLine, ShellInline, useShellCli } from './shell-code';
import type { ShellCli } from './shell-code';
import { TERMINAL_TOKEN_CLASSES } from './terminal';

/*
 * Troubleshooting cards, drawn from a text spec (see parseTroubleshoot):
 * one row for each symptom a reader may meet, each opening on its fix and a
 * terminal with the mistake, then the right way.
 */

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
    return (
        <>
            {text.split(/(`[^`]+`)/).map((part, i) => {
                if (!part.startsWith('`')) {
                    return <Fragment key={i}>{part}</Fragment>;
                }

                const inner = part.slice(1, -1);

                return isCommand(inner, cli) ? (
                    <ShellInline key={i} code={inner} cli={cli} />
                ) : (
                    <code
                        key={i}
                        className="rounded-[2px] bg-[#f1f2f4] px-[2px] py-[1px] font-mono text-[0.9em] text-docs-ink"
                    >
                        {inner}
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

    return (
        <span className="block pl-[5ch] indent-[-5ch] whitespace-pre-wrap text-[#cbd5e1]">
            <span className={TERMINAL_TOKEN_CLASSES.lead}>{'  ⎿ '}</span>
            {line}
        </span>
    );
}

/** One troubleshoot entry: a row that opens on the fix and a terminal with the mistake, then the right way. */
function TroubleEntry({
    entry,
    first,
    cli,
}: {
    entry: TroubleshootEntry;
    first: boolean;
    cli: ShellCli | null;
}) {
    const [isOpen, setIsOpen] = useState(first);

    return (
        <details
            open={isOpen}
            onToggle={(event) => setIsOpen(event.currentTarget.open)}
            className="group border-b border-[#e6e8eb]"
        >
            <summary
                aria-expanded={isOpen}
                title={entry.message}
                className="flex cursor-pointer list-none items-start gap-3 px-1 py-4 outline-none focus-visible:rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-docs-accent [&::-webkit-details-marker]:hidden"
            >
                <span
                    aria-hidden="true"
                    className="mt-[7px] size-2 flex-none rounded-full bg-[#e11d48]"
                />
                <span className="flex-1">
                    <span className="block text-[16px] font-medium text-[#0f1115]">
                        {entry.symptom}
                    </span>
                    {/* The exact message, for search and screen readers. */}
                    <span className="sr-only">{entry.message}</span>
                </span>
                <span
                    aria-hidden="true"
                    className="font-mono text-[13px] text-[#9ca3af]"
                >
                    <span className="group-open:hidden">+</span>
                    <span className="hidden group-open:inline">−</span>
                </span>
            </summary>
            <div className="mb-[18px] ml-5">
                <p className="mb-2.5 text-[14.5px] leading-[1.6] text-[#0f1115]">
                    <Prose text={entry.fix} cli={cli} />
                </p>
                <div className="overflow-hidden rounded-[6px] border border-[#1e293b]">
                    <div className="bg-[#0b1324] px-4 py-3 font-mono text-[12.5px] leading-[1.8] [overflow-wrap:anywhere] text-slate-200">
                        {entry.wrong.map((line, n) => (
                            <TroubleLine key={`t${n}`} line={line} cli={cli} />
                        ))}
                        <div
                            aria-hidden="true"
                            className="mt-2.5 mb-2 border-t border-dashed border-[#22304a]"
                        />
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

    return (
        <div className="not-prose my-6 max-w-[760px] border-t border-[#e6e8eb]">
            {parsed.map((entry, i) => (
                <TroubleEntry
                    key={i}
                    entry={entry}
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
        <pre className="not-prose my-6 overflow-x-auto rounded-[2px] border border-docs-ink/15 bg-docs-terminal px-5 py-[18px] font-mono text-[13.5px] leading-[1.75] text-slate-200">
            <code>{source}</code>
        </pre>
    );
}
