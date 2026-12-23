import { createContext, useContext, useRef } from 'react';
import type { ReactNode } from 'react';

import { cn } from '../../lib/utils';
import {
    OutputLine,
    paint,
    stateOf,
    TERMINAL_TOKEN_CLASSES,
    TerminalPrefix,
    typed,
    useReveal,
} from './terminal';
import type { Token, TokenColour as Colour } from './terminal';

/*
 * Shell and console blocks, coloured: the `$ ` prompt, the command and, for
 * the command-line tool the host names, its subcommand; run ids, flags,
 * `key=value` pairs, strings and comments, with output lines muted. Long
 * commands wrap at flag boundaries with a hanging indent instead of
 * scrolling sideways.
 */

/**
 * A command-line tool the shell blocks know, so they colour its subcommands:
 * in `loom start --title …`, `start` is a subcommand of `loom`.
 */
export interface ShellCli {
    /** The command that runs it, such as `loom`. */
    readonly name: string;
    /** Its subcommands, such as `start` and `status`. */
    readonly subcommands: readonly string[];
    /** Subcommands that hold others, with theirs: `{ gate: ['approve', 'reject'] }` colours `gate approve`. */
    readonly groups?: Readonly<Record<string, readonly string[]>>;
    /** Flags whose value is a `key=value` pair, such as `--record`: the key and value get colours of their own. */
    readonly pairFlags?: readonly string[];
}

const ShellCliContext = createContext<ShellCli | null>(null);

/**
 * Names the command-line tool whose subcommands the shell blocks below
 * colour. Without one, a command's first word is coloured and the rest are
 * read as arguments.
 */
export function ShellCliProvider({
    cli,
    children,
}: {
    cli: ShellCli | null;
    children: ReactNode;
}) {
    return (
        <ShellCliContext.Provider value={cli}>{children}</ShellCliContext.Provider>
    );
}

/** The command-line tool the shell blocks colour: the nearest ShellCliProvider's, or none. */
export function useShellCli(): ShellCli | null {
    return useContext(ShellCliContext);
}

const SHELL_LANGS = new Set(['sh', 'bash', 'shell', 'console', 'zsh']);

const PROMPT = /^\$ /;

/** A block's lines, whatever ends them: `\r\n` and a lone `\r` as well as `\n`. */
function splitLines(code: string): string[] {
    return code.replace(/\r\n?/g, '\n').split('\n');
}

/** Whether a code block is shell: a shell language, or text with a `$ ` line. */
export function isShell(lang: string, code: string): boolean {
    return SHELL_LANGS.has(lang) || (lang === 'text' && isConsole(code));
}

/** Whether the block holds commands and their output, marked by `$ `. */
function isConsole(code: string): boolean {
    return splitLines(code).some((line) => PROMPT.test(line));
}

type Kind = 'command' | 'output';

interface Line {
    readonly kind: Kind;
    readonly text: string;
    /** Whether the line starts with the `$ ` prompt. */
    readonly prompted: boolean;
    /** Whether the line is the body or end word of a heredoc: part of the command, drawn as written. */
    readonly heredoc: boolean;
}

/**
 * Whether a command line goes on to the next: it ends in a backslash, or in
 * `|`, `||` or `&&`, outside a comment or a string.
 */
function goesOn(text: string, tokens: readonly Token[]): boolean {
    const last = tokens.findLast((token) => token.colour !== null);

    if (last === undefined || last.colour === 'comment' || last.colour === 'string') {
        return false;
    }

    return text.endsWith('\\') || (last.colour === 'plain' && ['|', '||', '&&'].includes(last.text));
}

/** A word without the quotes round it: `'EOF'` is EOF. */
function unquote(word: string): string {
    const quote = word[0];

    return word.length >= 2 && (quote === "'" || quote === '"') && word.endsWith(quote)
        ? word.slice(1, -1)
        : word;
}

