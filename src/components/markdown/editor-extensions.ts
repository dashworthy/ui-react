import { defaultKeymap, history, historyKeymap, insertNewline } from '@codemirror/commands';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, LanguageSupport, syntaxHighlighting } from '@codemirror/language';
import { Annotation, EditorState, Prec } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, highlightSpecialChars, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';

import { markdownAction } from '../../lib/markdown/format';
import type { MarkdownAction } from '../../lib/markdown/format';

/*
 * The markdown editor's CodeMirror setup: the markdown language, its
 * colours, the keys, and a theme drawn from the theme's CSS variables, so
 * it follows .dark, and a shadow root that holds theme.css, as the rest of
 * ui-react does. CodeMirror mounts its own styles in the root the editor is
 * in (the document, or a shadow root). Internal: the ./markdown entry
 * exports the editor, not these.
 */

/** Marks a transaction that sets the text from the `value` prop, so it is not reported back as a change. */
export const fromProps = Annotation.define<boolean>();

/**
 * The change that turns `from` into `to` and keeps what they share at the
 * start and the end, so a cursor there keeps its place, and one past the
 * new end moves back to it.
 */
export function changeTo(from: string, to: string): { from: number; to: number; insert: string } {
    const shortest = Math.min(from.length, to.length);
    let start = 0;
    let end = 0;

    while (start < shortest && from[start] === to[start]) {
        start += 1;
    }

    while (end < shortest - start && from[from.length - 1 - end] === to[to.length - 1 - end]) {
        end += 1;
    }

    return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) };
}

/**
 * Runs a toolbar action on the editor's selection, as one undo step. It
 * does nothing in a read-only editor (CodeMirror's read-only state stops
 * typing, not code), and says so, so a shortcut there is left alone.
 */
export function runAction(view: EditorView, action: MarkdownAction): boolean {
    if (view.state.readOnly) {
        return false;
    }

    view.dispatch(markdownAction(view.state, action));

    return true;
}

/** The markdown's colours, from the theme's code colours: 4.5:1 or more on the page, in light and dark. */
const highlight = HighlightStyle.define([
    { tag: tags.heading, color: 'var(--code-key)', fontWeight: '600' },
    { tag: tags.strong, fontWeight: '700' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: tags.strikethrough, textDecoration: 'line-through' },
    { tag: [tags.link, tags.url], color: 'var(--code-anchor)' },
    { tag: tags.monospace, color: 'var(--code-string)' },
    { tag: tags.quote, color: 'var(--code-comment)' },
    { tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName], color: 'var(--code-boolean)' },
    { tag: [tags.comment, tags.meta], color: 'var(--code-comment)' },
]);

/**
 * The editor's look. The text is the theme's monospace, so spaces and
 * tabs show as they are sent. The frame round the editor draws the border
 * and focus, so CodeMirror's own focus outline is off. The editor grows
 * with its text from --markdown-editor-min-height to
 * --markdown-editor-max-height, then scrolls.
 */
const theme = EditorView.theme({
    '&': {
        color: 'var(--foreground)',
        backgroundColor: 'transparent',
        fontSize: '0.875rem',
        maxHeight: 'var(--markdown-editor-max-height)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
        fontFamily: 'var(--font-mono, ui-monospace, monospace)',
        lineHeight: '1.6',
        overflow: 'auto',
        minHeight: 'var(--markdown-editor-min-height)',
    },
    '.cm-content': { padding: '0.5rem 0', caretColor: 'var(--foreground)' },
    '.cm-line': { padding: '0 0.75rem' },
    '.cm-placeholder': { color: 'var(--muted-foreground)' },
    // A control character or an invisible one (a zero-width space, a bidirectional mark) shows as a dot.
    '.cm-specialChar': { color: 'var(--destructive-foreground)' },
});

/**
 * The extensions every editor has. Lines split on LF alone, so a CR the
 * text holds stays in it, shown as a dot, and the text comes back exactly
 * as it was given and typed: CodeMirror would otherwise read CRLF and CR as
 * line breaks and give them back as LF. The markdown is GitHub's, for its
 * colours only: lang-markdown's `markdown()` would also add a list marker
 * on Enter, turn a pasted address into a link and complete HTML tags, each
 * of which writes what was not typed, and would bring the HTML, CSS and
 * JavaScript parsers with it.
 */
export function baseExtensions(onDocChange: (text: string) => void): Extension[] {
    return [
        EditorState.lineSeparator.of('\n'),
        history(),
        Prec.highest(
            keymap.of([
                { key: 'Mod-b', run: (view) => runAction(view, 'bold') },
                { key: 'Mod-i', run: (view) => runAction(view, 'italic') },
                // A bare line break, from Enter, Shift+Enter and Mod+Enter alike: the default keymap's would copy the
                // line's indent as spaces, and take the spaces after the cursor, or a line of only spaces, away.
                { key: 'Enter', run: insertNewline, shift: insertNewline },
                { key: 'Mod-Enter', run: insertNewline },
            ]),
        ),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        new LanguageSupport(markdownLanguage),
        syntaxHighlighting(highlight),
        highlightSpecialChars(),
        EditorView.lineWrapping,
        theme,
        EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(fromProps))) {
                onDocChange(update.state.doc.toString());
            }
        }),
    ];
}
