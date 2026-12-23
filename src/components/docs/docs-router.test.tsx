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
    const sitePages = ['/docs/runs', 'runs', '#gates', '?q=gate'];
    const pages = [...sitePages, 'https://example.com/docs'];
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

    it.each(sitePages)("links to %j, through the host's link", (href) => {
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

    it.each(['/docs/gates', 'gates', '?q=gate', '#runs'])("hands %j to the host's navigate", async (href) => {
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

describe('an href on another site', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    /** A link drawn with useDocsRouter().Link. */
    function RouterLink({ href }: { href: string }) {
        const { Link } = useDocsRouter();

        return (
            <Link href={href} className="text-docs-accent">
                Router
            </Link>
        );
    }

    const offSite = ['https://evil.example', '//evil.example/x', '/\\evil.example/x', '\\\\evil.example/x', '\\/evil.example', 'https://example.com/docs/gates'];
    const hostLink = () => vi.fn(({ href, children, ...props }: DocsLinkProps) => <a {...props} href={href} data-router="host">{children}</a>);

    it.each(offSite)("never hands %j to the host's link: DocsLink and the router's Link draw a plain link", (href) => {
        const Link = hostLink();

        render(
            <DocsRouterProvider Link={Link} navigate={vi.fn()}>
                <DocsLink href={href}>Docs</DocsLink>
                <RouterLink href={href} />
            </DocsRouterProvider>,
        );

        expect(Link).not.toHaveBeenCalled();

        for (const name of ['Docs', 'Router']) {
            expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
            expect(screen.getByRole('link', { name })).not.toHaveAttribute('data-router');
        }
    });

    it.each(offSite)("never hands %j to the host's link in a server render", (href) => {
        const Link = hostLink();
        const html = renderToStaticMarkup(
            <DocsRouterProvider Link={Link}>
                <RouterLink href={href} />
            </DocsRouterProvider>,
        );

        expect(Link).not.toHaveBeenCalled();
        expect(html).toBe(`<a href="${href}" class="text-docs-accent">Router</a>`);
    });

    it.each(offSite)("never hands %j to the host's navigate: it loads the page", async (href) => {
        const assign = vi.fn();
        const navigate = vi.fn();
        vi.stubGlobal('location', { href: 'https://docs.example.com/docs/runs', assign });

        render(
            <DocsRouterProvider navigate={navigate}>
                <Go to={href} />
            </DocsRouterProvider>,
        );
        await userEvent.click(screen.getByRole('button', { name: 'Go' }));

        expect(navigate).not.toHaveBeenCalled();
        expect(assign).toHaveBeenCalledWith(href);
    });
});

/** A host link component, made once, as a host's would be. */
function HostLink({ href, children, ...props }: DocsLinkProps) {
    return (
        <a {...props} href={href} data-router="host">
            {children}
        </a>
    );
}

describe('a provider that draws again with a new navigate', () => {
    /** A layout that passes an inline navigate, new on every render. */
    function Layout() {
        return (
            <DocsRouterProvider Link={HostLink} navigate={(href) => void href}>
                <DocsLink href="/docs/runs">Runs</DocsLink>
                <RouterLinkFocus />
            </DocsRouterProvider>
        );
    }

    function RouterLinkFocus() {
        const { Link } = useDocsRouter();

        return <Link href="/docs/gates">Gates</Link>;
    }

    it('keeps the same links, and the focus on the one that has it', () => {
        const { rerender } = render(<Layout />);
        const runs = screen.getByRole('link', { name: 'Runs' });
        const gates = screen.getByRole('link', { name: 'Gates' });
        runs.focus();

        rerender(<Layout />);

        expect(screen.getByRole('link', { name: 'Runs' })).toBe(runs);
        expect(screen.getByRole('link', { name: 'Gates' })).toBe(gates);
        expect(document.activeElement).toBe(runs);
    });
});
