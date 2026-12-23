/*
 * The development warning the run views give for ids given twice, shared so
 * each view names them alike. Internal: no entry exports it.
 */

/** True outside a production build: a bundler writes the build's NODE_ENV in, and a page with none has no process. */
export function isDevelopment(): boolean {
    try {
        return process.env.NODE_ENV !== 'production';
    } catch {
        return true;
    }
}

/** How many of the ids given twice the development warning names. */
export const DUPLICATES_NAMED = 20;

/** The controls and the bidirectional characters, which the warning writes as escapes. */
const UNPRINTABLE = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** An id as the warning names it: quoted, a control or a bidirectional character in it written as `\u{…}`. */
export function quotedId(id: unknown): string {
    const escaped = String(id)
        .replace(/["\\]/g, '\\$&')
        .replace(UNPRINTABLE, (character) => `\\u{${character.codePointAt(0)!.toString(16).toUpperCase()}}`);

    return `"${escaped}"`;
}

/** The ids a warning names: the first `DUPLICATES_NAMED`, each quoted (see `quotedId`), then how many more, as in `"a", "b", and 3 more,`. */
export function nameIds(ids: readonly unknown[]): string {
    const named = ids.slice(0, DUPLICATES_NAMED).map(quotedId);
    const more = ids.length - named.length;

    return `${named.join(', ')}${more > 0 ? `, and ${more} more,` : ''}`;
}
