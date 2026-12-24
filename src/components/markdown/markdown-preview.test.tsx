import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { highlight } from '../../lib/docs/highlight';
import { inShadow } from '../../test-shadow';
import { MarkdownPreview } from './markdown-preview';
import type { MarkdownPreviewLabels } from './markdown-preview';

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

    it('opens a link within the preview, such as a footnote, in place: it scrolls there, in the preview it is in', () => {
        const scrolled: Element[] = [];
        const kept = Element.prototype.scrollIntoView;

        Element.prototype.scrollIntoView = function (this: Element) {
            scrolled.push(this);
        };

        try {
            const markdown = 'A claim.[^1]\n\n[^1]: The source.';

            render(
                <>
                    <MarkdownPreview markdown={markdown} aria-label="Version 3" />
                    <MarkdownPreview markdown={markdown} aria-label="Version 4" />
                </>,
            );

            const later = screen.getByRole('region', { name: 'Version 4' });
            const reference = within(later).getByRole('link', { name: '1' });

            expect(reference).toHaveAttribute('href', '#user-content-fn-1');
            expect(reference).not.toHaveAttribute('target');
            expect(reference).not.toHaveAttribute('rel');
            expect(fireEvent.click(reference)).toBe(false);
            expect(scrolled).toEqual([within(later).getByText('The source.').closest('li')]);
            // The note's link back takes the focus, so Enter goes back to the claim.
            expect(document.activeElement).toBe(within(later).getByRole('link', { name: /Back to reference 1/ }));

            fireEvent.click(document.activeElement!);
            expect(scrolled[1]).toBe(reference);
        } finally {
            Element.prototype.scrollIntoView = kept;
        }
    });

    it('leaves to the browser a # link whose target is not in the preview, one it cannot read, and a Ctrl+click', () => {
        try {
            render(<MarkdownPreview markdown={'[top](#top), [broken](#%E0%A4%A) and a claim.[^1]\n\n[^1]: The source.'} />);

            expect(fireEvent.click(screen.getByRole('link', { name: 'top' }))).toBe(true);
            expect(fireEvent.click(screen.getByRole('link', { name: 'broken' }))).toBe(true);
            expect(fireEvent.click(screen.getByRole('link', { name: '1' }), { ctrlKey: true })).toBe(true);
        } finally {
            window.history.replaceState(null, '', window.location.pathname);
        }
    });

    describe('images', () => {
        it('shows an image of the page’s own site, lazily and with no referrer', () => {
            const { container } = render(<MarkdownPreview markdown={'![the flow](/flow.png) ![a step](images/step.png)'} />);

            expect([...container.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual(['/flow.png', 'images/step.png']);

            for (const image of container.querySelectorAll('img')) {
                expect(image).toHaveAttribute('loading', 'lazy');
                expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
            }
        });

        // The page here is http://localhost:3000, so each 127.0.0.x host is another site, as a tracker or a CDN would be.
        it('fetches no image from another site: it shows a link with the image’s alt text and host instead', () => {
            const { container } = render(<MarkdownPreview markdown={'![status](http://127.0.0.2/p.png?who=viewer)\n\n![](//127.0.0.3/x.png)'} />);

            expect(container.querySelectorAll('img')).toHaveLength(0);

            const status = screen.getByRole('link', { name: 'status (127.0.0.2)' });

            expect(status).toHaveAttribute('href', 'http://127.0.0.2/p.png?who=viewer');
            expect(status).toHaveAttribute('rel', 'noopener noreferrer');
            expect(status).toHaveAttribute('target', '_blank');
            expect(screen.getByRole('link', { name: 'Image (127.0.0.3)' })).toBeInTheDocument();
        });

        it('shows only the alt text of an image whose address markdown dropped, or that is no address', () => {
            const { container } = render(<MarkdownPreview markdown={'![a script](javascript:alert(1)) ![a bad port](http://127.0.0.2:99999/x.png)'} />);

            expect(container.querySelectorAll('img, a')).toHaveLength(0);
            expect(container).toHaveTextContent('a script a bad port');
        });

        it('shows an image of another site whose origin is in imageOrigins', () => {
            const { container } = render(
                <MarkdownPreview
                    imageOrigins={['http://127.0.0.2', 'http://127.0.0.3/', 'not an origin']}
                    markdown={'![a](http://127.0.0.2/a.png) ![b](http://127.0.0.3/b.png) ![c](http://127.0.0.4/c.png) ![d](https://127.0.0.2/d.png) ![e](http://127.0.0.2:8080/e.png)'}
                />,
            );

            expect([...container.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual(['http://127.0.0.2/a.png', 'http://127.0.0.3/b.png']);
            expect(screen.getByRole('link', { name: 'c (127.0.0.4)' })).toBeInTheDocument();
            expect(screen.getByRole('link', { name: 'd (127.0.0.2)' })).toBeInTheDocument();
            expect(screen.getByRole('link', { name: 'e (127.0.0.2:8080)' })).toBeInTheDocument();
        });

        it('shows a linked image of another site, such as a CI badge, as its alt text and host inside the link, not as a link inside a link', () => {
            const error = vi.spyOn(console, 'error').mockImplementation(() => {});

            try {
                const { container } = render(<MarkdownPreview markdown={'[![build](http://127.0.0.2/badge.svg)](http://127.0.0.3/ci) and [![](//127.0.0.2/x.png)](http://127.0.0.3/x)'} />);

                expect(container.querySelectorAll('a a, img')).toHaveLength(0);
                expect(screen.getByRole('link', { name: 'build (127.0.0.2)' })).toHaveAttribute('href', 'http://127.0.0.3/ci');
                expect(screen.getByRole('link', { name: 'Image (127.0.0.2)' })).toHaveAttribute('href', 'http://127.0.0.3/x');
                expect(error).not.toHaveBeenCalled();
            } finally {
                error.mockRestore();
            }
        });

        it('draws each image the same on the server as in the browser: only a relative address is the page’s own, and an absolute one shows when its origin is listed', () => {
            const markdown = `![own, relative](/flow.png) ![own, absolute](${window.location.origin}/step.png) ![listed](http://127.0.0.2/a.png) ![elsewhere](http://127.0.0.3/b.png)`;
            const props = { markdown, imageOrigins: ['http://127.0.0.2'] };
            const client = render(<MarkdownPreview {...props} />).container;
            const kept = globalThis.window;
            let server = '';

            // The server has no window.
            vi.stubGlobal('window', undefined);

            try {
                server = renderToString(<MarkdownPreview {...props} />);
            } finally {
                vi.stubGlobal('window', kept);
                vi.unstubAllGlobals();
            }

            const fromServer = document.createElement('div');

            fromServer.innerHTML = server;

            const drawn = (root: Element) => [
                [...root.querySelectorAll('img')].map((image) => image.getAttribute('src')),
                [...root.querySelectorAll('a')].map((link) => link.textContent),
            ];

            expect(drawn(client)).toEqual([['/flow.png', 'http://127.0.0.2/a.png'], ['own, absolute (localhost:3000)', 'elsewhere (127.0.0.3)']]);
            expect(drawn(fromServer)).toEqual(drawn(client));
        });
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

    describe('labels', () => {
        /** The preview's words for images and footnotes, in French; its diagrams' are tested with mermaid. */
        const french: Partial<MarkdownPreviewLabels> = {
            image: 'Illustration',
            imageNotLoaded: (host) => `Une image de ${host}, non chargée ici`,
            footnotes: 'Notes',
            backToReference: (reference, citation) => `Retour à l’appel ${reference}${citation > 1 ? ` (${citation}e)` : ''}`,
        };
        const markdown = '![](http://127.0.0.3/x.png) ![statut](http://127.0.0.2/p.png) [![](//127.0.0.4/b.png)](https://example.com/ci)\n\nUne affirmation.[^1] Encore.[^1]\n\n[^1]: La source.';

        it('words an image it does not load, and the footnotes, in the app’s language', () => {
            const backToReference = vi.fn(french.backToReference!);
            const { container } = render(<MarkdownPreview markdown={markdown} labels={{ ...french, backToReference }} />);

            expect(screen.getByRole('link', { name: 'Illustration (127.0.0.3)' })).toHaveAttribute('title', 'Une image de 127.0.0.3, non chargée ici');
            expect(screen.getByRole('link', { name: 'statut (127.0.0.2)' })).toHaveAttribute('title', 'Une image de 127.0.0.2, non chargée ici');
            expect(within(screen.getByRole('link', { name: 'Illustration (127.0.0.4)' })).getByTitle('Une image de 127.0.0.4, non chargée ici')).toBeInTheDocument();
            expect(screen.getByRole('heading', { level: 2, name: 'Notes' })).toHaveClass('sr-only');
            expect(container.querySelector('[data-footnote-ref]')).toHaveAccessibleDescription('Notes');
            expect(screen.getAllByRole('link', { name: /^Retour/ }).map((link) => link.getAttribute('aria-label'))).toEqual(['Retour à l’appel 1', 'Retour à l’appel 1 (2e)']);
            expect(backToReference.mock.calls).toEqual([
                [1, 1],
                [1, 2],
            ]);
        });

        it('keeps the English of each word it is not given', () => {
            render(<MarkdownPreview markdown={markdown} labels={{ image: 'Illustration' }} />);

            expect(screen.getByRole('link', { name: 'Illustration (127.0.0.3)' })).toHaveAttribute('title', 'An image from 127.0.0.3, not loaded here');
            expect(screen.getByRole('heading', { level: 2, name: 'Footnotes' })).toBeInTheDocument();
            expect(screen.getAllByRole('link', { name: /^Back to/ }).map((link) => link.getAttribute('aria-label'))).toEqual(['Back to reference 1', 'Back to reference 1-2']);
        });

        it('words the footnotes in English as remark-gfm does, when given no labels', () => {
            render(<MarkdownPreview markdown={markdown} />);

            expect(screen.getByRole('link', { name: 'Image (127.0.0.3)' })).toBeInTheDocument();
            expect(screen.getByRole('heading', { level: 2, name: 'Footnotes' })).toBeInTheDocument();
            expect(screen.getAllByRole('link', { name: /^Back to/ }).map((link) => link.getAttribute('aria-label'))).toEqual(['Back to reference 1', 'Back to reference 1-2']);
        });

        it('follows its words as they change', () => {
            const { rerender } = render(<MarkdownPreview markdown={markdown} />);

            rerender(<MarkdownPreview markdown={markdown} labels={french} />);

            expect(screen.getByRole('link', { name: 'Illustration (127.0.0.3)' })).toHaveAttribute('title', 'Une image de 127.0.0.3, non chargée ici');
            expect(screen.getByRole('heading', { level: 2, name: 'Notes' })).toBeInTheDocument();
        });
    });
});
