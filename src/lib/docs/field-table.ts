import type { ReactNode } from 'react';

/*
 * What a field table reads from its rows: the Required and Default columns,
 * and whether a row's text matches the filter. Kept apart from the table so
 * it can be tested without React.
 */

/** A cell's text when it is a string or a number, '' when it is empty, and null for any other content. */
function plain(cell: ReactNode): string | null {
    if (cell === null || cell === undefined || typeof cell === 'boolean') {
        return '';
    }

    return typeof cell === 'string' || typeof cell === 'number' ? String(cell).trim() : null;
}

export type FieldRead = {
    required: boolean;
    /** The default, or null when the table has none or it is "none". */
    fallback: ReactNode;
};

/**
 * Reads a table's Required and Default columns into each row, and gives the
 * columns left to show. A Required cell of `yes` or `required`, and a Default
 * cell of `none`, `no`, `—`, `-` or nothing, are read as text, so write them
 * as plain strings. A Default cell of `required` marks the field required.
 * Any other default, such as `<code>24h</code>`, is shown.
 */
export function readFields(
    head: string[],
    rows: ReactNode[][],
): { columns: number[]; rows: FieldRead[]; hasRequired: boolean } {
    const find = (name: string) => head.findIndex((label) => label.trim().toLowerCase() === name);
    const required = find('required');
    const fallback = find('default');
    const yes = (cell: ReactNode) => /^(yes|required)$/i.test(plain(cell) ?? '');

    const read = rows.map((cells) => {
        const value = fallback > 0 ? cells[fallback] : null;
        const text = plain(value);
        const none = text !== null && /^(none|required|no|—|-)?$/i.test(text);

        return {
            required:
                (required > 0 && yes(cells[required])) || (fallback > 0 && /^required$/i.test(text ?? '')),
            fallback: fallback > 0 && !none ? value : null,
        };
    });

    return {
        columns: head.map((_, n) => n).filter((n) => n === 0 || (n !== required && n !== fallback)),
        rows: read,
        hasRequired: read.some((row) => row.required),
    };
}

/** Whether a row's text holds every word of the filter, in any case. */
export function rowMatches(text: string, query: string): boolean {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const lower = text.toLowerCase();

    return words.every((word) => lower.includes(word));
}
