import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightedCode } from './highlighted-code';

// Shiki's own colouring is tested in lib/docs/highlight.test.ts; here it answers at once.
vi.mock('../../lib/docs/highlight', () => ({
    highlight: vi.fn(async (_code: string, lang: string) =>
        lang === 'yaml'
            ? [
                  [
                      { content: 'name', color: '#38bdf8', fontStyle: 2, offset: 0 },
                      { content: ': ', color: '#94a3b8', offset: 4 },
                      { content: 'change', color: '#e2e8f0', offset: 6 },
                      { content: ' # the flow', color: '#64748b', fontStyle: 1, offset: 12 },
                  ],
              ]
            : null,
    ),
}));

describe('HighlightedCode', () => {
    it('shows the code plain at once, then coloured by Shiki', async () => {
        const { container } = render(<HighlightedCode code="name: change # the flow" lang="yaml" />);

        expect(container.querySelector('code')?.innerHTML).toBe('name: change # the flow');

        const key = await screen.findByText('name');

        expect(key).toHaveStyle({ color: '#38bdf8', fontWeight: '600' });
        expect(screen.getByText('# the flow', { exact: false })).toHaveStyle({ fontStyle: 'italic' });
        expect(container.querySelector('code')).toHaveTextContent('name: change # the flow');
    });

    it('shows code it coloured before in colour at once, as when a tab or card mounts it again', async () => {
        const first = render(<HighlightedCode code="name: change # the flow" lang="yaml" />);

        await screen.findByText('name');
        first.unmount();

        render(<HighlightedCode code="name: change # the flow" lang="yaml" />);

        // No waiting: the first paint is in colour.
        expect(screen.getByText('name')).toHaveStyle({ color: '#38bdf8' });
    });

    it('shows text written on Windows without its \\r', () => {
        const { container } = render(<HighlightedCode code={'{"seq":1}\r\n{"seq":2}'} lang="jsonl" />);

        expect(container.querySelector('code')?.textContent).toBe('{"seq":1}\n{"seq":2}');
    });

    it('keeps a language it does not colour plain', async () => {
        const { container } = render(<HighlightedCode code={'{"seq":1}'} lang="jsonl" />);

        await Promise.resolve();

        expect(container.querySelector('code')?.innerHTML).toBe('{"seq":1}');
    });
});

describe('HighlightedCode, for a line wider than its block', () => {
    it('shows a scrollbar under the code that the reader can see, not only an overlay that shows on scroll', () => {
        const { container } = render(<HighlightedCode code="name: change" lang="yaml" />);
        const classes = container.querySelector('pre')?.className.split(/\s+/) ?? [];

        expect(classes).toEqual(
            expect.arrayContaining([
                'overflow-x-auto',
                '[&::-webkit-scrollbar]:h-2',
                '[&::-webkit-scrollbar-thumb]:bg-slate-500',
            ]),
        );
    });
});
