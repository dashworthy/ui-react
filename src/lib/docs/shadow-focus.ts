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

/** Live regions, which stay exposed while a popup is open, so what they announce is heard. */
const LIVE = '[aria-live], [role="status"], [role="alert"], [role="log"]';

/**
 * While `keep` is in `root`, hides the rest of `root` from assistive
 * technology with aria-hidden, as Radix does for `document.body`, which in a
 * shadow root hides only the host's neighbours. As Radix does, it keeps
 * `keep` and the root's live regions exposed, with the elements around them,
 * and hides what is beside them. It gives back what it hid when `keep` goes.
 * An element hidden already stays hidden.
 */
export function useHideOthers(root: ShadowRoot | null, keep: Element | null): void {
    useEffect(() => {
        if (!root || !keep) {
            return;
        }

        const kept = new Set<Element>([keep, ...root.querySelectorAll(LIVE)]);
        // The elements that hold one kept: their own children are walked, not hidden whole.
        const around = new Set<Node>();

        for (const node of kept) {
            for (let parent = node.parentNode; parent && parent !== root; parent = parent.parentNode) {
                around.add(parent);
            }
        }

        const hidden: Element[] = [];
        const walk = (parent: ParentNode) => {
            for (const child of parent.children) {
                if (kept.has(child)) {
                    continue;
                }

                if (around.has(child)) {
                    walk(child);
                } else if (child.getAttribute('aria-hidden') === null) {
                    child.setAttribute('aria-hidden', 'true');
                    hidden.push(child);
                }
            }
        };

        walk(root);

        return () => {
            for (const child of hidden) {
                child.removeAttribute('aria-hidden');
            }
        };
    }, [root, keep]);
}
