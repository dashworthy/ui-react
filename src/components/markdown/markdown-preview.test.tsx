import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { highlight } from '../../lib/docs/highlight';
import { inShadow } from '../../test-shadow';
import { MarkdownPreview } from './markdown-preview';

// The docs' Shiki setup, which colours the preview's code blocks, answers at once here; its own colouring is tested in lib/docs/highlight.test.ts.
vi.mock('../../lib/docs/highlight', () => ({
    highlight: vi.fn(async (code: string, lang: string) =>
        lang === 'ts'
            ? [
                  code.split(/(?=[ :=;])/).map((content, n) => ({ content, color: n % 2 ? '#e2e8f0' : '#c084fc', offset: 0 })),
              ]
            : null,
    ),
}));

afterEach(() => {
    document.body.replaceChildren();
    delete (window as { ran?: boolean }).ran;
});

describe('MarkdownPreview', () => {
    it('draws GitHub-flavoured markdown: headings, lists, tables, task lists, strikethrough and links', () => {
        render(
            <MarkdownPreview
                markdown={[
                    '# Release checks',
                    '',
                    'Run *every* step, ~~skip none~~.',
                    '',
                    '1. build',
                    '2. test',
                    '',
                    '- [x] lint',
                    '- [ ] deploy',
                    '',
                    '| Step | Time |',
                    '| --- | ---: |',
                    '| build | 2m |',
                    '',
                    '> a quote',
                    '',
                    'See https://example.com/runs.',
                ].join('\n')}
            />,
        );

        expect(screen.getByRole('heading', { level: 1, name: 'Release checks' })).toBeInTheDocument();
        expect(screen.getByText('every').tagName).toBe('EM');
        expect(screen.getByText('skip none').tagName).toBe('DEL');
        expect(screen.getAllByRole('list')).toHaveLength(2);
        expect(screen.getAllByRole('checkbox').map((box) => [(box as HTMLInputElement).checked, (box as HTMLInputElement).disabled])).toEqual([
            [true, true],
            [false, true],
        ]);

        const table = screen.getByRole('table');

        expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Step', 'Time']);
        expect(within(table).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['build', '2m']);
        expect(screen.getByText('a quote').closest('blockquote')).not.toBeNull();
        expect(screen.getByRole('link', { name: 'https://example.com/runs' })).toHaveAttribute('href', 'https://example.com/runs');
    });

    it('draws every heading level, a rule, and an image that loads lazily and sends no referrer', () => {
        const { container } = render(
            <MarkdownPreview markdown={'# one\n## two\n### three\n#### four\n##### five\n###### six\n\n---\n\n![a diagram of the flow](/flow.png)'} />,
        );

        expect(screen.getAllByRole('heading').map((heading) => [heading.tagName, heading.textContent])).toEqual([
            ['H1', 'one'],
            ['H2', 'two'],
            ['H3', 'three'],
            ['H4', 'four'],
            ['H5', 'five'],
            ['H6', 'six'],
        ]);
        expect(container.querySelector('hr')).not.toBeNull();
        expect(screen.getByRole('img', { name: 'a diagram of the flow' })).toHaveAttribute('loading', 'lazy');
        expect(screen.getByRole('img', { name: 'a diagram of the flow' })).toHaveAttribute('referrerpolicy', 'no-referrer');
    });

    it('draws a task item with its box in place of the bullet, and the list’s other items with theirs', () => {
        render(<MarkdownPreview markdown={'- plain item\n- [ ] task item'} />);

        const [plain, task] = screen.getAllByRole('listitem');

        expect(plain.closest('ul')).toHaveClass('list-disc');
        expect(plain).not.toHaveClass('list-none');
        expect(task).toHaveClass('list-none');
        expect(within(task).getByRole('checkbox')).toHaveClass('-ml-5');
    });

    it('opens links in a new tab with rel="noopener noreferrer"', () => {
        render(<MarkdownPreview markdown="[the runbook](https://example.com/runbook) and <https://example.org>" />);

        for (const link of screen.getAllByRole('link')) {
            expect(link).toHaveAttribute('rel', 'noopener noreferrer');
            expect(link).toHaveAttribute('target', '_blank');
        }
    });

    it('never runs HTML in the markdown: it shows it as text', async () => {
        const { container } = render(
            <MarkdownPreview
                markdown={[
                    '<script>window.ran = true</script>',
                    '',
                    '<img src="x" onerror="window.ran = true">',
                    '',
                    '<a href="https://example.com" onclick="window.ran = true">raw link</a>',
                    '',
                    '<iframe src="/embedded"></iframe>',
                    '',
                    'Inline <b onmouseover="window.ran = true">bold</b> text.',
                ].join('\n')}
            />,
        );

        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(container.querySelectorAll('script, img, iframe, b, [onerror], [onclick], [onmouseover]')).toHaveLength(0);
        expect(screen.queryByRole('link')).toBeNull();
        expect(container).toHaveTextContent('<script>window.ran = true</script>');
        expect(container).toHaveTextContent('<img src="x" onerror="window.ran = true">');
        expect((window as { ran?: boolean }).ran).toBeUndefined();
    });

    it('drops a link address that would run script or load data', () => {
        render(<MarkdownPreview markdown={'[one](javascript:window.ran=true) [two](data:text/html,hi) [three](vbscript:x) [four](mailto:a@example.com)'} />);

        expect(screen.getByText('one').closest('a')).toHaveAttribute('href', '');
        expect(screen.getByText('two').closest('a')).toHaveAttribute('href', '');
        expect(screen.getByText('three').closest('a')).toHaveAttribute('href', '');
        expect(screen.getByText('four').closest('a')).toHaveAttribute('href', 'mailto:a@example.com');
    });

    it('colours a fenced code block with the docs’ Shiki setup, as the docs code blocks are, and keeps its text', async () => {
        const { container } = render(<MarkdownPreview markdown={'```ts\nconst answer: number = 42;\n```'} />);
        const block = container.querySelector('[data-lang="ts"]')!;

        expect(block).toHaveTextContent('const answer: number = 42;');
        await waitFor(() => expect(block.querySelectorAll('code span[style*="color"]').length).toBeGreaterThan(2));
        expect(highlight).toHaveBeenCalledWith('const answer: number = 42;', 'ts');
        expect(block.querySelector('code')).toHaveTextContent('const answer: number = 42;');
    });

    it('shows a block in a language Shiki does not colour as plain text', () => {
        const { container } = render(<MarkdownPreview markdown={'```\nplain <b>text</b>\n```\n\n`inline <i>code</i>`'} />);

        expect(container.querySelector('pre code')).toHaveTextContent('plain <b>text</b>');
        expect(screen.getByText('inline <i>code</i>').tagName).toBe('CODE');
    });

    it('is a region only when it is named', () => {
        const { rerender } = render(<MarkdownPreview markdown="text" />);

        expect(screen.queryByRole('region')).toBeNull();

        rerender(<MarkdownPreview markdown="text" aria-label="Instructions, version 4" />);

        expect(screen.getByRole('region', { name: 'Instructions, version 4' })).toHaveTextContent('text');
    });

    it('draws in a shadow root', () => {
        const { shadow, mount } = inShadow();

        render(<MarkdownPreview markdown={'## Inside\n\n| a |\n| - |\n| b |'} />, { container: mount });

        expect(shadow.querySelector('h2')).toHaveTextContent('Inside');
        expect(shadow.querySelector('table td')).toHaveTextContent('b');
    });
});
