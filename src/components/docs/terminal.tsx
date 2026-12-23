import { useEffect, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { flushSync } from 'react-dom';

import { watchScrollIn, whenPrinting } from '../../lib/docs/scroll-in';
import { RADII } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';

/*
 * The pieces of a terminal, shared by the docs' shell blocks and terminal
 * figures and by an animated terminal on a landing page: the dark window with
 * its three dots and title, the line kinds with their prefixes and colours,
 * the prompt box with numbered choices, and the typed reveal.
 */

/** The lead-in of a command's output, as on the home terminal; later lines indent to match. */
export const OUTPUT_LEAD = '  ⎿  ';
const OUTPUT_INDENT = '     ';

/** u: the user, c: a command, o: output, a: the agent, s: a stop, y: the person, q: a question */
export type LineKind = 'u' | 'c' | 'o' | 'a' | 's' | 'y' | 'q';

/**
 * Each line kind's classes: `line` for the line and its text, `mark` for its
 * prefix. Draw the prefix in a TerminalPrefix, which hides it from screen
 * readers.
 */
export const lineStyle: Record<
    LineKind,
    { line: string; mark: string; prefix: string }
> = {
    u: {
        line: 'mt-1.5 text-slate-100',
        mark: 'text-slate-500',
        prefix: '> ',
    },
    c: { line: 'text-slate-200', mark: 'text-sky-300', prefix: '$ ' },
    o: {
        line: 'pl-0.5 text-zinc-400',
        mark: 'text-zinc-700',
        prefix: OUTPUT_LEAD,
    },
    a: { line: 'text-zinc-200', mark: 'text-green-400', prefix: '⏺ ' },
    s: { line: 'text-amber-300', mark: 'text-amber-400', prefix: '⏺ ' },
    y: { line: 'text-amber-200', mark: 'text-amber-400', prefix: 'you $ ' },
    q: {
        line: 'my-1 rounded-[10px] border-solid [border-width:1px] border-white/10 px-3.5 py-3 text-zinc-100',
        mark: 'text-sky-400',
        prefix: '',
    },
};

/** A choice in a prompt box: sky with ❯ when chosen, dim when another was. */
export const choiceClass = (on: boolean, off: boolean) =>
    on ? 'text-sky-400' : off ? 'text-[#7c8aa0]' : 'text-zinc-300';

/**
 * A choice's text, `❯ 2. Reject` when chosen: the ❯ is hidden from screen
 * readers, which hear `(chosen)` instead.
 */
export const choiceText = (on: boolean, n: number, label: string): ReactNode => (
    <>
        <TerminalPrefix>{on ? '❯ ' : '  '}</TerminalPrefix>
        {`${n + 1}. ${label}`}
        {on && <span className="sr-only"> (chosen)</span>}
    </>
);

/**
 * A line's prefix, such as `$ `, `⏺ `, `❯ ` or the ⎿ lead-in: drawn for the
 * eye, but hidden from screen readers and left out of a selection.
 */
export function TerminalPrefix({
    className,
    children,
}: {
    className?: string;
    children: ReactNode;
}) {
    return (
        <span aria-hidden="true" className={cn('whitespace-pre select-none', className)}>
            {children}
        </span>
    );
}

/**
 * The window: a dark box with three dots and a centred title, painted from
 * the --docs-terminal and --docs-terminal-bar tokens, on screen and in print.
 * A docs block puts its tabs after the dots and its Copy button at the right;
 * the title then sits between them, in the room they leave, and is cut short
 * with an ellipsis rather than drawn over them. Its slot is a container, and
 * the title shows only when the slot is 2rem wide or more, room for a short
 * title such as `zsh` or the start of a long one: on a phone, beside three
 * tabs and Copy, it is hidden rather than cut to a sliver of a letter. It is
 * a named group, not a landmark, and `not-prose`, so an article's styles
 * leave it alone.
 */
export function TerminalWindow({
    title,
    label,
    tabs,
    actions,
    className,
    children,
}: {
    title?: string | null;
    label: string;
    tabs?: ReactNode;
    actions?: ReactNode;
    /** Classes added to the window, such as square bottom corners where a panel joins it. */
    className?: string;
    children: ReactNode;
}) {
    const inFlow = Boolean(tabs || actions);

    return (
        <div
            role="group"
            aria-label={label}
            className={cn(
                // Its top edge's light is a box-shadow of its own: Tailwind's shadow-[…] reads --tw-* variables that a shadow root never sets.
                'not-prose overflow-hidden bg-docs-terminal [box-shadow:inset_0_1px_0_rgba(255,255,255,.06)]',
                // Printed in its own colours: a browser drops backgrounds to print, which would leave light text on white.
                '[print-color-adjust:exact] [-webkit-print-color-adjust:exact]',
                RADII.terminal,
                className,
            )}
        >
            <div
                className={cn(
                    // A border sets its own style and width: Tailwind's border-b reads --tw-border-style, which a shadow root never sets.
                    'relative flex items-center gap-2 [border-bottom-style:solid] [border-bottom-width:1px] border-white/[.06] bg-docs-terminal-bar px-3.5',
                    inFlow ? 'py-1.5' : 'py-3',
                )}
            >
                <span className="size-3 flex-none rounded-full bg-[#ff5f57]" />
                <span className="size-3 flex-none rounded-full bg-[#febc2e]" />
                <span className="size-3 flex-none rounded-full bg-[#28c840]" />
                {title && !inFlow && (
                    <span className="pointer-events-none absolute inset-x-0 text-center text-xs text-zinc-400">
                        {title}
                    </span>
                )}
                {tabs && <div className="relative ml-2 min-w-0">{tabs}</div>}
                {title && inFlow && (
                    <span className="@container min-w-0 flex-1">
                        <span className="hidden truncate text-center text-xs text-zinc-400 @[2rem]:block">{title}</span>
                    </span>
                )}
                {actions && (
                    <div className="relative ml-auto flex-none">{actions}</div>
                )}
            </div>
            {children}
        </div>
    );
}

/**
 * The terminal palette, as hex, for code that is coloured outside Tailwind,
 * such as by a syntax highlighter's theme. `background` is the
 * --docs-terminal default. TERMINAL_TOKEN_CLASSES below uses the same values
 * as Tailwind classes, which must be written out in full.
 */
export const TERMINAL_PALETTE = {
    plain: '#e2e8f0',
    muted: '#94a3b8',
    comment: '#7c8aa0',
    sky: '#38bdf8',
    violet: '#a78bfa',
    pink: '#f472b6',
    amber: '#fbbf24',
    green: '#86efac',
    indigo: '#818cf8',
    background: '#0b1324',
} as const;

/** The colours of a terminal's tokens, shared by the docs' shell blocks and terminal figures. */
export const TERMINAL_TOKEN_CLASSES = {
    prompt: 'text-[#7c8aa0] select-none',
    lead: 'text-zinc-600 select-none',
    name: 'font-semibold text-white',
    subcommand: 'text-[#38bdf8]',
    run: 'text-[#fbbf24]',
    flag: 'text-[#a78bfa]',
    key: 'text-[#f472b6]',
    value: 'text-white',
    string: 'text-[#86efac]',
    comment: 'italic text-[#7c8aa0]',
    keyword: 'text-[#a78bfa]',
    plain: 'text-slate-200',
    output: 'text-[#cbd5e1]',
    punct: 'text-[#7c8aa0]',
    stage: 'text-[#38bdf8]',
    number: 'text-white',
    good: 'text-[#86efac]',
    wait: 'text-[#fbbf24]',
    bad: 'text-[#fb7185]',
} as const;

export type TokenColour = keyof typeof TERMINAL_TOKEN_CLASSES;

export interface Token {
    readonly text: string;
    readonly colour: TokenColour | null;
}

/** Tokens painted in their colours. */
export function paint(tokens: readonly Token[]): ReactNode[] {
    return tokens.map((token, n) => (
        <span
            key={n}
            className={token.colour ? TERMINAL_TOKEN_CLASSES[token.colour] : undefined}
        >
            {token.text}
        </span>
    ));
}

/*
 * The parts of an output line that get a colour of their own, in order of
 * precedence: a run id, a key=value pair, a stage name or the answer to a
 * gate, then status words and numbers. A stage name or an answer is known by
 * the words before it, which would take lookbehind to match here, and Safari
 * before 16.4 cannot load a pattern with lookbehind; so namedParts finds
 * them apart, and outputTokens takes whichever part starts first. A key is
 * at most 64 characters: an unbounded one is quadratic on a long dashed word
 * with no =.
 */
const OUTPUT_PART = new RegExp(
    [
        String.raw`(?<run>\br-\d{1,9}\b)`,
        String.raw`(?<key>\b[A-Za-z][\w.-]{0,63})=(?<value>\S+)`,
        String.raw`(?<good>✓|\b(?:passed|approved|done|no problems)\b)`,
        String.raw`(?<wait>\b(?:waits|waiting|[Ss]topped)\b)`,
        String.raw`(?<bad>\b(?:failed|timeout|lost)\b)`,
        String.raw`(?<number>\b\d+(?:\.\d+)?(?:ms|s|m|h|d)?\b)`,
    ].join('|'),
    'g',
);

/** The words that name a stage after them, such as `waiting at plan`, ending where the name starts. */
const BEFORE_STAGE = /\b(?:waits at|waiting at|at the gate|at gate|the gate|gate|to reach|reach) $/;
/**
 * The command that answers a gate, ending where its answer starts: in
 * `loom gate approve|reject r-0001`, the word after `gate` is the answer, or
 * a choice of answers, and names no stage.
 */
const BEFORE_ANSWER = /\bloom gate $/;
/** An answer, or answers to choose from with `|` between them: `approve|reject`. */
const ANSWERS = /^[A-Za-z][\w-]*(?:\|[A-Za-z][\w-]*)*/;
/**
 * How much of the line before a stage name or an answer BEFORE_STAGE and
 * BEFORE_ANSWER read: more than their longest words, `at the gate `, and the
 * character before them, so they match as on the whole line, but in a time
 * that does not grow with it.
 */
const BEFORE_STAGE_READS = 16;
const STAGE_NAME = /^[A-Za-z][\w-]*/;
/**
 * The gate form, `waits at the gate plan-ok` or `waits at gate plan-ok`: its
 * `the` and `gate` are words, and the name after them is the stage.
 */
const GATE_FORM = /^(?:the )?gate(?: |$)/;
/** A stage in a list of them, after a `· `: `· review (agent)`. */
const LISTED_STAGE = /^[A-Za-z][\w-]*(?= \((?:agent|command|group)\b)/;

/** A part of a line known by the words before it: where it starts, its text and its tokens. */
interface NamedPart {
    readonly start: number;
    readonly text: string;
    readonly tokens: readonly Token[];
}

/** The answers after `loom gate`: each the same colour, as the shell blocks colour them, with the `|` between them plain. */
function answerTokens(answers: string): Token[] {
    return answers.split('|').flatMap((answer, n): Token[] => [
        ...(n > 0 ? [{ text: '|', colour: 'output' as const }] : []),
        { text: answer, colour: 'subcommand' },
    ]);
}

/** The stage names and the answers to a gate in a line, in order. */
function namedParts(text: string): NamedPart[] {
    const parts: NamedPart[] = [];

    for (let start = 1; start < text.length; start += 1) {
        if (text[start - 1] !== ' ') {
            continue;
        }

        const before = text.slice(Math.max(0, start - BEFORE_STAGE_READS), start);
        const rest = text.slice(start);

        if (BEFORE_ANSWER.test(before)) {
            const answers = ANSWERS.exec(rest)?.[0];

            if (answers !== undefined) {
                parts.push({ start, text: answers, tokens: answerTokens(answers) });
            }

            continue;
        }

        const name = BEFORE_STAGE.test(before)
            ? GATE_FORM.test(rest)
                ? undefined
                : STAGE_NAME.exec(rest)?.[0]
            : before.endsWith('· ')
              ? LISTED_STAGE.exec(rest)?.[0]
              : undefined;

        if (name !== undefined) {
            parts.push({ start, text: name, tokens: [{ text: name, colour: 'stage' }] });
        }
    }

    return parts;
}

// A JSON string, number or literal, or a piece of punctuation.
const JSON_PART =
    /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false|null)|([{}[\],:])/g;

/**
 * The longest JSON line coloured: the string pattern backtracks once a
 * character, and a string of millions of characters overflows the stack.
 */
const JSON_COLOURED_UP_TO = 100_000;

/**
 * JSON as tokens: keys pink, strings green, numbers and literals white,
 * punctuation muted. Text that is not JSON is one plain output token: its
 * pattern is quadratic on an unclosed string full of escaped quotes. So is
 * JSON longer than 100,000 characters, which could overflow the stack.
 */
export function jsonTokens(text: string): Token[] {
    return isJson(text) ? paintJsonUpTo(text) : [{ text, colour: 'output' }];
}

/** JSON as tokens, or one plain output token if it is too long to colour. */
function paintJsonUpTo(text: string): Token[] {
    if (text.length > JSON_COLOURED_UP_TO) {
        return [{ text, colour: 'output' }];
    }

    try {
        return paintJson(text);
    } catch (error) {
        // The stack ran out all the same, as it may on a smaller stack.
        if (error instanceof RangeError) {
            return [{ text, colour: 'output' }];
        }

        throw error;
    }
}

/** Whether text parses as JSON. */
function isJson(text: string): boolean {
    try {
        JSON.parse(text);

        return true;
    } catch {
        return false;
    }
}

/** Tokens of text that parses as JSON. */
function paintJson(text: string): Token[] {
    const tokens: Token[] = [];
    let at = 0;

    for (const match of text.matchAll(JSON_PART)) {
        const start = match.index ?? 0;

        if (start > at) {
            tokens.push({ text: text.slice(at, start), colour: 'output' });
        }

        const [, string, colon, number, literal] = match;

        if (string !== undefined) {
            tokens.push({ text: string, colour: colon ? 'key' : 'string' });

            if (colon) {
                tokens.push({ text: colon, colour: 'punct' });
            }
        } else {
            tokens.push({
                text: match[0],
                colour:
                    number !== undefined || literal !== undefined
                        ? 'value'
                        : 'punct',
            });
        }

        at = start + match[0].length;
    }

    if (at < text.length) {
        tokens.push({ text: text.slice(at), colour: 'output' });
    }

    return tokens;
}

/** Whether a line is a JSON object or array. */
function isJsonLine(text: string): boolean {
    return /^\s*[[{]/.test(text) && isJson(text);
}

/**
 * Follows a line as its tokens are pushed, to tell whether a key match is the
 * end of a longer dotted or dashed word, such as `a.b.….key=1` past the 64
 * characters a key may have: a key could have begun earlier in the word, at a
 * letter after a non-word character, and taken it all. It keeps where the
 * earliest such key begins in the `[\w.-]` word the line has reached, even
 * with a number or a run id pushed in the word since. A key never begins
 * where a run id does, which comes first, nor inside a token, which a key
 * would have had to begin before. It reads each character once.
 */
function keyStarts(text: string) {
    let keyFrom = -1;

    const canBeginKey = (at: number) => /[A-Za-z]/.test(text[at]) && (at === 0 || !/\w/.test(text[at - 1]));

    /** Reads text from `from` to `to`: between tokens if `between`, else a token, where only its first character may begin a key, if `keyFirst`. */
    const read = (from: number, to: number, between: boolean, keyFirst: boolean) => {
        for (let at = from; at < to; at += 1) {
            if (!/[\w.-]/.test(text[at])) {
                keyFrom = -1;
            } else if (keyFrom === -1 && (between || (keyFirst && at === from)) && canBeginKey(at)) {
                keyFrom = at;
            }
        }
    };

    return {
        /** Text between tokens. */
        between: (from: number, to: number) => read(from, to, true, true),
        /** A token; a key is tried before it at its start unless it is a run id. */
        token: (from: number, to: number, keyFirst: boolean) => read(from, to, false, keyFirst),
        /** Whether a key that matches at `start`, once the text before it is read, could have begun earlier in its word. */
        isCut: (start: number) => keyFrom !== -1 && keyFrom < start,
    };
}

/** An output line as tokens: error lines (`loom: …`, `error`, `FAIL`) rose; a JSON line as JSON; run ids, names, values and status words coloured. */
export function outputTokens(text: string): Token[] {
    if (/^(loom: |error\b|FAIL\b)/i.test(text)) {
        return [{ text, colour: 'bad' }];
    }

    if (isJsonLine(text)) {
        return paintJsonUpTo(text);
    }

    const tokens: Token[] = [];
    const parts = namedParts(text);
    const keys = keyStarts(text);
    let next = 0;
    let match: RegExpExecArray | null = null;
    let searched = false;
    let at = 0;

    for (;;) {
        while (next < parts.length && parts[next].start < at) {
            next += 1;
        }

        // A match that starts at or after `at` is the one a search from `at`
        // would find, so the line is searched again only once `at` passes
        // it: searching from every stage name or answer is quadratic.
        if (!searched || (match !== null && match.index < at)) {
            OUTPUT_PART.lastIndex = at;
            match = OUTPUT_PART.exec(text);
            searched = true;
        }

        const groups = match?.groups ?? {};
        const part = next < parts.length ? parts[next] : undefined;
        // A stage name or an answer takes precedence over all but a run id or key=value starting where it does.
        const partFirst =
            part !== undefined &&
            (match === null ||
                part.start < match.index ||
                (part.start === match.index &&
                    groups.run === undefined &&
                    groups.key === undefined));

        if (partFirst) {
            if (part.start > at) {
                tokens.push({ text: text.slice(at, part.start), colour: 'output' });
                keys.between(at, part.start);
            }

            // Not push(...part.tokens): a spread puts each token on the stack, and an answer of 53,000 choices overflows it.
            for (const token of part.tokens) {
                tokens.push(token);
            }
            keys.token(part.start, part.start + part.text.length, true);
            at = part.start + part.text.length;

            continue;
        }

        if (match === null) {
            break;
        }

        const start = match.index;

        if (start > at) {
            tokens.push({ text: text.slice(at, start), colour: 'output' });
            keys.between(at, start);
        }

        const cut = groups.key !== undefined && keys.isCut(start);

        keys.token(start, start + match[0].length, groups.run === undefined);

        if (cut) {
            tokens.push({ text: match[0], colour: 'output' });
        } else if (groups.key !== undefined) {
            tokens.push(
                { text: groups.key, colour: 'key' },
                { text: '=', colour: 'output' },
                { text: groups.value ?? '', colour: 'value' },
            );
        } else {
            const colour = (
                ['run', 'good', 'wait', 'bad', 'number'] as const
            ).find((name) => groups[name] !== undefined);
            tokens.push({ text: match[0], colour: colour ?? 'output' });
        }

        at = start + match[0].length;
    }

    if (at < text.length) {
        tokens.push({ text: text.slice(at), colour: 'output' });
    }

    return tokens;
}

/**
 * One output line: the ⎿ lead-in on the first, an indent on the rest, and its
 * text coloured. The lead-in and the indent sit in cells five characters
 * wide: the ⎿ may come from a fallback font wider than the code font, which
 * would push the first line's text past the rest.
 */
export function OutputLine({ text, first }: { text: string; first: boolean }) {
    return (
        <span className="flex min-h-[1lh]">
            <TerminalPrefix className={cn('w-[5ch] flex-none', TERMINAL_TOKEN_CLASSES.lead)}>
                {first ? OUTPUT_LEAD : OUTPUT_INDENT}
            </TerminalPrefix>
            <span className="min-w-0 [overflow-wrap:anywhere] whitespace-pre-wrap">
                {paint(outputTokens(text))}
            </span>
        </span>
    );
}

/* ------------------------------------------------------------ animation */

/** How far a terminal's reveal has got: the steps before `step` are shown, and `chars` of it are typed. */
export type Reveal = { readonly step: number; readonly chars: number };

const TYPE_MS = 30;
/** The most steps a command types in, 30ms apart: about a second, however long it is. */
const TYPE_STEPS = 33;
const LINE_MS = 120;
const MAX_ANIMATED_LINES = 20;

/** Whether a terminal of these steps animates: a few lines, at least one typed. */
export function isAnimated(steps: readonly number[]): boolean {
    return steps.length <= MAX_ANIMATED_LINES && steps.some((n) => n > 0);
}

/**
 * Reveals a terminal's steps once it scrolls into view, once per page load:
 * a typed step (its length in characters) types a character every 30ms, or
 * for one longer than 33 characters, in 33 steps 30ms apart, each typing its
 * share of the command, so a command takes longer as it grows, up to about
 * a second; every other step (0) appears 120ms after the one before. It
 * plays once 40% of the terminal is in view, or for one taller than the
 * window, once it fills 40% of the window. The server, a reader who prefers
 * reduced motion, a terminal that does not animate, one already in view when
 * the page draws it and a page being printed all show every step at once,
 * and so does the render on which the steps change; the hidden steps keep
 * their space, so nothing moves.
 */
export function useReveal(
    ref: RefObject<HTMLElement | null>,
    steps: readonly number[],
): Reveal {
    const key = steps.join(',');
    // The steps the reveal is of: steps that differ from them show whole
    // from their first render, before the effect below catches up.
    const [reveal, setReveal] = useState({
        key,
        step: steps.length,
        chars: 0,
    });

    useEffect(() => {
        const element = ref.current;
        const counts = key === '' ? [] : key.split(',').map(Number);
        const showAll = () =>
            setReveal((shown) =>
                shown.key === key && shown.step === counts.length && shown.chars === 0
                    ? shown
                    : { key, step: counts.length, chars: 0 },
            );

        // Steps that change show whole, whatever the last ones had reached.
        showAll();

        if (
            element === null ||
            !isAnimated(counts) ||
            typeof IntersectionObserver === 'undefined' ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
            return;
        }

        let timer: number | undefined;

        // Step `step` shown to its `tick`th typing step of min(length, 33).
        const run = (step: number, tick: number) => {
            const length = counts[step] ?? 0;
            const ticks = Math.min(length, TYPE_STEPS);
            setReveal({ key, step, chars: ticks > 0 ? Math.round((tick * length) / ticks) : 0 });

            if (step >= counts.length) {
                return;
            }

            if (tick < ticks) {
                timer = window.setTimeout(() => run(step, tick + 1), TYPE_MS);
            } else {
                timer = window.setTimeout(() => run(step + 1, 0), LINE_MS);
            }
        };

        const stopWatching = watchScrollIn(element, {
            hide: () => setReveal({ key, step: 0, chars: 0 }),
            play: () => run(0, 0),
        });
        const stopPrinting = whenPrinting(() => {
            stopWatching();
            window.clearTimeout(timer);
            flushSync(showAll);
        });

        return () => {
            stopWatching();
            stopPrinting();
            window.clearTimeout(timer);
        };
    }, [ref, key]);

    return reveal.key === key
        ? { step: reveal.step, chars: reveal.chars }
        : { step: steps.length, chars: 0 };
}

/** Whether step `n` shows: 'shown', 'typing' (partly typed) or 'hidden'. */
export function stateOf(
    reveal: Reveal,
    n: number,
): 'shown' | 'typing' | 'hidden' {
    if (n < reveal.step) {
        return 'shown';
    }

    return n === reveal.step ? 'typing' : 'hidden';
}

/** The caret drawn while a line types: it takes no space, so nothing moves. */
export function Caret() {
    return (
        <span className="relative" aria-hidden="true">
            <span className="absolute top-[0.2em] left-0 h-[1.1em] w-[0.6em] bg-slate-300" />
        </span>
    );
}

/**
 * Tokens with the first `chars` characters shown and the rest kept, invisible,
 * in their place; with the caret after the shown part. Screen readers get the
 * whole text at once instead of the part typed so far.
 */
export function typed(tokens: readonly Token[], chars: number): ReactNode[] {
    const out: ReactNode[] = [];
    let left = chars;
    let hasCaret = false;

    tokens.forEach((token, n) => {
        const className = token.colour
            ? TERMINAL_TOKEN_CLASSES[token.colour]
            : undefined;
        const shown = token.text.slice(0, Math.max(0, left));
        const rest = token.text.slice(shown.length);
        left -= token.text.length;

        if (shown !== '') {
            out.push(
                <span key={`s${n}`} className={className}>
                    {shown}
                </span>,
            );
        }

        if (rest !== '') {
            if (!hasCaret) {
                out.push(<Caret key="caret" />);
                hasCaret = true;
            }

            out.push(
                <span key={`r${n}`} className={cn(className, 'invisible')}>
                    {rest}
                </span>,
            );
        }
    });

    if (!hasCaret) {
        out.push(<Caret key="caret" />);
    }

    return [
        <span key="whole" className="sr-only">
            {tokens.map((token) => token.text).join('')}
        </span>,
        <span key="typed" aria-hidden="true">
            {out}
        </span>,
    ];
}
