/** The bidirectional embedding, override and isolate controls: U+202A to U+202E and U+2066 to U+2069. */
const BIDI_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/g;

/**
 * Text from a run's data, for a title, a label or a live region: without
 * bidirectional controls, which would reverse or reorder whatever is read
 * or shown after them. Shown text keeps them, isolated (see `Isolated`).
 */
export function plainText(text: string): string {
    return text.replace(BIDI_CONTROLS, '');
}

/** Text cut to at most `length` characters, an ellipsis the last of them when it was cut. */
export function cutText(text: string, length: number): string {
    const characters = Array.from(text);

    return characters.length > length ? `${characters.slice(0, length - 1).join('')}…` : text;
}
