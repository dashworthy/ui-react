import { createContext, useContext, useMemo } from 'react';
import type { AnchorHTMLAttributes, ComponentType, ReactNode } from 'react';

/*
 * How the docs components link and move between pages. They never import a
 * router: the host passes its own link component and navigate function, such
 * as React Router's or Inertia's. Without a provider, a link is a plain <a>
 * and navigating loads the page.
 *
 * Only web pages are followed: an http or https URL, a path, a query or a
 * hash. Any other href, such as javascript: or data:, draws as inert text
 * and never reaches the host. And only a page of this site, a path, a query
 * or a hash, reaches the host's link and navigate: a client-side router such
 * as Inertia's fetches the page it is given, with the reader's tokens, and
 * draws what comes back. An href with an origin or a scheme of its own is
 * another site's page, even one that looks like a path: `//host`, `/\host`,
 * or `http:host`, which an https page reads as http://host. So is an href
 * that is a page of this site only with the white space around it, such as
 * `\u3000javascript:…`, which a host that trims it would read as another
 * scheme. Another site's page is a plain <a href>, and navigate loads it
 * with location.assign. The host gets the href as it was given.
 */

/** The props a docs link gets: an anchor's, with `href` always set. */
export type DocsLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
};

export type DocsRouter = {
    /**
     * Draws a link to another page. The one useDocsRouter gives back draws as
     * DocsLink does: the host's link for a page of this site, a plain <a href>
     * for another site's page, and an anchor with no href for anything else.
     */
    Link: ComponentType<DocsLinkProps>;
    /** Goes to a page, such as the one a search result names. */
    navigate: (href: string) => void;
};

/**
 * Two fixed bases a relative href is read against: no other origin is
 * either, and their schemes differ, so an href with a scheme, such as
 * `http:host`, which is a path only on a page of the same scheme, keeps the
 * origin of no more than one of them.
 */
const BASES = ['http://docs.invalid/', 'https://other.invalid/'] as const;

/** The origin an href resolves to from a base, or null if it does not parse. */
function originFrom(href: string, base: string): { protocol: string; origin: string } | null {
    try {
        // The URL parser drops the spaces, tabs and newlines a browser drops, as in `java\nscript:`.
        const url = new URL(href, base);

        return { protocol: url.protocol, origin: url.origin };
    } catch {
        return null;
    }
}

/**
 * Whether an href is a web page: an http or https URL, or one relative to the
 * page, such as a path, a query or a hash. Another site's page is one too,
 * such as an older version's docs. A relative href is read against a fixed
 * http base, not the page's location: a link also draws on the server, which
 * has none, and a relative href cannot change the scheme.
 */
function isWebPage(href: string): boolean {
    const url = originFrom(href, BASES[0]);

    return url !== null && (url.protocol === 'http:' || url.protocol === 'https:');
}

/**
 * Whether an href is a page of this site: one that keeps the origin of
 * whatever base it is read against, http or https, so a path, a query or a
 * hash. `//host`, `/\host` and `\\host` name another origin, as does any
 * absolute URL, and so does `http:host` on an https page.
 */
function isOnSite(href: string): boolean {
    return BASES.every((base) => originFrom(href, base)?.origin === new URL(base).origin);
}

/**
 * Whether the host may have an href: a page of this site, both as it is and
 * with the white space around it trimmed. The URL parser keeps a non-ASCII
 * space, such as U+3000 or U+FEFF, as part of a path, but
 * String.prototype.trim() takes it off, and a host that trims the href
 * would read what is left.
 */
function isForHost(href: string): boolean {
    return isOnSite(href) && isOnSite(href.trim());
}

/**
 * An anchor's props without any other that names an address, which the
 * checks here never saw: `href` in another case, such as `HREF`, which the
 * DOM reads as the href; `xlink:href` or `xlinkHref` in any case, as React
 * writes a prop named `xlink:href` out as it is in a server render, and
 * inside an `<svg>` the parser reads it as the link; and `ping` in any case,
 * the addresses a click posts to.
 */
function withoutHref<Props extends object>(props: Props): Props {
    return Object.fromEntries(Object.entries(props).filter(([name]) => !/^(?:(?:xlink:?)?href|ping)$/i.test(name))) as Props;
}

/** Loads a page in the window, as a plain link does. */
function load(href: string): void {
    window.location.assign(href);
}

/**
 * A navigate function that goes only to web pages: a page of this site
 * through the host's navigate, if there is one, and another site's page by
 * loading it.
 */
function toWebPages(navigate: ((href: string) => void) | null): (href: string) => void {
    return (href) => {
        if (!isWebPage(href)) {
            return;
        }

        if (navigate !== null && isForHost(href)) {
            navigate(href);
        } else {
            load(href);
        }
    };
}

/** The host's link component, or null for a plain <a>. */
const HostLinkContext = createContext<ComponentType<DocsLinkProps> | null>(null);

/**
 * The router's link: one component for every provider, so a provider that
 * draws again, with a new navigate say, never remounts the links below it.
 * It reads the host's link from context.
 */
function RouterLink({ href, ...rest }: DocsLinkProps) {
    const HostLink = useContext(HostLinkContext);
    const props = withoutHref(rest);

    if (!isWebPage(href)) {
        return <a {...props} />;
    }

    if (HostLink === null || !isForHost(href)) {
        return <a href={href} {...props} />;
    }

    return <HostLink href={href} {...props} />;
}

const defaultRouter: DocsRouter = {
    Link: RouterLink,
    navigate: toWebPages(null),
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
    const router = useMemo(() => ({ Link: RouterLink, navigate: toWebPages(navigate ?? null) }), [navigate]);

    return (
        <HostLinkContext.Provider value={Link ?? null}>
            <DocsRouterContext.Provider value={router}>{children}</DocsRouterContext.Provider>
        </HostLinkContext.Provider>
    );
}

/**
 * The router the docs components use: the provider's, or plain links and
 * page loads. Its Link and navigate follow only web pages, and hand the host
 * only pages of this site.
 */
export function useDocsRouter(): DocsRouter {
    return useContext(DocsRouterContext);
}

/**
 * A link to another page, drawn by the host's link component for a page of
 * this site and as a plain <a href> for another site's page. An href that is
 * not a web page, such as javascript: or data:, draws as an anchor with no
 * href, which goes nowhere.
 */
export function DocsLink(props: DocsLinkProps) {
    return <RouterLink {...props} />;
}
