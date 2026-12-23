/*
 * For tests: a docs component inside an open shadow root, as a site that holds
 * its docs in a web component draws it. There, an event from inside reaches a
 * listener on `document` retargeted to the host, `document.activeElement` is
 * the host, and the browser looks up a URL's fragment outside the root. The
 * root's own `activeElement`, and `event.composedPath()`, see inside it.
 * Test-only: no entry imports it.
 */

export type Shadowed = {
    /** The element the shadow root is on, in `document.body`. */
    host: HTMLElement;
    shadow: ShadowRoot;
    /** An element in the shadow root, to render into: `render(tree, { container: mount })`. */
    mount: HTMLElement;
};

/** An open shadow root on a new host in `document.body`, with an element in it to render into. */
export function inShadow(): Shadowed {
    const host = document.createElement('div');

    document.body.append(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const mount = document.createElement('div');

    shadow.append(mount);

    return { host, shadow, mount };
}

/**
 * Whether assistive technology skips `element`: it, or an element it is in,
 * is aria-hidden or inert. Climbs out of a shadow root through its host.
 */
export function hiddenFromAssistiveTech(element: Element | null): boolean {
    for (let at = element; at; at = at.parentElement ?? ((at.getRootNode() as ShadowRoot).host ?? null)) {
        if (at.getAttribute('aria-hidden') === 'true' || at.hasAttribute('inert')) {
            return true;
        }
    }

    return false;
}
