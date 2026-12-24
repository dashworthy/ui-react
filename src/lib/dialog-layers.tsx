import { useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Draws a modal dialog's overlay and content in one portal, in the order
 * they are given, so the overlay is always under the content.
 *
 * Radix's DialogPortal gives each of its children a portal of its own, which
 * mounts and unmounts with that child as it animates in and out. The overlay
 * fades out in 150 ms and the content in 200 ms, so a dialog opened again in
 * between, once its overlay was gone and while its content still faded,
 * mounted the overlay again in a new portal, after the content's. Both are
 * fixed at z-50, so the later one is drawn on top: the overlay covered the
 * dialog and took every press meant for it.
 *
 * This portal stays mounted for as long as the dialog's content is rendered,
 * open or not: it holds no element of its own, and draws nothing while the
 * overlay and the content, each kept by Radix's own Presence, are gone. As
 * either mounts again, React puts it in its place beside the other, so the
 * order holds whichever fades out first.
 *
 * Like Radix's, it draws into `container`, or the page's body once it has
 * mounted, so a page rendered on the server draws no dialog until it hydrates.
 */
export function DialogLayers({
    container,
    children,
}: {
    /** Where the dialog is drawn, such as the shadow root its trigger is in; the page's body by default. */
    container?: Element | DocumentFragment | null;
    children: ReactNode;
}) {
    const [mounted, setMounted] = useState(false);

    useLayoutEffect(() => setMounted(true), []);

    const target = container || (mounted ? globalThis.document?.body : undefined);

    return target ? createPortal(children, target) : null;
}
