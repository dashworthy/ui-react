import { specLines } from './spec-lines';

/*
 * A folder tree's spec: one file or folder a line, two spaces a level, and
 * a note after `#`. A name that ends in `/` is a folder. Like every spec, it
 * may carry a `caption: …` line and `#` comment lines.
 */

export type TreeRowSpec = { depth: number; name: string; note?: string };

export type TreeSpec = { caption: string | null; rows: TreeRowSpec[] };

/** Where a row's note starts: the first `#` after a space or tab, or -1. */
function noteMark(line: string, from: number): number {
    for (let at = line.indexOf('#', from); at !== -1; at = line.indexOf('#', at + 1)) {
        if (at > from && (line[at - 1] === ' ' || line[at - 1] === '\t')) {
            return at;
        }
    }

    return -1;
}

/**
 * Reads a tree spec: two spaces a level, `name  # note`. Line endings may be
 * `\r\n`, and spaces at a line's end are ignored. A bare `caption:` sets no
 * caption. Null when a line does not fit. It reads each line once, by
 * index, so its time grows with the spec's length.
 */
export function parseTree(code: string): TreeSpec | null {
    const { caption, lines } = specLines(code.replace(/\r\n?/g, '\n'));
    const rows: TreeRowSpec[] = [];

    for (const line of lines) {
        if (line.trim() === 'caption:') {
            continue;
        }

        let indent = 0;

        while (line[indent] === ' ') {
            indent += 1;
        }

        // A tab or other space after the indent does not fit.
        if (indent % 2 !== 0 || line[indent].trim() === '') {
            return null;
        }

        const depth = indent / 2;

        if (depth > (rows.at(-1)?.depth ?? -1) + 1) {
            return null;
        }

        const mark = noteMark(line, indent);
        const name = (mark === -1 ? line.slice(indent) : line.slice(indent, mark)).trimEnd();
        const note = mark === -1 ? '' : line.slice(mark + 1).trim();

        rows.push({ depth, name, ...(note !== '' && { note }) });
    }

    return rows.length === 0 ? null : { caption, rows };
}
