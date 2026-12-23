import type { LineKind } from '../../components/docs/terminal';
import { specLines } from './spec-lines';

/*
 * A terminal figure's spec: an agent session, one line a line. `window:
 * title` starts a window, a line's mark gives its kind, `? ` asks a
 * question whose numbered choices follow, and any other line is output. A
 * line that starts with `\` is output too, printed without the `\`: so
 * output such as `window: 3`, `$ 5`, `# a heading` or `caption: …` can be
 * shown as it is.
 */

export type TermItem =
    | { type: 'line'; kind: LineKind; text: string }
    | { type: 'question'; text: string; choices: string[]; chosen: number }
    | { type: 'output'; lines: string[] };

export type TermWindow = { title: string; items: TermItem[] };

export type TerminalSpec = { caption: string | null; windows: TermWindow[] };

/** The marks a terminal spec's line starts with, and the kind of line each makes. */
const TERM_MARKS: [string, LineKind][] = [
    ['you $ ', 'y'],
    ['$ ', 'c'],
    ['> ', 'u'],
    ['⎿ ', 'o'],
    ['⏺ ', 'a'],
    ['! ', 's'],
];

/** The line that starts a window: `window: title`. */
const WINDOW_MARK = 'window:';

/** A numbered choice, `2. Reject` or `❯ 2. Reject`: whether it is marked chosen, and its label. Null for any other line. */
function readChoice(line: string): { chosen: boolean; label: string } | null {
    let rest = line.trim();
    const chosen = rest.startsWith('❯');

    if (chosen) {
        rest = rest.slice(1).trimStart();
    }

    let digits = 0;

    while (rest[digits] >= '0' && rest[digits] <= '9') {
        digits += 1;
    }

    const label = rest.slice(digits + 1).trim();

    // Digits, a dot, then a space or tab before the label.
    return digits > 0 && rest[digits] === '.' && /^\s/.test(rest.slice(digits + 1)) && label !== ''
        ? { chosen, label }
        : null;
}

/**
 * Reads a terminal spec: `window: <title>` starts a window, a line's mark
 * gives its kind (`> ` the user, `$ ` a command, `⎿ ` output, `⏺ ` the
 * agent, `! ` a stop, `you $ ` the person), `? ` a question whose numbered
 * choices follow (`❯` marks the one chosen, else the first), a line that
 * starts with `\` is output without it, and any other line is printed as it
 * is. Line endings may be `\r\n`. Null when the spec has no lines, though
 * it may have `window:` lines. It reads
 * each line once, by index, so its time grows with the spec's length.
 */
export function parseTerminal(code: string): TerminalSpec | null {
    const { caption, lines } = specLines(code.replace(/\r\n?/g, '\n'));
    const windows: TermWindow[] = [];
    const current = () => {
        if (windows.length === 0) {
            windows.push({ title: 'terminal', items: [] });
        }

        return (windows.at(-1) as TermWindow).items;
    };
    const print = (items: TermItem[], line: string) => {
        const last = items.at(-1);

        if (last?.type === 'output') {
            last.lines.push(line);
        } else {
            items.push({ type: 'output', lines: [line] });
        }
    };

    for (const line of lines) {
        if (line.startsWith(WINDOW_MARK)) {
            windows.push({ title: line.slice(WINDOW_MARK.length).trim() || 'terminal', items: [] });
            continue;
        }

        const items = current();

        if (line.startsWith('\\')) {
            print(items, line.slice(1));
            continue;
        }

        const last = items.at(-1);
        const choice = readChoice(line);

        if (choice && last?.type === 'question') {
            if (choice.chosen) {
                last.chosen = last.choices.length;
            }

            last.choices.push(choice.label);
            continue;
        }

        if (line.startsWith('? ')) {
            items.push({
                type: 'question',
                text: line.slice(2),
                choices: [],
                chosen: 0,
            });
            continue;
        }

        const mark = TERM_MARKS.find(([prefix]) => line.startsWith(prefix));

        if (mark) {
            items.push({
                type: 'line',
                kind: mark[1],
                text: line.slice(mark[0].length),
            });
        } else {
            print(items, line);
        }
    }

    return windows.some((window) => window.items.length > 0) ? { caption, windows } : null;
}
