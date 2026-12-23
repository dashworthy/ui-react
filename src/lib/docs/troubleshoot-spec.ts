/*
 * A troubleshoot spec: entries split by blank lines, one for each problem a
 * reader may meet. Each gives the symptom, the exact message, the fix, and
 * a terminal: the mistake under `try:`, then the right way under `then:`.
 */

export type TroubleshootEntry = {
    symptom: string;
    message: string;
    fix: string;
    /** The lines under `try:`, the mistake. */
    wrong: string[];
    /** The lines under `then:`, the right way. */
    right: string[];
};

const FIELDS = new Set(['symptom', 'message', 'fix']);

/** The spec's lines in entries: each run of lines that are not blank. */
function chunks(code: string): string[][] {
    const found: string[][] = [];
    let chunk: string[] = [];

    for (const line of code.replace(/\r\n?/g, '\n').split('\n')) {
        if (line.trim() !== '') {
            chunk.push(line);
        } else if (chunk.length > 0) {
            found.push(chunk);
            chunk = [];
        }
    }

    if (chunk.length > 0) {
        found.push(chunk);
    }

    return found;
}

/**
 * Reads a troubleshoot spec: entries split by blank lines, each with
 * `symptom:`, `message:`, `fix:`, and `try:` and `then:` each followed by
 * lines indented two spaces. Line endings may be `\r\n`. Null when a field
 * is missing or a line fits none. It splits each line at its first `:` by
 * index, so its time grows with the spec's length.
 */
export function parseTroubleshoot(code: string): TroubleshootEntry[] | null {
    const entries: TroubleshootEntry[] = [];

    for (const chunk of chunks(code)) {
        const fields = new Map<string, string>();
        const lines = { wrong: [] as string[], right: [] as string[] };
        let block: 'wrong' | 'right' | null = null;

        for (const line of chunk) {
            const colon = line.indexOf(':');
            const key = colon === -1 ? null : line.slice(0, colon);
            const value = colon === -1 ? '' : line.slice(colon + 1).trim();

            if (key !== null && FIELDS.has(key) && value !== '') {
                fields.set(key, value);
                block = null;
            } else if ((key === 'try' || key === 'then') && value === '') {
                block = key === 'try' ? 'wrong' : 'right';
            } else if (block !== null && line.startsWith('  ')) {
                lines[block].push(line.slice(2));
            } else {
                return null;
            }
        }

        const symptom = fields.get('symptom');
        const message = fields.get('message');
        const fix = fields.get('fix');

        if (!symptom || !message || !fix || lines.wrong.length === 0 || lines.right.length === 0) {
            return null;
        }

        entries.push({ symptom, message, fix, wrong: lines.wrong, right: lines.right });
    }

    return entries.length === 0 ? null : entries;
}
