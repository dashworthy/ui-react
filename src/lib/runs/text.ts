/**
 * The bidirectional controls and marks: the embeddings, overrides and
 * isolates (U+202A to U+202E, U+2066 to U+2069), and the left-to-right,
 * right-to-left and Arabic letter marks (U+200E, U+200F, U+061C).
 */
const BIDI_CONTROLS = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;

/**
 * Text from a run's data, as the data holds it: a string as it is, a number
 * or a bigint written out, and anything else (null, nothing, an object) as
 * no text. A host's JSON may send any of them where a string goes, and a
 * view draws what comes rather than throw.
 */
export function dataText(value: unknown): string {
    if (typeof value === 'string') {
        return value;
    }

    return typeof value === 'number' || typeof value === 'bigint' ? String(value) : '';
}

/**
 * Text from a run's data, for a title, a label or a live region (see
 * `dataText`): without bidirectional controls or marks, which would reverse
 * or reorder whatever is read or shown after them. Shown text keeps them,
 * isolated (see `Isolated`).
 */
export function plainText(text: unknown): string {
    return dataText(text).replace(BIDI_CONTROLS, '');
}

/**
 * The name a view shows for a node: its name as text (see `dataText`), or,
 * when that is empty, its id. It keeps any bidirectional controls, for
 * shown text that is isolated; pass it through `plainText` for a label.
 */
export function nodeName(node: { readonly id?: unknown; readonly name?: unknown }): string {
    const name = dataText(node.name);

    return plainText(name) !== '' ? name : dataText(node.id);
}

/**
 * Text set apart, between U+2068 (first strong isolate) and U+2069 (pop
 * directional isolate), for a `title` that joins text from the data with
 * the view's own words: a right-to-left name does not then move a count or
 * a colon after it. Pass it text that `plainText` has cleaned.
 */
export function isolate(text: string): string {
    return `\u2068${text}\u2069`;
}

/** Text cut to at most `length` characters, an ellipsis the last of them when it was cut. */
export function cutText(text: string, length: number): string {
    const characters = Array.from(text);

    return characters.length > length ? `${characters.slice(0, length - 1).join('')}…` : text;
}
