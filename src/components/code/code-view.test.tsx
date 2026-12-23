import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodeView } from './code-view';

const FLOW = ['name: review # the flow', 'version: 7', 'stages:', '  - name: plan', ''].join('\n');

/** The rows of the code table, as `number|code`, markers as `marker|text`. */
function rows(): string[] {
    const table = screen.getByRole('table');

    return within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => {
            const cells = within(row).getAllByRole('cell');

            return row.hasAttribute('data-marker') ? `marker|${cells.at(-1)!.textContent}` : `${cells[0].textContent}|${cells[1].textContent}`;
        });
}

/** Puts a stand-in clipboard on navigator for one test. */
function stubClipboard(writeText: (text: string) => Promise<void>) {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(writeText) }, configurable: true });

    return navigator.clipboard.writeText as ReturnType<typeof vi.fn>;
}

afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

describe('CodeView', () => {
    it('shows each line with its number, in a table named by its label, and no empty line after a final newline', () => {
        render(<CodeView code={FLOW} label="flow.yaml, v7" />);

        expect(screen.getByRole('table', { name: 'flow.yaml, v7' })).toBeInTheDocument();
        expect(rows()).toEqual(['1|name: review # the flow', '2|version: 7', '3|stages:', '4|  - name: plan']);
    });

    it('shows text plain when no language is given, and coloured as YAML when it is', () => {
        const { container, rerender } = render(<CodeView code={FLOW} label="flow" />);

        expect(container.querySelector('.text-code-key')).toBeNull();

        rerender(<CodeView code={FLOW} label="flow" language="yaml" />);

        expect([...container.querySelectorAll('.text-code-key')].map((node) => node.textContent)).toEqual(['name', 'version', 'stages', 'name']);
        expect(container.querySelector('.text-code-comment')?.textContent).toBe('# the flow');
        expect(container.querySelector('.text-code-number')?.textContent).toBe('7');
    });

    it('says so when there is no code', () => {
        render(<CodeView code="" label="empty.yaml" />);

        expect(screen.getByText('No lines.')).toBeInTheDocument();
        expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });

    it('still shows markers when there is no code', () => {
        render(<CodeView code="" label="empty.yaml" markers={[{ line: 1, severity: 'error', message: 'A flow needs a stage' }]} />);

        expect(screen.getByText('A flow needs a stage')).toBeInTheDocument();
    });

    it('lets keyboard users scroll the code', () => {
        render(<CodeView code={FLOW} label="flow" />);

        expect(screen.getByRole('region', { name: 'flow' })).toHaveAttribute('tabindex', '0');
    });

    it('copies the code and says so politely', async () => {
        const writeText = stubClipboard(() => Promise.resolve());
        render(<CodeView code={FLOW} label="flow" />);

        await userEvent.click(screen.getByRole('button', { name: 'Copy' }));

        expect(writeText).toHaveBeenCalledWith(FLOW);
        expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('Copied to the clipboard.');
    });

    it('says when the code could not be copied', async () => {
        stubClipboard(() => Promise.reject(new Error('denied')));
        render(<CodeView code={FLOW} label="flow" />);

        await userEvent.click(screen.getByRole('button', { name: 'Copy' }));

        expect(screen.getByRole('status')).toHaveTextContent("Couldn't copy. Select the code and copy it instead.");
        expect(screen.getByRole('button', { name: "Couldn't copy" })).toBeVisible();
    });

    it('says the code could not be copied where the browser has no clipboard', async () => {
        render(<CodeView code={FLOW} label="flow" />);

        await userEvent.click(screen.getByRole('button', { name: 'Copy' }));

        expect(screen.getByRole('status')).toHaveTextContent("Couldn't copy.");
    });

    it('goes back to Copy a moment after copying', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });

        try {
            stubClipboard(() => Promise.resolve());
            render(<CodeView code={FLOW} label="flow" />);

            await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
            expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

            await act(() => vi.advanceTimersByTimeAsync(2000));

            expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
            expect(screen.getByRole('status').textContent).toBe('');
        } finally {
            vi.useRealTimers();
        }
    });

    it('hides the copy button when asked', () => {
        render(<CodeView code={FLOW} label="flow" copyable={false} />);

        expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();
    });

    it('offers a wrap toggle only when asked, starting from defaultWrap', async () => {
        const { rerender } = render(<CodeView code={FLOW} label="flow" />);

        expect(screen.queryByRole('button', { name: 'Wrap lines' })).not.toBeInTheDocument();
        expect(screen.getByRole('table')).toHaveAttribute('data-wrap', 'false');

        rerender(<CodeView code={FLOW} label="flow" wrapToggle />);
        const toggle = screen.getByRole('button', { name: 'Wrap lines' });
        expect(toggle).toHaveAttribute('aria-pressed', 'false');

        await userEvent.click(toggle);

        expect(toggle).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('table')).toHaveAttribute('data-wrap', 'true');
    });

    it('starts wrapped with defaultWrap', () => {
        render(<CodeView code={FLOW} label="flow" defaultWrap />);

        expect(screen.getByRole('table')).toHaveAttribute('data-wrap', 'true');
    });

    it('highlights lines, saying so to a screen reader', () => {
        render(<CodeView code={FLOW} label="flow" highlightLines={[2, 4]} />);

        const highlighted = screen.getAllByRole('row').filter((row) => row.hasAttribute('data-highlighted'));

        expect(highlighted.map((row) => within(row).getAllByRole('cell')[0].textContent)).toEqual(['2', '4']);
        expect(within(highlighted[0]).getByText('(highlighted)')).toHaveClass('sr-only');
    });

    it('scrolls its own region to a line, not the page, marks it as the current one, and scrolls again when the line changes', () => {
        const page = vi.spyOn(Element.prototype, 'scrollIntoView');
        const scrollTop = vi.spyOn(Element.prototype, 'scrollTop', 'set');
        const { rerender } = render(<CodeView code={FLOW} label="flow" scrollToLine={3} />);
        const region = screen.getByRole('region', { name: 'flow' });
        const current = () => screen.getAllByRole('row').find((row) => row.getAttribute('aria-current') === 'location');

        expect(current()).toHaveAttribute('data-line', '3');
        expect(scrollTop).toHaveBeenCalledTimes(1);
        expect(scrollTop.mock.contexts[0]).toBe(region);

        rerender(<CodeView code={FLOW} label="flow" scrollToLine={1} />);

        expect(current()).toHaveAttribute('data-line', '1');
        expect(scrollTop).toHaveBeenCalledTimes(2);
        expect(page).not.toHaveBeenCalled();
        page.mockRestore();
        scrollTop.mockRestore();
    });

    it('does not scroll again when only the code changes, but scrolls once the line it was given appears', () => {
        const scrollTop = vi.spyOn(Element.prototype, 'scrollTop', 'set');
        const { rerender } = render(<CodeView code="" label="flow" scrollToLine={3} />);

        expect(scrollTop).not.toHaveBeenCalled();

        rerender(<CodeView code={FLOW} label="flow" scrollToLine={3} />);
        expect(scrollTop).toHaveBeenCalledTimes(1);

        rerender(<CodeView code={`${FLOW}extra: 1\n`} label="flow" scrollToLine={3} />);
        expect(scrollTop).toHaveBeenCalledTimes(1);
        scrollTop.mockRestore();
    });

    it('ignores a line to scroll to that is not in the code', () => {
        const scrollTop = vi.spyOn(Element.prototype, 'scrollTop', 'set');
        render(<CodeView code={FLOW} label="flow" scrollToLine={40} />);

        expect(scrollTop).not.toHaveBeenCalled();
        scrollTop.mockRestore();
    });

    it('shows each marker under its line with its severity in words, and one past the end after the last line', () => {
        render(
            <CodeView
                code={FLOW}
                label="flow"
                markers={[
                    { line: 2, severity: 'error', message: 'version must be a string' },
                    { line: 2, severity: 'info', message: 'Mill sets this on save' },
                    { line: 3, severity: 'warning', message: 'No stage reaches end' },
                    { line: 9, severity: 'error', message: 'The flow ends too soon' },
                ]}
            />,
        );

        expect(rows()).toEqual([
            '1|name: review # the flow',
            '2|version: 7',
            'marker|Error: version must be a string',
            'marker|Note: Mill sets this on save',
            '3|stages:',
            'marker|Warning: No stage reaches end',
            '4|  - name: plan',
            'marker|Error: The flow ends too soon',
        ]);
        expect(screen.getAllByText('Error:')[0]).toHaveClass('sr-only');
    });

    it('shows a marker outside the code after the last line, without marking the last line, and reads a fractional line as the one below it', () => {
        render(
            <CodeView
                code={FLOW}
                label="flow"
                markers={[
                    { line: 2.7, severity: 'warning', message: 'Pin the version' },
                    { line: 9, severity: 'error', message: 'The flow ends too soon' },
                    { line: 0, severity: 'info', message: 'Before the first line' },
                ]}
            />,
        );

        expect(rows()).toEqual([
            '1|name: review # the flow',
            '2|version: 7',
            'marker|Warning: Pin the version',
            '3|stages:',
            '4|  - name: plan',
            'marker|Error: The flow ends too soon',
            'marker|Note: Before the first line',
        ]);
        expect(screen.getAllByRole('row').filter((row) => row.hasAttribute('data-severity')).map((row) => row.getAttribute('data-line'))).toEqual(['2']);
    });

    it('draws the focus ring of the scroll region inside it, where the rounded frame cannot clip it', () => {
        render(<CodeView code={FLOW} label="flow" />);

        expect(screen.getByRole('region', { name: 'flow' }).className).toContain('focus-visible:ring-inset');
    });

    it('shows hidden and bidirectional characters as labelled markers, warns about them, and still copies the real text', async () => {
        const code = 'run: npm test\u202e # tset mpn\nname: a\u200bb\n';
        const writeText = stubClipboard(() => Promise.resolve());
        const { container } = render(<CodeView code={code} label="flow" />);
        const shown = [...container.querySelectorAll('[data-hidden-character]')];

        expect(screen.getByText(/hidden or bidirectional Unicode characters/)).toBeVisible();
        expect(shown.map((node) => node.getAttribute('data-hidden-character'))).toEqual(['U+202E', 'U+200B']);
        expect(shown[0]).toHaveAttribute('title', 'U+202E right-to-left override');
        expect(shown[0]).toHaveTextContent('⟨U+202E⟩');
        expect(screen.getByRole('table').textContent).not.toMatch(/[\u202e\u200b]/);

        await userEvent.click(screen.getByRole('button', { name: 'Copy' }));

        expect(writeText).toHaveBeenCalledWith(code);
    });

    it('shows no warning when the code has no hidden characters', () => {
        render(<CodeView code={FLOW} label="flow" />);

        expect(screen.queryByText(/hidden or bidirectional Unicode characters/)).not.toBeInTheDocument();
    });

    it('marks a line that has a marker', () => {
        render(<CodeView code={FLOW} label="flow" markers={[{ line: 1, severity: 'warning', message: 'Rename it' }]} />);

        const first = screen.getAllByRole('row')[1];

        expect(first).toHaveAttribute('data-severity', 'warning');
    });
});
