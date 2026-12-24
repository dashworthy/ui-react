import { EditorSelection } from '@codemirror/state';
import type { EditorState, Line, SelectionRange, TransactionSpec } from '@codemirror/state';

/*
 * What each button of the markdown editor's toolbar does to the text: each
 * one wraps or prefixes every selected range, and gives the selection back
 * on the same text. Each is a transaction for CodeMirror's state, so it is
 * one undo step. Internal: the ./markdown entry exports the editor, not
 * these.
 */

/** A toolbar action, by name. */
export type MarkdownAction = 'heading' | 'bold' | 'italic' | 'bulletList' | 'numberedList' | 'inlineCode' | 'codeBlock' | 'link' | 'diagram';

/** The mermaid the Diagram button inserts, unless the editor's `newDiagram` label gives its own: a small flowchart to change. */
export const NEW_DIAGRAM = 'flowchart TD\n    A[Start] --> B[Finish]';

/** The placeholder Link writes for the address, selected to type over, unless the editor's `linkAddress` label gives its own. */
export const LINK_ADDRESS = 'url';

/** The words the toolbar's actions write into the text, as the editor's labels give them. */
export type ActionWords = { newDiagram?: string; linkAddress?: string };

/** The block the Diagram button inserts for `source`: a mermaid fence round it. */
const diagramBlock = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``;

/** The mermaid block the Diagram button inserts: a small flowchart to change. */
export const DIAGRAM_BLOCK = diagramBlock(NEW_DIAGRAM);

/** The longest run of `char` in `text`. */
function longestRun(text: string, char: string): number {
    let longest = 0;
    let run = 0;

    for (const at of text) {
        run = at === char ? run + 1 : 0;
        longest = Math.max(longest, run);
    }

    return longest;
}

/**
 * A range with the whitespace at its edges left out, so a word selected
 * with the space after it is wrapped as `**word** ` and not `**word **`,
 * which markdown does not read as bold. A range of whitespace alone is kept.
 */
function trimmed(state: EditorState, range: SelectionRange): { from: number; to: number } {
    const text = state.sliceDoc(range.from, range.to);
    const start = text.length - text.trimStart().length;
    const end = text.trimEnd().length;

    return start >= end ? { from: range.from, to: range.to } : { from: range.from + start, to: range.from + end };
}

/**
 * Wraps each range in `open` and `close`, or takes them off when they are
 * already round it, inside it or outside it. An empty range gets both, with
 * the cursor between them.
 */
function wrap(state: EditorState, open: string, close: string): TransactionSpec {
    return state.changeByRange((range) => {
        const { from, to } = trimmed(state, range);
        const text = state.sliceDoc(from, to);

        if (state.sliceDoc(from - open.length, from) === open && state.sliceDoc(to, to + close.length) === close) {
            return {
                changes: [
                    { from: from - open.length, to: from },
                    { from: to, to: to + close.length },
                ],
                range: EditorSelection.range(from - open.length, to - open.length),
            };
        }

        if (text.length >= open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
            return {
                changes: [
                    { from, to: from + open.length },
                    { from: to - close.length, to },
                ],
                range: EditorSelection.range(from, to - open.length - close.length),
            };
        }

        return {
            changes: [
                { from, insert: open },
                { from: to, insert: close },
            ],
            range: EditorSelection.range(from + open.length, to + open.length),
        };
    });
}

/**
 * Inline code: a fence of one more backtick than the longest run inside,
 * with a space inside it when the code starts or ends with a backtick, so
 * code that holds backticks stays one span.
 */
function inlineCode(state: EditorState): TransactionSpec {
    const ranges = state.selection.ranges.map((range) => trimmed(state, range));
    const plain = ranges.every(({ from, to }) => !state.sliceDoc(from, to).includes('`'));

    if (plain) {
        return wrap(state, '`', '`');
    }

    return state.changeByRange((range) => {
        const { from, to } = trimmed(state, range);
        const text = state.sliceDoc(from, to);
        const fence = '`'.repeat(longestRun(text, '`') + 1);
        const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
        const open = fence + pad;

        return {
            changes: [
                { from, insert: open },
                { from: to, insert: pad + fence },
            ],
            range: EditorSelection.range(from + open.length, to + open.length),
        };
    });
}

/** The lines a range covers. A range that ends at the start of a line leaves that line out. */
function linesOf(state: EditorState, range: SelectionRange): Line[] {
    const first = state.doc.lineAt(range.from);
    let last = state.doc.lineAt(range.to);

    if (!range.empty && range.to === last.from && last.number > first.number) {
        last = state.doc.line(last.number - 1);
    }

    const lines: Line[] = [];

    for (let n = first.number; n <= last.number; n++) {
        lines.push(state.doc.line(n));
    }

    return lines;
}

/** A heading's marker, a bullet's or a number's, after a line's indent. */
const MARKERS = {
    heading: /^(\s*)(#{1,6}[ \t]+)/,
    bulletList: /^(\s*)([-*+][ \t]+)/,
    numberedList: /^(\s*)(\d{1,9}[.)][ \t]+)/,
};

