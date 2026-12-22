/*
 * A folder tree's spec: one file or folder a line, two spaces a level, and
 * a note after `#`. A name that ends in `/` is a folder.
 */

export type TreeRowSpec = { depth: number; name: string; note?: string };

export type TreeSpec = { caption: string | null; rows: TreeRowSpec[] };

/** Reads a tree spec: two spaces a level, `name  # note`. Null when a line does not fit. */
export function parseTree(code: string): TreeSpec | null {
    const caption = /^\s*caption:\s*(.+)$/m.exec(code)?.[1] ?? null;
    const rows: TreeRowSpec[] = [];

    for (const line of code.split('\n')) {
        if (line.trim() === '' || /^\s*caption:/.test(line)) {
            continue;
        }

        const m = /^( *)(\S(?:.*?\S)?)(?:\s+#\s*(.*))?$/.exec(line);

        if (!m || m[1].length % 2 !== 0) {
            return null;
        }

        const depth = m[1].length / 2;

        if (depth > (rows.at(-1)?.depth ?? -1) + 1) {
            return null;
        }

        rows.push({ depth, name: m[2], ...(m[3] && { note: m[3] }) });
    }

    return rows.length === 0 ? null : { caption, rows };
}
