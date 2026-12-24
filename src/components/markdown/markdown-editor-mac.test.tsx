import { EditorSelection } from '@codemirror/state';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

/*
 * On a Mac, CodeMirror reads Mod as ⌘, from navigator.platform when it loads,
 * so this file sets the platform before anything imports it.
 */
vi.hoisted(() => {
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
});

const { EditorView } = await import('@codemirror/view');
const { MarkdownEditor } = await import('./markdown-editor');

describe('MarkdownEditor on a Mac', () => {
    it.each([
        ['b', 'make **this** bold'],
        ['i', 'make _this_ bold'],
    ])('⌘%s wraps the selection, and the button says ⌘', (key, expected) => {
        const onChange = vi.fn();

        render(<MarkdownEditor aria-label="Instructions" defaultValue="make this bold" onChange={onChange} />);

        const box = screen.getByRole('textbox', { name: 'Instructions' });
        const view = EditorView.findFromDOM(box)!;

        act(() => view.dispatch({ selection: EditorSelection.range(5, 9) }));
        act(() => {
            fireEvent.keyDown(box, { key, metaKey: true });
        });

        expect(onChange).toHaveBeenLastCalledWith(expected);
        expect(screen.getByRole('button', { name: key === 'b' ? 'Bold' : 'Italic' })).toHaveAttribute('aria-keyshortcuts', `Meta+${key.toUpperCase()}`);
        expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('title', 'Bold (⌘B)');
    });

    it('writes only a line break on ⌘Enter, keeping a tab indent as it is', () => {
        const onChange = vi.fn();

        render(<MarkdownEditor aria-label="Instructions" defaultValue={'\t- a tab-indented item'} onChange={onChange} />);

        const box = screen.getByRole('textbox', { name: 'Instructions' });
        const view = EditorView.findFromDOM(box)!;

        act(() => view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) }));
        act(() => {
            fireEvent.keyDown(box, { key: 'Enter', metaKey: true });
        });

        expect(onChange).toHaveBeenLastCalledWith('\t- a tab-indented item\n');
    });
});
