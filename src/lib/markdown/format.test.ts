import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';

import { DIAGRAM_BLOCK, markdownAction } from './format';
import type { MarkdownAction } from './format';

/*
 * Each case is written as text with its selection marked: «…» a selected
 * range, | a cursor. Several marks are several ranges.
 */
function stateOf(marked: string): EditorState {
    const ranges = [];
    let doc = '';
    let start = -1;

    for (const char of marked) {
        if (char === '|') {
            ranges.push(EditorSelection.cursor(doc.length));
        } else if (char === '«') {
            start = doc.length;
        } else if (char === '»') {
            ranges.push(EditorSelection.range(start, doc.length));
        } else {
            doc += char;
        }
    }

    return EditorState.create({ doc, selection: EditorSelection.create(ranges), extensions: [EditorState.allowMultipleSelections.of(true)] });
}

function marked(state: EditorState): string {
    let text = state.doc.toString();

    for (const range of [...state.selection.ranges].reverse()) {
        text = range.empty
            ? `${text.slice(0, range.from)}|${text.slice(range.from)}`
            : `${text.slice(0, range.from)}«${text.slice(range.from, range.to)}»${text.slice(range.to)}`;
    }

    return text;
}

const run = (text: string, action: MarkdownAction) => {
    const state = stateOf(text);

    return marked(state.update(markdownAction(state, action)).state);
};

describe('the toolbar actions', () => {
    it.each<[MarkdownAction, string, string]>([
        ['bold', 'make «this» bold', 'make **«this»** bold'],
        ['bold', 'empty |here', 'empty **|**here'],
        ['bold', 'make **«this»** plain', 'make «this» plain'],
        ['bold', 'make «**this**» plain', 'make «this» plain'],
        ['bold', 'a «word »and', 'a **«word»** and'],
        ['italic', 'make «this» lean', 'make _«this»_ lean'],
        ['italic', 'make _«this»_ upright', 'make «this» upright'],
        ['inlineCode', 'run «npm test» now', 'run `«npm test»` now'],
        ['inlineCode', 'a «`tick`» inside', 'a `` «`tick`» `` inside'],
        ['inlineCode', 'run `«npm test»` now', 'run «npm test» now'],
    ])('%s wraps or unwraps the selection: %s', (action, before, after) => {
        expect(run(before, action)).toBe(after);
    });

    it('wraps each of several selections', () => {
        expect(run('«one» and «two»', 'bold')).toBe('**«one»** and **«two»**');
    });

    it.each<[MarkdownAction, string, string]>([
        ['heading', 'Intro|', '### Intro|'],
        ['heading', '### Intro|', 'Intro|'],
        ['heading', '# Intro|', 'Intro|'],
        ['bulletList', '«one\ntwo»', '- «one\n- two»'],
        ['bulletList', '«- one\n- two»', '«one\ntwo»'],
        ['bulletList', '«one\n\ntwo»', '- «one\n\n- two»'],
        ['bulletList', '  |nested', '  - |nested'],
        ['bulletList', '«1. one\n2. two»', '- «one\n- two»'],
        ['numberedList', '«one\ntwo\nthree»', '1. «one\n2. two\n3. three»'],
        ['numberedList', '«1. one\n2. two»', '«one\ntwo»'],
        ['numberedList', '«- one\n* two»', '1. «one\n2. two»'],
        ['numberedList', '|', '1. |'],
        ['bulletList', '«one\n»two', '- «one\n»two'],
    ])('%s prefixes each line of the selection, or takes the prefix off: %j', (action, before, after) => {
        expect(run(before, action)).toBe(after);
    });

    it.each([
        ['|', '```\n|\n```'],
        ['«const a = 1;»', '```\n«const a = 1;»\n```'],
        ['see «x» here', 'see \n```\n«x»\n```\n here'],
        ['«a\nb\n»after', '```\n«a\nb\n»```\nafter'],
        ['«one ``` two»', '```\n«one ``` two»\n```'.replace(/^```|```$/g, '````')],
    ])('puts the selection in a fenced code block on lines of its own: %j', (before, after) => {
        expect(run(before, 'codeBlock')).toBe(after);
    });

    it.each([
        ['see «the docs» now', 'see [the docs](«url») now'],
        ['see «https://example.com/a» now', 'see [|](https://example.com/a) now'],
        ['see | now', 'see [|](url) now'],
    ])('makes a link of the selection: %j', (before, after) => {
        expect(run(before, 'link')).toBe(after);
    });

    it('inserts a mermaid flowchart at the cursor, on lines of its own, and keeps the text', () => {
        expect(DIAGRAM_BLOCK.startsWith('```mermaid\nflowchart ')).toBe(true);

        const block = DIAGRAM_BLOCK.replace(/\n```$/, '|\n```');

        expect(run('|', 'diagram')).toBe(block);
        expect(run('before |after', 'diagram')).toBe(`before \n${block}\nafter`);
        expect(run('keep «this»', 'diagram')).toBe(`keep this\n${block}`);
    });

    it('inserts the mermaid it is given in place of its own, as the editor’s newDiagram label words it', () => {
        const state = stateOf('before |after');
        const after = marked(state.update(markdownAction(state, 'diagram', { newDiagram: 'flowchart LR\n    A[Début] --> B[Fin]' })).state);

        expect(after).toBe('before \n```mermaid\nflowchart LR\n    A[Début] --> B[Fin]|\n```\nafter');
        expect(DIAGRAM_BLOCK).toBe('```mermaid\nflowchart TD\n    A[Start] --> B[Finish]\n```');
    });

    it('writes the placeholder it is given for a link’s address, as the editor’s linkAddress label words it', () => {
        const linked = (text: string) => {
            const state = stateOf(text);

            return marked(state.update(markdownAction(state, 'link', { linkAddress: 'adresse' })).state);
        };

        expect(linked('voir «ceci» ici')).toBe('voir [ceci](«adresse») ici');
        expect(linked('voir | ici')).toBe('voir [|](adresse) ici');
        expect(linked('voir «https://example.com/a» ici')).toBe('voir [|](https://example.com/a) ici');
    });

    it('is one transaction, marked as formatting, that scrolls to the selection', () => {
        const state = stateOf('«x»');
        const spec = markdownAction(state, 'bold');

        expect(spec).toMatchObject({ scrollIntoView: true, userEvent: 'input.format' });
    });
});
