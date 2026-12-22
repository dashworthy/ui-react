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
 * Where the card goes, in page coordinates: under the term, or over it when
 * there is no room below, and kept inside the window's width.
 */
export function placeCard(
    term: { top: number; bottom: number; left: number },
    card: { width: number; height: number },
    view: { width: number; height: number; scrollX: number; scrollY: number },
): { top: number; left: number; above: boolean } {
    const above = term.bottom + GAP + card.height > view.height && term.top - GAP - card.height >= 0;
    const left = Math.max(MARGIN, Math.min(term.left, view.width - card.width - MARGIN));

    return {
        top: (above ? term.top - GAP - card.height : term.bottom + GAP) + view.scrollY,
        left: left + view.scrollX,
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
