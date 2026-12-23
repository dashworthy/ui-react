/*
 * Where a term card goes, and which term an event is on. Kept apart from the
 * cards so they can be tested without React.
 */

const GAP = 8;
const MARGIN = 12;

/** The term link an event happened on, if any. */
export function termOf(target: EventTarget | null): HTMLAnchorElement | null {
    return target instanceof Element ? target.closest<HTMLAnchorElement>('a.docs-term[data-term]') : null;
}

/**
 * Where the card goes: under the term, or over it when there is no room
 * below, and kept inside the window's width. The term and the origin are
 * where they are in the window. The origin is the point the card's `top`
 * and `left` count from, which is where the card is drawn at `top: 0` and
 * `left: 0`: the page's corner, or a positioned element's, as the card sits
 * in the article.
 */
export function placeCard(
    term: { top: number; bottom: number; left: number },
    card: { width: number; height: number },
    view: { width: number; height: number },
    origin: { top: number; left: number },
): { top: number; left: number; above: boolean } {
    const above = term.bottom + GAP + card.height > view.height && term.top - GAP - card.height >= 0;
    const left = Math.max(MARGIN, Math.min(term.left, view.width - card.width - MARGIN));

    return {
        top: (above ? term.top - GAP - card.height : term.bottom + GAP) - origin.top,
        left: left - origin.left,
        above,
    };
}

/** Whether an address is this page, whatever its fragment. */
export function samePage(url: string): boolean {
    try {
        const target = new URL(url, window.location.href);

        return target.origin === window.location.origin && target.pathname === window.location.pathname;
    } catch {
        return false;
    }
}
