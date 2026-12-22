import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { DocsLink, DocsRouterProvider, useDocsRouter } from './docs-router';
import type { DocsLinkProps } from './docs-router';

function Go({ to }: { to: string }) {
    const { navigate } = useDocsRouter();

    return (
        <button type="button" onClick={() => navigate(to)}>
            Go
        </button>
    );
}

describe('DocsLink', () => {
    it('draws a plain link without a provider', () => {
        render(<DocsLink href="/docs/runs">Runs</DocsLink>);

        const link = screen.getByRole('link', { name: 'Runs' });

        expect(link.tagName).toBe('A');
        expect(link).toHaveAttribute('href', '/docs/runs');
    });

    it("draws the host's link component, with the link's props", () => {
        const Link = ({ href, children, ...props }: DocsLinkProps) => (
            <a {...props} href={href} data-router="host">
                {children}
            </a>
        );

        render(
            <DocsRouterProvider Link={Link}>
                <DocsLink href="/docs/runs" className="text-docs-accent">
                    Runs
                </DocsLink>
            </DocsRouterProvider>,
        );

        const link = screen.getByRole('link', { name: 'Runs' });

        expect(link).toHaveAttribute('data-router', 'host');
        expect(link).toHaveAttribute('href', '/docs/runs');
        expect(link).toHaveClass('text-docs-accent');
    });
});

describe('useDocsRouter', () => {
    it("navigates with the host's navigate", async () => {
        const navigate = vi.fn();

        render(
            <DocsRouterProvider navigate={navigate}>
                <Go to="/docs/gates" />
            </DocsRouterProvider>,
        );

        await userEvent.click(screen.getByRole('button', { name: 'Go' }));

        expect(navigate).toHaveBeenCalledWith('/docs/gates');
    });

    it('keeps a plain link when the provider gives only navigate', () => {
        render(
            <DocsRouterProvider navigate={() => {}}>
                <DocsLink href="/docs/gates">Gates</DocsLink>
            </DocsRouterProvider>,
        );

        expect(screen.getByRole('link', { name: 'Gates' }).tagName).toBe('A');
    });
});
