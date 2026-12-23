/*
 * The classes of the grid's quick search, quick filter and row menu.
 * Internal: no entry exports them.
 *
 * Each draws in a shadow root too. A stylesheet there registers none of
 * Tailwind's @property rules, so a --tw-* variable with no fallback has no
 * value, and a utility that reads one draws nothing: a ring, a shadow, a
 * border with no style of its own, outline-2 without outline-solid, a
 * one-axis translate. So borders, outlines and shadows here set each
 * property alone (`border-solid [border-width:1px]`, `[box-shadow:…]`).
 */

/**
 * The focus of a control on the toolbar or a row: a 2px solid outline in the
 * text colour, at 3:1 or more on the page, the toolbar and a striped row, in
 * light and dark.
 */
export const CONTROL_FOCUS =
    'outline-none focus-visible:outline-solid focus-visible:[outline-width:2px] focus-visible:outline-offset-2 focus-visible:outline-foreground';
