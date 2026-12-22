import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { tokenizePlain } from '../../lib/code/tokens';
import type { CodeLanguage, CodeToken, CodeTokenKind } from '../../lib/code/tokens';
import { tokenizeYaml } from '../../lib/code/yaml-tokens';
import type { WordSegment } from '../../lib/diff/line-diff';
import { cn } from '../../lib/utils';

/** The theme colour each kind of token is drawn in; plain text takes the view's own colour. */
const TOKEN_CLASSES: Record<CodeTokenKind, string | undefined> = {
    text: undefined,
    key: 'text-code-key',
    string: 'text-code-string',
    number: 'text-code-number',
    boolean: 'text-code-boolean',
    null: 'text-code-boolean',
    comment: 'text-code-comment italic',
    anchor: 'text-code-anchor',
    alias: 'text-code-anchor',
    tag: 'text-code-anchor',
    block: 'text-code-anchor',
    punctuation: 'text-code-line-number',
};

/**
 * A text's lines as tokens, coloured for `language` or plain without one. A final newline ends
 * the last line rather than starting an empty one, and empty text has no lines.
 */
export function codeLines(code: string, language?: CodeLanguage): CodeToken[][] {
    if (code === '') {
        return [];
    }

    const lines = language === 'yaml' ? tokenizeYaml(code) : tokenizePlain(code);

    return /\r?\n$/.test(code) ? lines.slice(0, -1) : lines;
}

/** A stretch of a line: a token, or part of one where a changed word starts or ends inside it. */
type Piece = { kind: CodeTokenKind; text: string; changed: boolean };

/** Cuts tokens at the edges of the changed words, so each piece is one kind and either changed or not. */
function pieces(tokens: CodeToken[], marks: WordSegment[] | undefined): Piece[] {
    if (!marks) {
        return tokens.map((token) => ({ ...token, changed: false }));
    }

    const out: Piece[] = [];
    let mark = 0;
    let markLeft = marks[0]?.text.length ?? Infinity;

    for (const token of tokens) {
        let text = token.text;

        while (text.length > 0) {
            const take = Math.min(text.length, markLeft);
            out.push({ kind: token.kind, text: text.slice(0, take), changed: marks[mark]?.changed ?? false });
            text = text.slice(take);
            markLeft -= take;

            if (markLeft === 0) {
                mark++;
                markLeft = marks[mark]?.text.length ?? Infinity;
            }
        }
    }

    return out;
}

/**
 * Draws one line's tokens in their colours. With `marks` from a word diff, the changed words sit
 * in `<del>` (removed) or `<ins>` (added) on a stronger background.
 */
export function CodeTokens({ tokens, marks, markAs }: { tokens: CodeToken[]; marks?: WordSegment[]; markAs?: 'added' | 'removed' }): ReactNode {
    const all = pieces(tokens, marks);
    const runs: Piece[][] = [];

    for (const piece of all) {
        const run = runs.at(-1);

        if (run && run[0].changed === piece.changed) {
            run.push(piece);
        } else {
            runs.push([piece]);
        }
    }

    const draw = (piece: Piece, index: number) => {
        const className = TOKEN_CLASSES[piece.kind];

        return className ? (
            <span key={index} className={className}>
                {piece.text}
            </span>
        ) : (
            <Fragment key={index}>{piece.text}</Fragment>
        );
    };

    return runs.map((run, index) => {
        if (!run[0].changed) {
            return <Fragment key={index}>{run.map(draw)}</Fragment>;
        }

        const Mark = markAs === 'removed' ? 'del' : 'ins';

        return (
            <Mark
                key={index}
                className={cn('rounded-xs no-underline', markAs === 'removed' ? 'bg-diff-removed-word' : 'bg-diff-added-word')}
            >
                {run.map(draw)}
            </Mark>
        );
    });
}
