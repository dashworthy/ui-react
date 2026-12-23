import type { FocusEvent, KeyboardEvent } from 'react';
import { moveFocus } from '../docs/shadow-focus';
import type { FocusStep } from '../docs/shadow-focus';

/*
 * Keyboard focus for a Radix group of items (toggle chips, a menu's items)
 * inside a shadow root. Radix moves focus among the items, and into the group
 * when it is entered, by focusing each item in turn until
 * `document.activeElement` changes. In a shadow root that is the host
 * whatever has focus inside, so it never changes, and focus ends on the last
 * item. There, these move it instead, reading the root's own activeElement,
 * and keep Radix's handler from running. In the document they do nothing.
 * Internal: no entry exports them.
 */

/** The shadow root a node is in, or null in the document. */
export function shadowRootOf(node: Node | null | undefined): ShadowRoot | null {
    const root = node?.getRootNode();

    return typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : null;
}

/**
 * For a group's `onKeyDownCapture`: in a shadow root, a key in `steps` moves
 * focus among the items `selector` finds in the group, going round at the
 * ends with `wrap`, and Radix's own handler on the item is skipped.
 */
export function moveInShadow(
    event: KeyboardEvent<HTMLElement>,
    steps: Partial<Record<string, FocusStep>>,
    selector: string,
    wrap: boolean,
): void {
    const root = shadowRootOf(event.currentTarget);
    const step = steps[event.key];

    if (!root || !step) {
        return;
    }

    event.preventDefault();
    moveFocus([...event.currentTarget.querySelectorAll<HTMLElement>(selector)], root, step, wrap);
}

/**
 * For a group's `onFocus`: in a shadow root, when the group itself takes the
 * focus, Radix's entry is skipped and the focus goes to `target`'s answer,
 * if any.
 */
export function enterInShadow(event: FocusEvent<HTMLElement>, target: (group: HTMLElement) => HTMLElement | null): void {
    if (event.target !== event.currentTarget || !shadowRootOf(event.currentTarget)) {
        return;
    }

    event.preventDefault();
    target(event.currentTarget)?.focus();
}
