/*
 * The docs' diagrams are drawn from small text specs, such as a flow's
 * stages and routes. Every spec may carry a `caption: …` line and `#`
 * comments; these helpers split them off.
 */

/** Splits off `caption: …` lines and comments, leaving the spec's own lines. */
export function specLines(code: string): { caption: string | null; lines: string[] } {
    let caption: string | null = null;
    const lines: string[] = [];

    for (const raw of code.split('\n')) {
        // trimEnd trims what /\s+$/ did, in linear time: that pattern is
        // quadratic on a long run of spaces inside a line.
        const line = raw.trimEnd();
        // Only the head is matched, and the rest trimmed: a pattern for the
        // whole line, such as /^\s*caption:\s*(.+)$/, is quadratic on a long
        // run of spaces before a \r or U+2028 inside the line.
        const head = /^\s*caption:/.exec(line);
        const text = head ? line.slice(head[0].length).trim() : '';

        if (text !== '') {
            caption = text;
        } else if (line.trim() !== '' && !/^\s*#/.test(line)) {
            lines.push(line);
        }
    }

    return { caption, lines };
}
