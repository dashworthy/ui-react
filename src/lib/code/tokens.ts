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

/** Splits text into lines at LF or CRLF, keeping no line ending. Empty text is one empty line. */
export function splitLines(text: string): string[] {
    return text.split(/\r\n|\n/);
}

/** One `text` token per non-empty line: how text with no language is shown. */
export function tokenizePlain(text: string): CodeToken[][] {
    return splitLines(text).map((line) => (line === '' ? [] : [{ kind: 'text', text: line }]));
}
