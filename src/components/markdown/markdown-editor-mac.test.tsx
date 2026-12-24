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

    it('tells the shortcut label it is on a Mac, so a title in another language can say ⌘', () => {
        const shortcut = vi.fn((label: string, key: string, mac: boolean) => `${label} — ${mac ? '⌘' : 'Ctrl+'}${key}`);

        render(<MarkdownEditor aria-label="Instructions" labels={{ bold: 'Gras', italic: 'Italique', shortcut }} />);

        expect(screen.getByRole('button', { name: 'Gras' })).toHaveAttribute('title', 'Gras — ⌘B');
        expect(screen.getByRole('button', { name: 'Italique' })).toHaveAttribute('title', 'Italique — ⌘I');
        expect(shortcut).toHaveBeenCalledWith('Gras', 'B', true);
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
