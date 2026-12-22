import type { LineKind } from '../../components/docs/terminal';
import { specLines } from './spec-lines';

/*
 * A terminal figure's spec: an agent session, one line a line. `--- title`
 * starts a window, a line's mark gives its kind, `? ` asks a question whose
 * numbered choices follow, and any other line is output.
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

/**
 * Reads a terminal spec: `--- <title>` starts a window, a line's mark gives
 * its kind (`> ` the user, `$ ` a command, `⎿ ` output, `⏺ ` the agent,
 * `! ` a stop, `you $ ` the person), `? ` a question whose numbered choices
 * follow (`❯` marks the one chosen, else the first), and any other line is
 * printed as it is. Null when the spec has no lines.
 */
export function parseTerminal(code: string): TerminalSpec | null {
    const { caption, lines } = specLines(code);
    const windows: TermWindow[] = [];
    const current = () => {
        if (windows.length === 0) {
            windows.push({ title: 'terminal', items: [] });
        }

        return (windows.at(-1) as TermWindow).items;
    };

    for (const line of lines) {
        const title = /^---\s*(.*)$/.exec(line);

        if (title) {
            windows.push({ title: title[1] || 'terminal', items: [] });
            continue;
        }

        const items = current();
        const last = items.at(-1);
        const choice = /^(❯\s*)?\d+\.\s+(.+)$/.exec(line.trim());

        if (choice && last?.type === 'question') {
            if (choice[1]) {
                last.chosen = last.choices.length;
            }

            last.choices.push(choice[2]);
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
        } else if (last?.type === 'output') {
            last.lines.push(line);
        } else {
            items.push({ type: 'output', lines: [line] });
        }
    }

    return windows.length === 0 ? null : { caption, windows };
}
