/*
 * When a docs figure or terminal plays: once enough of it scrolls into view.
 * One already in view when the page draws it stays as drawn, so it does not
 * vanish and play in front of the reader; and a page being printed shows
 * everything. useScrollIn and useReveal share these.
 */

/** The shares of an element in view at which the observer reports: every 1% up to 40%. */
const THRESHOLDS = Array.from({ length: 41 }, (_, n) => n / 100);

/**
 * The share of an element that must be in view for it to play: 40%, or for
 * one taller than 2.5 viewports, which never has 40% in view, the share that
 * fills the viewport.
 */
export function shareToPlay(height: number, viewport: number): number {
    return height > 0 ? Math.min(0.4, viewport / height) : 0.4;
}

/** Whether an observer's entry has enough of its element in view to play. */
function inViewToPlay(entry: IntersectionObserverEntry): boolean {
    const viewport = entry.rootBounds?.height ?? window.innerHeight;
    const share = shareToPlay(entry.boundingClientRect.height, viewport);
    // A tall element's share in view stops at the viewport's share of it,
    // which the observer, reporting every 1%, may report just under.
    const slack = share < 0.4 ? 0.01 : 0;

    return entry.isIntersecting && entry.intersectionRatio >= share - slack;
}

/**
 * Watches an element scroll into view. If any of it is in view at the
 * observer's first report, it stays as drawn and neither callback is called.
 * Otherwise `hide` is called then, and `play` once enough of it is in view
 * (see shareToPlay). Gives back a function that stops watching.
 */
export function watchScrollIn(
    element: Element,
    { hide, play }: { hide: () => void; play: () => void },
): () => void {
    let first = true;
    const observer = new IntersectionObserver(
        (entries) => {
            const entry = entries[entries.length - 1];

            if (entry === undefined) {
                return;
            }

            if (first) {
                first = false;

                if (entry.isIntersecting) {
                    observer.disconnect();
                } else {
                    hide();
                }

                return;
            }

            if (inViewToPlay(entry)) {
                observer.disconnect();
                play();
            }
        },
        { threshold: THRESHOLDS },
    );
    observer.observe(element);

    return () => observer.disconnect();
}

/**
 * Calls `show` as the page is about to print, so a figure or terminal still
 * waiting to play prints whole. Gives back a function that stops listening.
 */
export function whenPrinting(show: () => void): () => void {
    const print = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
    const onChange = (event: MediaQueryListEvent) => {
        if (event.matches) {
            show();
        }
    };

    window.addEventListener('beforeprint', show);
    print?.addEventListener?.('change', onChange);

    return () => {
        window.removeEventListener('beforeprint', show);
        print?.removeEventListener?.('change', onChange);
    };
}
