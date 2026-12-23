import { createContext, useContext, useMemo } from 'react';
import type { AnchorHTMLAttributes, ComponentType, ReactNode } from 'react';

/*
 * How the docs components link and move between pages. They never import a
 * router: the host passes its own link component and navigate function, such
 * as React Router's or Inertia's. Without a provider, a link is a plain <a>
 * and navigating loads the page. Only web pages are followed: an http or
 * https URL, a path or a hash. Any other href, such as javascript: or data:,
 * draws as inert text and never reaches the host.
 */

/** The props a docs link gets: an anchor's, with `href` always set. */
export type DocsLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
};

export type DocsRouter = {
    /**
     * Draws a link to another page of the site. The one useDocsRouter gives
     * back draws as DocsLink does: an href that is not a web page draws an
     * anchor with no href, and never reaches the host's link.
     */
    Link: ComponentType<DocsLinkProps>;
    /** Goes to a page, such as the one a search result names. */
    navigate: (href: string) => void;
};

/**
 * Whether an href is a web page: an http or https URL, or one relative to the
 * page, such as a path or a hash. Another site's page is one too, such as an
 * older version's docs. A relative href is read against a fixed http base,
 * not the page's location: a link also draws on the server, which has none,
 * and a relative href cannot change the scheme.
 */
function isWebPage(href: string): boolean {
    try {
        // The URL parser drops the spaces, tabs and newlines a browser drops, as in `java\nscript:`.
        return ['http:', 'https:'].includes(new URL(href, 'http://docs.invalid/').protocol);
    } catch {
        return false;
    }
}

/** A navigate function that goes only to web pages. */
function toWebPagesOnly(navigate: (href: string) => void): (href: string) => void {
    return (href) => {
        if (isWebPage(href)) {
            navigate(href);
        }
    };
}

function Anchor(props: DocsLinkProps) {
    return <a {...props} />;
}

/** A link component that draws only web pages: any other href draws an anchor with no href, which goes nowhere. */
function toWebPagesOnlyLink(Link: ComponentType<DocsLinkProps>): ComponentType<DocsLinkProps> {
    return function WebPageLink({ href, ...props }: DocsLinkProps) {
        if (!isWebPage(href)) {
            return <a {...props} />;
        }

        return <Link href={href} {...props} />;
    };
}

const defaultRouter: DocsRouter = {
    Link: toWebPagesOnlyLink(Anchor),
    navigate: toWebPagesOnly((href) => window.location.assign(href)),
};

const DocsRouterContext = createContext<DocsRouter>(defaultRouter);

/**
 * Gives the docs components below it the host's router. Pass only what the
 * host has: a missing `Link` draws an <a>, a missing `navigate` loads the page.
 */
export function DocsRouterProvider({
    Link,
    navigate,
    children,
}: Partial<DocsRouter> & { children: ReactNode }) {
    const router = useMemo(
        () => ({
            Link: Link ? toWebPagesOnlyLink(Link) : defaultRouter.Link,
            navigate: navigate ? toWebPagesOnly(navigate) : defaultRouter.navigate,
        }),
        [Link, navigate],
    );

    return <DocsRouterContext.Provider value={router}>{children}</DocsRouterContext.Provider>;
}

/**
 * The router the docs components use: the provider's, or plain links and
 * page loads. Its Link and navigate follow only web pages.
 */
export function useDocsRouter(): DocsRouter {
    return useContext(DocsRouterContext);
}

/**
 * A link to another page of the site, drawn by the host's link component. An
 * href that is not a web page, such as javascript: or data:, draws as an
 * anchor with no href, which goes nowhere.
 */
export function DocsLink(props: DocsLinkProps) {
    const { Link } = useDocsRouter();

    return <Link {...props} />;
}
