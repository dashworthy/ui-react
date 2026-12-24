import { createContext, useCallback, useState } from 'react';
import type { Ref, RefCallback } from 'react';

/**
 * Whether the Radix Dialog root above a content is modal, as Dialog and Sheet
 * say for theirs. A content under no root of theirs takes Radix's own
 * default: modal.
 */
export const DialogModalContext = createContext(true);

/** Radix's event for a press outside a dialog: its originalEvent is the pointerdown. */
type PressOutside = CustomEvent<{ originalEvent: PointerEvent }>;

/** Sets `ref` to `node`, and gives back what sets it back. */
function setRef<T>(ref: Ref<T> | undefined, node: T): () => void {
    if (typeof ref === 'function') {
        const cleanup = ref(node);

        return typeof cleanup === 'function' ? cleanup : () => ref(null);
    }

    if (ref) {
        ref.current = node;

        return () => {
            ref.current = null;
        };
    }

    return () => {};
}

/**
 * Keeps a modal dialog open when a press that began as it faded out opens it
 * again.
 *
 * Radix holds a press outside a dialog until the click that ends the press,
 * then closes the dialog. Its content stays mounted while it animates out,
 * still listening. The page under a modal dialog takes no press while it is
 * open, but takes them again as it fades out: a press on what opens the
 * dialog, its trigger or a button beside it, opens it again with its click,
 * and Radix then closed it at once, for a press outside the closing dialog.
 * So a modal dialog takes a press outside it as one only when the press began
 * while it was open. A press that began while it was closing still reaches
 * the host's `onPointerDownOutside` and `onInteractOutside`, prevented.
 *
 * A non-modal dialog's page takes presses while it is open too, and Radix
 * already lets a press on its trigger through. There, a press elsewhere as
 * the dialog fades out counts as one: Radix then leaves focus where the press
 * put it as the content unmounts, rather than giving it back to the trigger.
 * So a non-modal dialog is left as Radix has it.
 *
 * Returns the content's ref, which sets `ref` too, and its
 * `onPointerDownOutside`, which calls the host's.
 */
export function useClosingPressGuard<T extends HTMLElement>(
    modal: boolean,
    ref: Ref<T> | undefined,
    onPointerDownOutside: ((event: PressOutside) => void) | undefined,
): { ref: RefCallback<T>; onPointerDownOutside: (event: PressOutside) => void } {
    // The presses that began while the content was not open.
    const [begunClosed] = useState(() => new WeakSet<Event>());

    const contentRef = useCallback(
        (node: T | null) => {
            if (node === null) {
                return;
            }

            const unset = setRef(ref, node);

            if (!modal) {
                return unset;
            }

            const document = node.ownerDocument;
            // As the press goes down to its target, before Radix hears it come back up to the document.
            const note = (event: PointerEvent) => {
                if (node.getAttribute('data-state') !== 'open') {
                    begunClosed.add(event);
                }
            };

            document.addEventListener('pointerdown', note, true);

            return () => {
                document.removeEventListener('pointerdown', note, true);
                unset();
            };
        },
        [modal, ref, begunClosed],
    );

    return {
        ref: contentRef,
        onPointerDownOutside: (event) => {
            if (begunClosed.has(event.detail.originalEvent)) {
                event.preventDefault();
            }

            onPointerDownOutside?.(event);
        },
    };
}
