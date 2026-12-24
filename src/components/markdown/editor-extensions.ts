import { defaultKeymap, history, historyKeymap, insertNewline } from '@codemirror/commands';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, LanguageSupport, syntaxHighlighting } from '@codemirror/language';
import { Annotation, EditorState, Prec } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, highlightSpecialChars, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';

import { markdownAction } from '../../lib/markdown/format';
import type { ActionWords, MarkdownAction } from '../../lib/markdown/format';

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
export function runAction(view: EditorView, action: MarkdownAction, words?: ActionWords): boolean {
    if (view.state.readOnly) {
        return false;
    }

    view.dispatch(markdownAction(view.state, action, words));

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

/** CodeMirror's names for the characters it draws as a dot, as its own title gives them; it gives any other as its code in hex. */
const CHARACTER_NAMES: Partial<Record<number, string>> = {
    0: 'null',
    7: 'bell',
    8: 'backspace',
    10: 'newline',
    11: 'vertical tab',
    13: 'carriage return',
    27: 'escape',
    0x200b: 'zero width space',
    0x200c: 'zero width non-joiner',
    0x200d: 'zero width joiner',
    0x200e: 'left-to-right mark',
    0x200f: 'right-to-left mark',
    0x2028: 'line separator',
    0x202d: 'left-to-right override',
    0x202e: 'right-to-left override',
    0x2066: 'left-to-right isolate',
    0x2067: 'right-to-left isolate',
    0x2069: 'pop directional isolate',
    0x2029: 'paragraph separator',
    0xfeff: 'zero width no-break space',
    0xfffc: 'object replacement',
};

/** The English for a character drawn as a dot, as CodeMirror's own title words it: "Control character carriage return". */
export function specialCharacterWords(code: number): string {
    return `Control character ${CHARACTER_NAMES[code] ?? `0x${code.toString(16)}`}`;
}

/** The class of a character drawn as a dot, and its code, so the editor can name it again when its words change. */
export const SPECIAL_CHARACTER = 'cm-specialChar';

/**
 * Draws each control or invisible character as CodeMirror does, as a dot or
 * a control picture, with `describe(code)` as its title and its name for a
 * screen reader.
 */
function specialCharacters(describe: (code: number) => string): Extension {
    return highlightSpecialChars({
        render: (code, _description, placeholder) => {
            const dot = document.createElement('span');
            const words = describe(code);

            dot.textContent = placeholder;
            dot.title = words;
            dot.setAttribute('aria-label', words);
            dot.className = SPECIAL_CHARACTER;
            dot.dataset.code = String(code);

            return dot;
        },
    });
}

/**
 * The extensions every editor has. Lines split on LF alone, so a CR the
 * text holds stays in it, shown as a dot, and the text comes back exactly
 * as it was given and typed: CodeMirror would otherwise read CRLF and CR as
 * line breaks and give them back as LF. The markdown is GitHub's, for its
 * colours only: lang-markdown's `markdown()` would also add a list marker
 * on Enter, turn a pasted address into a link and complete HTML tags, each
 * of which writes what was not typed, and would bring the HTML, CSS and
 * JavaScript parsers with it. `describe` names a character drawn as a dot.
 */
export function baseExtensions(onDocChange: (text: string) => void, describe: (code: number) => string): Extension[] {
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
        specialCharacters(describe),
        EditorView.lineWrapping,
        theme,
        EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(fromProps))) {
                onDocChange(update.state.doc.toString());
            }
        }),
    ];
}
