/** What a stretch of code is, for colouring only: nothing is parsed or checked. */
export type CodeTokenKind =
    | 'text'
    | 'key'
    | 'string'
    | 'number'
    | 'boolean'
    | 'null'
    | 'comment'
    | 'anchor'
    | 'alias'
    | 'tag'
    | 'block'
    | 'punctuation';

/** A stretch of one line and its kind. A line's tokens joined give the line back. */
export type CodeToken = { kind: CodeTokenKind; text: string };

/** The languages the code and diff views colour. Without one, text is shown plain. */
export type CodeLanguage = 'yaml';

/**
 * Splits text into lines at LF, CRLF or a lone CR, as YAML does, keeping no line ending. Empty
 * text is one empty line.
 */
export function splitLines(text: string): string[] {
    return text.split(/\r\n|\r|\n/);
}

/** The numbers (from 1) of the lines a lone CR ends: a line break that some tools don't treat as one. */
export function linesEndingInCarriageReturn(text: string): Set<number> {
    const found = new Set<number>();
    let line = 1;

    for (const brk of text.matchAll(/\r\n|\r|\n/g)) {
        if (brk[0] === '\r') {
            found.add(line);
        }

        line++;
    }

    return found;
}

/** One `text` token per non-empty line: how text with no language is shown. */
export function tokenizePlain(text: string): CodeToken[][] {
    return splitLines(text).map((line) => (line === '' ? [] : [{ kind: 'text', text: line }]));
}
