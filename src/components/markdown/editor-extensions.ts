import { defaultKeymap, history, historyKeymap, insertNewline } from '@codemirror/commands';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, LanguageSupport, syntaxHighlighting } from '@codemirror/language';
import { Annotation, EditorState, Prec } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { Decoration, EditorView, highlightSpecialChars, keymap, MatchDecorator, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { tags } from '@lezer/highlight';

import { characterTitle } from '../../lib/code/hidden-markers';
import { HIDDEN_CHARACTER, isHiddenAt } from '../../lib/hidden-characters';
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

const isHighSurrogate = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/**
 * The change that turns `from` into `to` and keeps what they share at the
 * start and the end, so a cursor there keeps its place, and one past the
 * new end moves back to it. It replaces whole characters, never half of a
 * surrogate pair: two characters past U+FFFF can share their first half,
 * and CodeMirror's special-character drawing reads again from where a
 * change starts, so a change from the second half would leave the old
 * character's dot in place.
 */
export function changeTo(from: string, to: string): { from: number; to: number; insert: string } {
    const shortest = Math.min(from.length, to.length);
    let start = 0;
    let end = 0;

    while (start < shortest && from[start] === to[start]) {
        start += 1;
    }

    if (start > 0 && isHighSurrogate(from.charCodeAt(start - 1))) {
        start -= 1;
    }

    while (end < shortest - start && from[from.length - 1 - end] === to[to.length - 1 - end]) {
        end += 1;
    }

    if (end > 0 && isLowSurrogate(from.charCodeAt(from.length - end))) {
        end -= 1;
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

/**
 * The English for a character drawn as a dot: its code point, and its name where it has one, as the
 * code and diff views title their markers: "U+000D carriage return", "U+202E right-to-left override".
 */
export function specialCharacterWords(code: number): string {
    return characterTitle(code);
}

/** The class of a character drawn as a dot, and its code, so the editor can name it again when its words change. */
export const SPECIAL_CHARACTER = 'cm-specialChar';

/** CodeMirror's placeholder: a control picture for a C0 control, a dot for any other character. */
const placeholderOf = (code: number) => (code < 0x20 ? String.fromCharCode(0x2400 + code) : '\u2022');

/** A character drawn as a dot, with `describe(code)` as its title and its name for a screen reader. */
function dotFor(code: number, placeholder: string, describe: (code: number) => string): HTMLElement {
    const dot = document.createElement('span');
    const words = describe(code);

    dot.textContent = placeholder;
    dot.title = words;
    dot.setAttribute('aria-label', words);
    dot.className = SPECIAL_CHARACTER;
    dot.dataset.code = String(code);

    return dot;
}

/*
 * What the editor draws as a dot is what the shared rule marks (src/lib/hidden-characters.ts):
 * every default-ignorable code point (zero-width characters, the word joiner and invisible operators,
 * tag characters, variation selectors), every bidirectional control (the embeddings, overrides and
 * isolates, U+202A to U+202E and U+2066 to U+2069, which can hide text or show it in another
 * order), and every C0 and C1 control but tab and line feed. The code and diff views mark these
 * too, and add more for code: the spaces other than U+0020 (such as U+00A0, U+202F and U+3000) and
 * the Braille pattern blank, U+2800, which YAML and a shell do not read as a space. The editor
 * leaves those alone, as the shared rule does, since prose uses them. CodeMirror's own set lacks
 * some of the shared rule's characters, such as U+202A to U+202C, U+2068 and the tag characters,
 * which are past U+FFFF. It also draws a few the shared rule leaves alone, such as a CR and the
 * line and paragraph separators, which the editor keeps.
 *
 * The zero-width joiner and non-joiner and the emoji variation selectors (U+FE0E and U+FE0F) shape
 * a word in some scripts, or an emoji, and draw as nothing anywhere else: the shared rule says
 * where each one is drawn, from the characters round it. A regular expression cannot say that, so
 * they are drawn by a decorator of their own; every other character is added to CodeMirror's set.
 */
const SHAPING = '[\\u200C\\u200D\\uFE0E\\uFE0F]';
const ADDED = new RegExp(`(?!${SHAPING})${HIDDEN_CHARACTER.source}`, 'u');

/**
 * Draws each control or invisible character as CodeMirror does, as a dot or a control picture,
 * with `describe(code)` as its title and its name for a screen reader.
 */
function specialCharacters(describe: (code: number) => string): Extension {
    return highlightSpecialChars({
        addSpecialChars: ADDED,
        render: (code, _description, placeholder) => dotFor(code, placeholder, describe),
    });
}

/** A joiner or a selector drawn as a dot. */
class ShapingDot extends WidgetType {
    constructor(
        readonly code: number,
        readonly describe: (code: number) => string,
    ) {
        super();
    }

    eq(other: ShapingDot): boolean {
        return other.code === this.code;
    }

    toDOM(): HTMLElement {
        return dotFor(this.code, placeholderOf(this.code), this.describe);
    }

    ignoreEvent(): boolean {
        return false;
    }
}

/**
 * Draws a joiner or a selector as a dot where the shared rule marks it, as the code and diff views
 * do: anywhere but in an emoji, or between two letters of a script that joins or forms conjuncts
 * with it. It reads the characters round it on its line, and reads them again as they change.
 *
 * An edit reads again only from the space before it to the space after it, not the whole line. The
 * rule reads one character after a joiner or selector, and back over the marks, skin tones and
 * selectors before it, which a space ends: a space is none of those, and the rule gives the same
 * answer whatever comes before one. So no answer past a space can change.
 */
function shapingCharacters(describe: (code: number) => string): Extension {
    const decorator = new MatchDecorator({
        regexp: new RegExp(SHAPING, 'gu'),
        boundary: /\s/,
        decoration: (match, view, pos) => {
            const line = view.state.doc.lineAt(pos);

            return isHiddenAt(line.text, pos - line.from) ? Decoration.replace({ widget: new ShapingDot(match[0].codePointAt(0)!, describe) }) : null;
        },
    });

    return ViewPlugin.define(
        (view) => ({
            decorations: decorator.createDeco(view),
            update(update: ViewUpdate) {
                this.decorations = decorator.updateDeco(update, this.decorations);
            },
        }),
        { decorations: (plugin: { decorations: DecorationSet }) => plugin.decorations },
    );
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
        shapingCharacters(describe),
        EditorView.lineWrapping,
        theme,
        EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(fromProps))) {
                onDocChange(update.state.doc.toString());
            }
        }),
    ];
}
