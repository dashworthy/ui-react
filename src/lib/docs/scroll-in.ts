/*
 * When a docs figure or terminal plays: once enough of it scrolls into view.
 * One already in view when the page draws it stays as drawn, so it does not
 * vanish and play in front of the reader; and a page being printed shows
 * everything. useScrollIn and useReveal share these.
 */

/** The shares of an element in view at which the observer reports: every 1% up to 40%. */
const THRESHOLDS = Array.from({ length: 41 }, (_, n) => n / 100);

/**
 * Whether an observer's entry has enough of its element in view to play: 40%
 * of it, or for one taller than the window, as much as fills 40% of the
 * window. The second is read from the height in view, not the share, so an
 * element in a pane that clips it, such as an article that scrolls inside a
 * layout shorter than the window, still plays.
 */
function inViewToPlay(entry: IntersectionObserverEntry): boolean {
    if (!entry.isIntersecting) {
        return false;
    }

    if (entry.intersectionRatio >= 0.4) {
        return true;
    }

    const height = entry.boundingClientRect.height;
    const viewport = entry.rootBounds?.height ?? window.innerHeight;

    if (height <= viewport) {
        return false;
    }

    // The observer reports every 1% of the element, which may fall just
    // short of 40% of the window: allow 2% of the window for that.
    if (entry.intersectionRect.height >= 0.38 * viewport) {
        return true;
    }

    // An element so tall that 1% of it is more than the window shows is
    // not reported again while it is in view: this is its one chance.
    const next = (Math.floor(entry.intersectionRatio * 100 + 1e-9) + 1) / 100;

    return next * height > viewport;
}

/**
 * Watches an element scroll into view. If any of it is in view at the
 * observer's first report, it stays as drawn and neither callback is called.
 * Otherwise `hide` is called then, and `play` once enough of it is in view
 * (see inViewToPlay). Gives back a function that stops watching.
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
