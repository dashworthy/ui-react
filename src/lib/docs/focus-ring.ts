/*
 * The docs' focus ring: one solid 2px ring in the accent, the same on every
 * docs part. The accent reaches 3:1 on the page, the surface and white, but
 * not on the terminal (2.95:1) or its bar (2.74:1), where docs-ink is darker
 * still; so a control on a terminal turns white while it has focus, and the
 * ring sits inside it, on the white.
 */

/** The ring of a control on a light background: outside it, on the page, the surface or white. */
export const FOCUS_RING =
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-docs-accent';

/** The ring of a control on a terminal: the control turns white, and the ring sits inside it. */
export const FOCUS_RING_ON_DARK =
    'focus-visible:bg-white! focus-visible:text-docs-ink! focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-docs-accent';

/** The ring of a dark block whose tab panel has focus: round the block, outside it, on the page. */
export const PANEL_FOCUS_RING =
    'has-[[role=tabpanel]:focus-visible]:outline-2 has-[[role=tabpanel]:focus-visible]:outline-offset-2 has-[[role=tabpanel]:focus-visible]:outline-solid has-[[role=tabpanel]:focus-visible]:outline-docs-accent';