/**
 * The heredoc a command line opens, as `cat <<'EOF'` does: the word that
 * ends it, and whether tabs may come before that word (`<<-`). `<<<` reads
 * a string, not lines.
 */
function heredocOf(tokens: readonly Token[]): { end: string; tabs: boolean } | null {
    for (const [n, token] of tokens.entries()) {
        if (
            token.colour === 'comment' ||
            token.colour === 'string' ||
            !token.text.startsWith('<<') ||
            token.text.startsWith('<<<')
        ) {
            continue;
        }

        const tabs = token.text.startsWith('<<-');
        let end = token.text.slice(tabs ? 3 : 2);

        if (end === '') {
            // `<<'EOF'` is `<<` then a string; `<< EOF` has a space between.
            const next = tokens[n + 1]?.colour === null ? tokens[n + 2] : tokens[n + 1];
            end = next?.text ?? '';
        }

        end = unquote(end);

        if (/^[A-Za-z_][\w-]*$/.test(end)) {
            return { end, tabs };
        }
    }

    return null;
}

/**
 * The block's lines: in a console block, `$ ` lines and the lines that
 * continue them are commands, the rest output. A command continues after a
 * trailing backslash, pipe, `||` or `&&`, and over a heredoc's lines to its
 * end word.
 */
function linesOf(code: string): Line[] {
    const hasPrompts = isConsole(code);
    let continues = false;
    let heredoc: { end: string; tabs: boolean } | null = null;

    return splitLines(code).map((text) => {
        if (heredoc !== null) {
            if ((heredoc.tabs ? text.replace(/^\t+/, '') : text) === heredoc.end) {
                heredoc = null;
            }

            return { kind: 'command', text, prompted: false, heredoc: true };
        }

        const prompted = PROMPT.test(text);
        const kind: Kind =
            !hasPrompts || prompted || continues ? 'command' : 'output';
        const command = prompted ? text.slice(2) : text;

        if (kind === 'command') {
            const tokens = commandTokens(command);
            continues = goesOn(command, tokens);
            heredoc = heredocOf(tokens);
        } else {
            continues = false;
        }

        return { kind, text: command, prompted, heredoc: false };
    });
}

/** What Copy copies: the commands without their prompts, and no output. */
export function shellCopyText(code: string): string {
    return linesOf(code)
        .filter((line) => line.kind === 'command')
        .map((line) => line.text)
        .join('\n');
}

const COLOURS = TERMINAL_TOKEN_CLASSES;

const KEYWORDS = new Set([
    'if',
    'then',
    'else',
    'elif',
    'fi',
    'for',
    'while',
    'do',
    'done',
    'case',
    'esac',
    'in',
]);