/** Any list marker: a list button takes the other kind's off a line as it puts its own on. */
const ANY_LIST = /^(\s*)([-*+][ \t]+|\d{1,9}[.)][ \t]+)/;

/**
 * Prefixes each line a range covers that holds text (or the cursor's line,
 * when none does) with a heading's `### `, a bullet's `- ` or a number
 * (`1. `, `2. `, …), after its indent. When every such line has that marker
 * already, the button takes it off instead. A list button puts its marker
 * in place of the other list's.
 */
function prefixLines(state: EditorState, kind: keyof typeof MARKERS): TransactionSpec {
    const own = MARKERS[kind];
    const replaced = kind === 'heading' ? MARKERS.heading : ANY_LIST;

    return state.changeByRange((range) => {
        const all = linesOf(state, range);
        const withText = all.filter((line) => line.text.trim() !== '');
        const lines = withText.length > 0 ? withText : all;
        const off = withText.length > 0 && withText.every((line) => own.test(line.text));
        const changes = lines.map((line, n) => {
            const indent = /^\s*/.exec(line.text)![0].length;
            const found = (off ? own : replaced).exec(line.text);
            const from = line.from + indent;
            const to = found ? line.from + found[0].length : from;

            return { from, to, insert: off ? '' : kind === 'heading' ? '### ' : kind === 'bulletList' ? '- ' : `${n + 1}. ` };
        });
        const set = state.changes(changes);
        // An end of the selection in a marker that is replaced goes after the new marker, not before it.
        const place = (pos: number) => set.mapPos(changes.find((change) => pos >= change.from && pos <= change.to)?.to ?? pos, 1);

        return { changes: set, range: EditorSelection.range(place(range.anchor), place(range.head)) };
    });
}

/**
 * Puts each range in a fenced code block, on lines of its own: a fence of
 * three backticks, or one more than the longest run of three or more
 * inside, so code that holds a fence stays one block.
 */
function codeBlock(state: EditorState): TransactionSpec {
    return state.changeByRange((range) => {
        const text = state.sliceDoc(range.from, range.to);
        const runs = longestRun(text, '`');
        const fence = '`'.repeat(runs >= 3 ? runs + 1 : 3);
        const open = (range.from === state.doc.lineAt(range.from).from ? '' : '\n') + fence + '\n';
        // An empty block keeps an empty line between its fences, for the cursor.
        const close = (text.endsWith('\n') ? '' : '\n') + fence + (range.to === state.doc.lineAt(range.to).to ? '' : '\n');

        return {
            changes: [
                { from: range.from, insert: open },
                { from: range.to, insert: close },
            ],
            range: EditorSelection.range(range.from + open.length, range.to + open.length),
        };
    });
}

/**
 * A link: selected text becomes `[text](url)` with `url`, the `address`
 * placeholder, selected, to type over. A selected web address becomes
 * `[](address)`, and no selection `[](url)`, with the cursor in the
 * brackets for its text.
 */
function link(state: EditorState, address: string): TransactionSpec {
    return state.changeByRange((range) => {
        const { from, to } = trimmed(state, range);
        const text = state.sliceDoc(from, to);

        if (text === '' || /^https?:\/\/\S+$/i.test(text)) {
            return {
                changes: [
                    { from, insert: '[](' },
                    { from: to, insert: text === '' ? `${address})` : ')' },
                ],
                range: EditorSelection.cursor(from + 1),
            };
        }

        const url = from + 1 + text.length + 2;

        return {
            changes: [
                { from, insert: '[' },
                { from: to, insert: `](${address})` },
            ],
            range: EditorSelection.range(url, url + address.length),
        };
    });
}

/**
 * The Diagram button: a small mermaid flowchart, `source`, at the cursor
 * (the end of a selection, which it keeps), on lines of its own, with the
 * cursor at the end of its last line of content.
 */
function diagram(state: EditorState, source: string): TransactionSpec {
    const block = diagramBlock(source);

    return state.changeByRange((range) => {
        const at = range.to;
        const line = state.doc.lineAt(at);
        const before = at === line.from ? '' : '\n';
        const insert = before + block + (at === line.to ? '' : '\n');
        const end = at + before.length + block.length - '\n```'.length;

        return { changes: { from: at, insert }, range: EditorSelection.cursor(end) };
    });
}

/** The transaction that runs `action` on every selected range of `state`, writing `words` where the action writes words. */
export function markdownAction(state: EditorState, action: MarkdownAction, words: ActionWords = {}): TransactionSpec {
    const { newDiagram = NEW_DIAGRAM, linkAddress = LINK_ADDRESS } = words;

    const spec = (() => {
        switch (action) {
            case 'bold':
                return wrap(state, '**', '**');
            case 'italic':
                return wrap(state, '_', '_');
            case 'inlineCode':
                return inlineCode(state);
            case 'heading':
            case 'bulletList':
            case 'numberedList':
                return prefixLines(state, action);
            case 'codeBlock':
                return codeBlock(state);
            case 'link':
                return link(state, linkAddress);
            case 'diagram':
                return diagram(state, newDiagram);
        }
    })();

    return { ...spec, scrollIntoView: true, userEvent: 'input.format' };
}
