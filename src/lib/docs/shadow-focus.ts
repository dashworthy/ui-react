import { useEffect } from 'react';

/*
 * Focus and modality for a popup inside a shadow root. There,
 * `document.activeElement` is the shadow host whatever has focus inside, and
 * an event from inside reaches `document` retargeted to the host. So a popup
 * library that reads either, as Radix's focus scope, arrow keys, aria-hidden
 * and scroll lock do, cannot see into the root. These read focus from the
 * root itself. A component uses them only when it is in a shadow root.
 * Internal: no entry exports them.
 */

/** Where moveFocus goes: one item on, one item back, or the first or the last item. */
export type FocusStep = 'next' | 'previous' | 'first' | 'last';

/**
 * Moves focus among `items` from the one that has focus in `root`, and gives
 * the item it focused. A step past either end stays there, or goes round to
 * the other end with `wrap`. When none of them has focus, a step on goes to
 * the first and a step back to the last.
 */
export function moveFocus(items: readonly HTMLElement[], root: Document | ShadowRoot, step: FocusStep, wrap = false): HTMLElement | undefined {
    if (items.length === 0) {
        return undefined;
    }

    const last = items.length - 1;
    const at = items.findIndex((item) => item === root.activeElement);
    let index: number;

    if (step === 'first' || step === 'last') {
        index = step === 'first' ? 0 : last;
    } else if (at === -1) {
        index = step === 'next' ? 0 : last;
    } else if (step === 'next') {
        index = at < last ? at + 1 : wrap ? 0 : last;
    } else {
        index = at > 0 ? at - 1 : wrap ? last : 0;
    }

    items[index].focus();

    return items[index];
}

/**
 * While `keep` is in `root`, hides each other child of `root` from assistive
 * technology with aria-hidden, as Radix does for the children of
 * `document.body`, which in a shadow root hides only the host's neighbours.
 * It gives them back when `keep` goes. A child hidden already stays hidden.
 */
export function useHideOthers(root: ShadowRoot | null, keep: Element | null): void {
    useEffect(() => {
        if (!root || !keep) {
            return;
        }

        const others = [...root.children].filter((child) => !child.contains(keep) && child.getAttribute('aria-hidden') === null);

        for (const child of others) {
            child.setAttribute('aria-hidden', 'true');
        }

        return () => {
            for (const child of others) {
                child.removeAttribute('aria-hidden');
            }
        };
    }, [root, keep]);
}
