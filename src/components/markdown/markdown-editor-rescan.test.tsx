import { act, render, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { describe, expect, it, vi } from 'vitest';

import { MarkdownEditor } from './markdown-editor';

/*
 | How much of a line an edit reads again. The editor asks the shared rule,
 | isHiddenAt, whether each joiner or selector it reads is drawn as a dot, so
 | the calls count the joiners and selectors it reads.
 */
const calls = vi.hoisted(() => ({ isHiddenAt: 0 }));

vi.mock('../../lib/hidden-characters', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/hidden-characters')>();

    return {
        ...actual,
        isHiddenAt: (...args: Parameters<typeof actual.isHiddenAt>) => {
            calls.isHiddenAt += 1;

            return actual.isHiddenAt(...args);
        },
    };
});

describe('MarkdownEditor and an edit in a long line of joiners', () => {
    it('reads again only the word round the edit, not each joiner on the line', () => {
        // 2,000 words, each with a joiner inside Latin, on one line of 8,000 characters.
        render(<MarkdownEditor aria-label="Instructions" defaultValue={'a\u200Db '.repeat(2_000)} />);

        const view = EditorView.findFromDOM(screen.getByRole('textbox', { name: 'Instructions' }))!;
        const dots = () => document.querySelectorAll('.cm-specialChar').length;

        expect(view.visibleRanges).toEqual([{ from: 0, to: 8_000 }]);
        expect(dots()).toBe(2_000);

        calls.isHiddenAt = 0;
        act(() => view.dispatch({ changes: { from: 4_000, insert: 'x' } }));

        expect(calls.isHiddenAt).toBeLessThan(5);
        expect(dots()).toBe(2_000);
    });
});
