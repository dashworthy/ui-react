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
        const m = /^\s*caption:\s*(.+)$/.exec(line);

        if (m) {
            caption = m[1];
        } else if (line.trim() !== '' && !/^\s*#/.test(line)) {
            lines.push(line);
        }
    }

    return { caption, lines };
}
