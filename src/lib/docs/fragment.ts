/*
 * In-page links in a shadow root. A browser looks up a URL's fragment in the
 * document only, so a `#id` link to an element inside a shadow root scrolls
 * nowhere, and `:target` never matches there. These do what the browser does
 * in the light DOM: scroll to the target, put the hash in the address, and
 * mark the target with `data-targeted`, which a component styles as it styles
 * `:target`. In the light DOM they do nothing, and the browser follows the
 * link. Internal: no entry exports them.
 */

/** The click of an in-page link, from the DOM or from React. */
type LinkClick = Pick<MouseEvent, 'button' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'defaultPrevented' | 'preventDefault'> & {
    currentTarget: EventTarget | null;
};

/** The element of `root` that a hash such as `#f-8` names, or null. */
export function fragmentTarget(root: ShadowRoot, hash: string): HTMLElement | null {
    if (!hash.startsWith('#') || hash.length === 1) {
        return null;
    }

    try {
        return root.getElementById(decodeURIComponent(hash.slice(1)));
    } catch {
        // A hash that is not valid percent-encoding names nothing.
        return null;
    }
}

/** Marks `target` as its root's target, in place of the one before it, and scrolls to it. */
export function showTarget(root: ShadowRoot, target: Element): void {
    for (const marked of root.querySelectorAll('[data-targeted]')) {
        if (marked !== target) {
            marked.removeAttribute('data-targeted');
        }
    }

    target.setAttribute('data-targeted', '');
    target.scrollIntoView();
}

/**
 * For an `<a>`'s click: follows a `#id` link to an element in the same shadow
 * root. It acts only for a primary-button click with no modifier key, which
 * nothing has handled yet, so a click that opens the link elsewhere stays the
 * browser's.
 */
export function followFragment(event: LinkClick): void {
    const link = event.currentTarget;

    if (!(link instanceof HTMLAnchorElement)) {
        return;
    }

    const root = link.getRootNode();
    const href = link.getAttribute('href') ?? '';

    if (
        !(root instanceof ShadowRoot) ||
        !href.startsWith('#') ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.defaultPrevented
    ) {
        return;
    }

    const target = fragmentTarget(root, href);

    if (target === null) {
        return;
    }

    event.preventDefault();
    showTarget(root, target);
    history.pushState(null, '', href);
}
