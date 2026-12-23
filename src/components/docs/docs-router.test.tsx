import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

describe('an href that is not a web page', () => {
    const unsafe = [
        'javascript:alert(1)',
        'JavaScript:alert(1)',
        '  javascript:alert(1)',
        'java\nscript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
    ];

    it.each(unsafe)('draws %j as inert text, not a link', (href) => {
        render(<DocsLink href={href}>Runs</DocsLink>);

        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText('Runs')).not.toHaveAttribute('href');
    });

    it.each(unsafe)("never hands %j to the host's link", (href) => {
        const Link = vi.fn(({ href: to, children }: DocsLinkProps) => <a href={to}>{children}</a>);

        render(
            <DocsRouterProvider Link={Link}>
                <DocsLink href={href} className="text-docs-accent">
                    Runs
                </DocsLink>
            </DocsRouterProvider>,
        );

        expect(Link).not.toHaveBeenCalled();
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText('Runs')).toHaveClass('text-docs-accent');
    });

    it.each(unsafe)("never navigates to %j", async (href) => {
        const navigate = vi.fn();

        render(
            <DocsRouterProvider navigate={navigate}>
                <Go to={href} />
            </DocsRouterProvider>,
        );

        await userEvent.click(screen.getByRole('button', { name: 'Go' }));

        expect(navigate).not.toHaveBeenCalled();
    });

    it.each(['/docs/runs', 'runs', '../runs', '#gates', '?q=gate', 'https://example.com/docs', 'http://example.com/'])(
        'links to %j',
        (href) => {
            render(<DocsLink href={href}>Runs</DocsLink>);

            expect(screen.getByRole('link', { name: 'Runs' })).toHaveAttribute('href', href);
        },
    );
});

describe("the router's own Link", () => {
    /** A link drawn with useDocsRouter().Link, not DocsLink. */
    function RouterLink({ href }: { href: string }) {
        const { Link } = useDocsRouter();

        return (
            <Link href={href} className="text-docs-accent">
                Runs
            </Link>
        );
    }

    const unsafe = [
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'blob:https://example.com/0b1e',
        'file:///etc/passwd',
        'ms-msdt:/id',
    ];
    const pages = ['/docs/runs', 'runs', '#gates', 'https://example.com/docs'];
    const hostLink = () => vi.fn(({ href, children, ...props }: DocsLinkProps) => <a {...props} href={href} data-router="host">{children}</a>);

    it.each(unsafe)('draws %j as inert text, without a provider', (href) => {
        render(<RouterLink href={href} />);

        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText('Runs')).not.toHaveAttribute('href');
        expect(screen.getByText('Runs')).toHaveClass('text-docs-accent');
    });

    it.each(unsafe)("never hands %j to the host's link", (href) => {
        const Link = hostLink();

        render(
            <DocsRouterProvider Link={Link}>
                <RouterLink href={href} />
            </DocsRouterProvider>,
        );

        expect(Link).not.toHaveBeenCalled();
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText('Runs')).toHaveClass('text-docs-accent');
    });

    it.each(pages)("links to %j, through the host's link", (href) => {
        render(
            <DocsRouterProvider Link={hostLink()}>
                <RouterLink href={href} />
            </DocsRouterProvider>,
        );

        expect(screen.getByRole('link', { name: 'Runs' })).toHaveAttribute('href', href);
        expect(screen.getByRole('link', { name: 'Runs' })).toHaveAttribute('data-router', 'host');
    });

    it.each(unsafe)('draws %j with no href in a server render, with and without a provider', (href) => {
        const Link = hostLink();

        expect(renderToStaticMarkup(<RouterLink href={href} />)).toBe('<a class="text-docs-accent">Runs</a>');
        expect(
            renderToStaticMarkup(
                <DocsRouterProvider Link={Link}>
                    <RouterLink href={href} />
                </DocsRouterProvider>,
            ),
        ).toBe('<a class="text-docs-accent">Runs</a>');
        expect(Link).not.toHaveBeenCalled();
    });

    it.each(pages)('links to %j in a server render', (href) => {
        expect(renderToStaticMarkup(<RouterLink href={href} />)).toBe(
            `<a href="${href}" class="text-docs-accent">Runs</a>`,
        );
    });

    it('draws the same as DocsLink for every href', () => {
        for (const href of [...unsafe, ...pages]) {
            expect(renderToStaticMarkup(<RouterLink href={href} />), href).toBe(
                renderToStaticMarkup(
                    <DocsLink href={href} className="text-docs-accent">
                        Runs
                    </DocsLink>,
                ),
            );
        }
    });
});

describe('navigate', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    /** Puts a stand-in for window.location in place, to see what the default navigate loads. */
    const stubLocation = () => {
        const assign = vi.fn();
        vi.stubGlobal('location', { href: 'https://docs.example.com/docs/runs', assign });

        return assign;
    };

    it.each(['javascript:alert(document.domain)', 'data:text/html,<script>alert(1)</script>'])(
        'never loads %j without a provider',
        async (href) => {
            const assign = stubLocation();

            render(<Go to={href} />);
            await userEvent.click(screen.getByRole('button', { name: 'Go' }));

            expect(assign).not.toHaveBeenCalled();
        },
    );

    it.each(['/docs/gates', 'https://example.com/docs/gates'])('loads %j without a provider', async (href) => {
        const assign = stubLocation();

        render(<Go to={href} />);
        await userEvent.click(screen.getByRole('button', { name: 'Go' }));

        expect(assign).toHaveBeenCalledWith(href);
    });

    it.each(['/docs/gates', 'https://example.com/docs/gates'])("hands %j to the host's navigate", async (href) => {
        const navigate = vi.fn();

        render(
            <DocsRouterProvider navigate={navigate}>
                <Go to={href} />
            </DocsRouterProvider>,
        );
        await userEvent.click(screen.getByRole('button', { name: 'Go' }));

        expect(navigate).toHaveBeenCalledWith(href);
    });
});
