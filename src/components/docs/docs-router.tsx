import { createContext, useContext, useMemo } from 'react';
import type { AnchorHTMLAttributes, ComponentType, ReactNode } from 'react';

/*
 * How the docs components link and move between pages. They never import a
 * router: the host passes its own link component and navigate function, such
 * as React Router's or Inertia's. Without a provider, a link is a plain <a>
 * and navigating loads the page.
 */

/** The props a docs link gets: an anchor's, with `href` always set. */
export type DocsLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
};

export type DocsRouter = {
    /** Draws a link to another page of the site. */
    Link: ComponentType<DocsLinkProps>;
    /** Goes to a page, such as the one a search result names. */
    navigate: (href: string) => void;
};

function Anchor(props: DocsLinkProps) {
    return <a {...props} />;
}

const defaultRouter: DocsRouter = {
    Link: Anchor,
    navigate: (href) => window.location.assign(href),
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
            Link: Link ?? defaultRouter.Link,
            navigate: navigate ?? defaultRouter.navigate,
        }),
        [Link, navigate],
    );

    return <DocsRouterContext.Provider value={router}>{children}</DocsRouterContext.Provider>;
}

/** The router the docs components use: the provider's, or plain links and page loads. */
export function useDocsRouter(): DocsRouter {
    return useContext(DocsRouterContext);
}

/** A link to another page of the site, drawn by the host's link component. */
export function DocsLink(props: DocsLinkProps) {
    const { Link } = useDocsRouter();

    return <Link {...props} />;
}