// Whitespace, a quoted string, a comment, an operator, or a word. A comment
// runs to the end of the line, whatever is in it: no `$` to fail and try
// again from each `#` after it, which took time quadratic in the line.
const PIECE =
    /(\s+)|("(?:[^"\\]|\\.)*"?|'[^']*'?)|(#[\s\S]*)|(&&|\|\||[|;&()]|\$\()|([^\s"'|;&()]+(?:"(?:[^"\\]|\\.)*"?|'[^']*'?|[^\s"'|;&()]+)*)/g;

// A usage line, as `--help` writes it: it has a `<value>` or an optional
// `[-…`. In it, `|` is "or", not a pipe, and brackets wrap words.
const USAGE = /<[a-z][^<>\s]*>|\[-/;

/**
 * A word of a usage with its brackets and repeat mark apart, as in
 * `[--extra` or `<run>]...`: the opening brackets, the word, and the closing
 * brackets and repeat marks. Found by index, in time linear in the word.
 */
function bracketsOf(piece: string): [open: string, core: string, close: string] {
    let start = 0;

    while (piece[start] === '[') {
        start += 1;
    }

    let end = piece.length;

    for (;;) {
        if (end > start && (piece[end - 1] === ']' || piece[end - 1] === '…')) {
            end -= 1;
        } else if (end - 3 >= start && piece.startsWith('...', end - 3)) {
            end -= 3;
        } else {
            break;
        }
    }

    return [piece.slice(0, start), piece.slice(start, end), piece.slice(end)];
}

/**
 * A command line as coloured tokens. With `cli`, the word after its name is
 * coloured as a subcommand when it is one of the tool's.
 */
export function commandTokens(
    text: string,
    cli: ShellCli | null = null,
): Token[] {
    const tokens: Token[] = [];
    const usage = USAGE.test(text);
    const pairFlags = new Set(cli?.pairFlags ?? []);
    let atCommand = true;
    // Where the line is in the tool's command: not in it, at its
    // subcommand, inside a group, or past it. Typed apart from its first
    // value: wordTokens changes it, out of TypeScript's sight.
    let tool = 'no' as 'no' | 'sub' | 'group' | 'done';
    let group: readonly string[] = [];
    let pairNext = false;

    /** A word's tokens, by where it stands in the line. */
    const wordTokens = (piece: string): Token[] => {
        if (atCommand) {
            const assignment = /^([A-Za-z_]\w*)=(.*)$/s.exec(piece);

            if (assignment) {
                return [
                    { text: assignment[1] ?? '', colour: 'key' },
                    { text: '=', colour: 'plain' },
                    ...valueTokens(assignment[2] ?? '', 'value'),
                ];
            }

            if (KEYWORDS.has(piece)) {
                return [{ text: piece, colour: 'keyword' }];
            }

            atCommand = false;
            tool = cli !== null && piece === cli.name ? 'sub' : 'no';

            return [{ text: piece, colour: 'name' }];
        }

        if (tool === 'sub' && !piece.startsWith('-')) {
            // Own keys only: `constructor` is a word, not a group.
            const groups = cli?.groups;
            const members =
                groups !== undefined && Object.hasOwn(groups, piece)
                    ? groups[piece]
                    : undefined;

            if (members) {
                group = members;
                tool = 'group';

                return [{ text: piece, colour: 'subcommand' }];
            }

            tool = 'done';

            return [
                {
                    text: piece,
                    colour: cli?.subcommands.includes(piece)
                        ? 'subcommand'
                        : 'plain',
                },
            ];
        }

        if (tool === 'group' && group.includes(piece)) {
            tool = 'done';

            return [{ text: piece, colour: 'subcommand' }];
        }

        if (piece.startsWith('-') && piece.length > 1) {
            const [flag, rest] = splitOnce(piece, '=');

            pairNext = rest === undefined && pairFlags.has(flag);

            return [
                { text: flag, colour: 'flag' },
                ...(rest === undefined
                    ? []
                    : [
                          { text: '=', colour: 'plain' } as Token,
                          ...(pairFlags.has(flag)
                              ? pairTokens(rest)
                              : valueTokens(rest, 'plain')),
                      ]),
            ];
        }

        const value = pairNext
            ? pairTokens(piece)
            : valueTokens(piece, 'plain');

        pairNext = false;

        return value;
    };

    for (const match of text.matchAll(PIECE)) {
        const [all, space, quoted, comment, operator, word] = match;

        if (space !== undefined) {
            tokens.push({ text: space, colour: null });
            continue;
        }

        if (
            comment !== undefined &&
            (match.index === 0 || /\s/.test(text[match.index - 1] ?? ''))
        ) {
            tokens.push({ text: comment, colour: 'comment' });
            continue;
        }

        if (operator !== undefined) {
            if (usage && operator === '|') {
                // `approve|reject`: the word after is another choice of the
                // same group, so it stays a subcommand.
                if (tokens.at(-1)?.colour === 'subcommand' && tool === 'done') {
                    tool = 'group';
                }

                tokens.push({ text: operator, colour: 'plain' });
                continue;
            }

            tokens.push({ text: operator, colour: 'plain' });
            atCommand = true;
            tool = 'no';
            continue;
        }

        if (quoted !== undefined) {
            tokens.push({ text: quoted, colour: 'string' });
            atCommand = false;
            pairNext = false;
            continue;
        }

        const piece = word ?? all;
        const [open, core, close] = usage ? bracketsOf(piece) : ['', piece, ''];

        if (open !== '') {
            tokens.push({ text: open, colour: 'plain' });
        }

        tokens.push(...wordTokens(core));

        if (close !== '') {
            tokens.push({ text: close, colour: 'plain' });
        }
    }

    return tokens;
}

/** `key=value` after a pair flag such as `--record`: the key pink, the value white. */
function pairTokens(text: string): Token[] {
    const [key, value] = splitOnce(text, '=');

    return value === undefined
        ? [{ text, colour: 'key' }]
        : [
              { text: key, colour: 'key' },
              { text: '=', colour: 'plain' },
              ...valueTokens(value, 'value'),
          ];
}

/** A word: run ids amber, quoted parts green, the rest in `colour`. */
function valueTokens(text: string, colour: Colour): Token[] {
    return text
        .split(/("(?:[^"\\]|\\.)*"?|'[^']*'?|\br-\d+\b)/)
        .filter((part) => part !== '')
        .map((part) => ({
            text: part,
            colour: /^["']/.test(part)
                ? 'string'
                : /^r-\d+$/.test(part)
                  ? 'run'
                  : colour,
        }));
}

function splitOnce(text: string, separator: string): [string, string?] {
    const at = text.indexOf(separator);

    return at < 0 ? [text] : [text.slice(0, at), text.slice(at + 1)];
}

/**
 * Groups a command's tokens into chunks that each start at a flag, so a long
 * command breaks between a flag and the next rather than inside one. In a
 * usage, the chunk starts at the brackets before the flag, as in `[--route`.
 */
export function chunks(tokens: Token[]): Token[][] {
    const groups: Token[][] = [[]];
    const isOpen = (token: Token | undefined) =>
        token?.colour === 'plain' && /^\[+$/.test(token.text);

    for (const [n, token] of tokens.entries()) {
        const startsChunk =
            (isOpen(token) && tokens[n + 1]?.colour === 'flag') ||
            (token.colour === 'flag' && !isOpen(tokens[n - 1])) ||
            token.colour === 'comment';

        if (startsChunk && (groups.at(-1)?.length ?? 0) > 0) {
            groups.push([]);
        }

        groups.at(-1)?.push(token);
    }

    return groups;
}

/**
 * A shell or console block, coloured and softly wrapped. With `animate`, a
 * console block of a few lines types its commands and shows its output line
 * by line when it comes into view (see useReveal). The lines waiting to show
 * are see-through, not hidden, so screen readers and find-in-page still
 * have them.
 */
export function ShellCode({
    code,
    className,
    animate = false,
    cli,
}: {
    code: string;
    className?: string;
    animate?: boolean;
    /** The tool whose subcommands to colour; the nearest ShellCliProvider's when left out. */
    cli?: ShellCli | null;
}) {
    const ref = useRef<HTMLPreElement>(null);
    const provided = useShellCli();
    const tool = cli === undefined ? provided : cli;
    const lines = linesOf(code);
    const hasPrompts = isConsole(code);
    // A console block types its commands; any other block never animates.
    const steps = lines.map((line) =>
        animate && hasPrompts && line.kind === 'command' && !line.heredoc
            ? Math.max(1, line.text.length)
            : 0,
    );
    const reveal = useReveal(ref, steps);

    return (
        <pre
            ref={ref}
            className={cn(
                'font-mono text-[13px] leading-[1.75] text-slate-200',
                className,
            )}
        >
            <code>
                {lines.map((line, n, all) => {
                    const state = stateOf(reveal, n);

                    if (line.heredoc) {
                        // A heredoc's lines are what the command reads: drawn as written.
                        return (
                            <span
                                key={n}
                                className={cn(
                                    'block min-h-[1lh] whitespace-pre-wrap',
                                    COLOURS.plain,
                                    state !== 'shown' && 'opacity-0',
                                )}
                            >
                                {line.text}
                            </span>
                        );
                    }

                    if (line.kind === 'output') {
                        return (
                            <span
                                key={n}
                                className={cn(
                                    'block',
                                    state !== 'shown' && 'opacity-0',
                                )}
                            >
                                <OutputLine
                                    text={line.text}
                                    first={all[n - 1]?.kind !== 'output'}
                                />
                            </span>
                        );
                    }

                    // Trailing spaces stay with the chunk before them, so a
                    // break falls at the start of a flag.
                    const groups = chunks(commandTokens(line.text, tool));
                    let offset = 0;

                    return (
                        <span
                            key={n}
                            className={cn(
                                'block min-h-[1lh] pl-[4ch] indent-[-4ch] whitespace-pre-wrap',
                                state === 'hidden' && 'opacity-0',
                            )}
                        >
                            {line.prompted && (
                                <TerminalPrefix className={COLOURS.prompt}>
                                    {'$ '}
                                </TerminalPrefix>
                            )}
                            {groups.map((group, g) => {
                                const start = offset;
                                offset += group.reduce(
                                    (sum, token) => sum + token.text.length,
                                    0,
                                );

                                return (
                                    <span
                                        key={g}
                                        className="inline-block max-w-full indent-0 [overflow-wrap:anywhere] whitespace-pre-wrap"
                                    >
                                        {state === 'typing'
                                            ? typedGroup(
                                                  group,
                                                  reveal.chars - start,
                                                  start === 0,
                                                  offset >= line.text.length,
                                              )
                                            : paint(group)}
                                    </span>
                                );
                            })}
                        </span>
                    );
                })}
            </code>
        </pre>
    );
}

/**
 * One chunk of a line that types: its shown part, the caret where typing
 * has got to, and the rest see-through in its place.
 */
function typedGroup(
    group: Token[],
    chars: number,
    isFirst: boolean,
    isLast: boolean,
) {
    const length = group.reduce((sum, token) => sum + token.text.length, 0);

    if (chars <= 0) {
        // Typing has not reached this chunk: the caret sits at its start only on the first.
        return isFirst ? (
            typed(group, 0)
        ) : (
            <span className="opacity-0">{paint(group)}</span>
        );
    }

    if (chars >= length) {
        // Typed: the caret shows here only when this is the line's last chunk.
        return isLast ? typed(group, length) : paint(group);
    }

    return typed(group, chars);
}

/** One command inline, such as in a sentence: a small dark chip, coloured. */
export function ShellInline({
    code,
    cli,
}: {
    code: string;
    /** The tool whose subcommands to colour; the nearest ShellCliProvider's when left out. */
    cli?: ShellCli | null;
}) {
    const provided = useShellCli();

    return (
        // not-prose, so the article's quiet inline code style leaves it alone.
        <code className="not-prose rounded-[2px] bg-docs-terminal px-1.5 py-0.5 font-mono text-[0.85em] [overflow-wrap:anywhere] text-slate-200">
            {paint(commandTokens(code, cli === undefined ? provided : cli))}
        </code>
    );
}

/** One command as a line of a terminal: the `$ ` prompt, then the command coloured, wrapping at its flags. */
export function ShellCommandLine({
    text,
    cli,
}: {
    text: string;
    /** The tool whose subcommands to colour; the nearest ShellCliProvider's when left out. */
    cli?: ShellCli | null;
}) {
    const provided = useShellCli();

    return (
        <span className="block pl-[2ch] indent-[-2ch] whitespace-pre-wrap">
            <TerminalPrefix className={COLOURS.prompt}>{'$ '}</TerminalPrefix>
            {chunks(
                commandTokens(text, cli === undefined ? provided : cli),
            ).map((group, g) => (
                <span
                    key={g}
                    className="inline-block max-w-full indent-0 [overflow-wrap:anywhere] whitespace-pre-wrap"
                >
                    {paint(group)}
                </span>
            ))}
        </span>
    );
}
