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

/**
 * Reads a troubleshoot spec: entries split by blank lines, each with
 * `symptom:`, `message:`, `fix:`, and `try:` and `then:` each followed by
 * lines indented two spaces. Null when a field is missing or a line fits none.
 */
export function parseTroubleshoot(code: string): TroubleshootEntry[] | null {
    const entries: TroubleshootEntry[] = [];

    for (const chunk of code.trim().split(/\n\s*\n/)) {
        const fields: Record<string, string> = {};
        const lines = { wrong: [] as string[], right: [] as string[] };
        let block: 'wrong' | 'right' | null = null;

        for (const line of chunk.split('\n')) {
            const field = /^(symptom|message|fix):\s*(.+)$/.exec(line);
            const opens = /^(try|then):\s*$/.exec(line);

            if (field) {
                fields[field[1]] = field[2].trim();
                block = null;
            } else if (opens) {
                block = opens[1] === 'try' ? 'wrong' : 'right';
            } else if (
                block !== null &&
                line.startsWith('  ') &&
                line.trim() !== ''
            ) {
                lines[block].push(line.slice(2));
            } else {
                return null;
            }
        }

        if (
            !fields.symptom ||
            !fields.message ||
            !fields.fix ||
            lines.wrong.length === 0 ||
            lines.right.length === 0
        ) {
            return null;
        }

        entries.push({
            symptom: fields.symptom,
            message: fields.message,
            fix: fields.fix,
            wrong: lines.wrong,
            right: lines.right,
        });
    }

    return entries.length === 0 ? null : entries;
}
