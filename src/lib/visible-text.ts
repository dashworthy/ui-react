/**
 * Characters that draw nothing: format controls (zero-width spaces and
 * joiners, direction marks, embeddings and isolates, the byte order mark, the
 * soft hyphen), the other default-ignorable code points (variation selectors
 * and the Hangul fillers among them), the control characters other than the
 * tab and the line breaks (line feed, vertical tab, form feed, carriage
 * return), and the blank braille pattern.
 */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u0000-\u0008\u000E-\u001F\u007F-\u009F\u2800]/gu;

/**
 * A text's visible part: the text without the characters that draw nothing,
 * trimmed. A reason whose visible part is empty is blank, however many
 * characters it holds.
 */
export function visibleText(text: string): string {
    return text.replace(INVISIBLE, '').trim();
}
