/*
 * The docs components' design values that are not theme colours. Colours
 * the theme names (docs-ink, docs-accent, docs-surface, docs-line,
 * docs-body, docs-terminal) are used as classes; these are the rest. The
 * terminal's colours are in components/docs/terminal.tsx. FigureFrame and
 * TerminalWindow take their corners and space from here.
 */

/**
 * Text and line colours outside the theme. Each one's comment gives its
 * role, and the contrast test holds it to that role on white, the page and
 * the surface. A text colour, the default, reaches 4.5:1. A mark (`Mark:`),
 * such as a line or an icon that carries meaning, reaches 3:1 and is never
 * drawn as text. Decoration (`Decoration:`) carries no meaning. A wash
 * (`Wash:`) is a background, and the text colour it names reaches 4.5:1 on
 * it.
 */
export const COLOURS = {
    ink: '#0f1115',
    /** Decoration: a hairline rule or border, which carries no meaning. */
    hairline: '#e6e8eb',
    muted: '#6b7280',
    /** Mark: a quiet line or icon that carries meaning, at 3:1 or more; never text. */
    faint: '#848b95',
    /** Mark: an error's line, border or icon, at 3:1 or more; an error's text is `roseText`. */
    rose: '#e11d48',
    roseText: '#9f1239',
    /** Wash: an error's background, under `roseText`. */
    roseWash: '#fff1f2',
    /** Green-700: 4.5:1 or more on the page, white and the surface, so it may be drawn as text. */
    green: '#15803d',
    /** Orange-700: a loop's colour, 4.5:1 or more, so it may be drawn as text, such as a loop's label. */
    loop: '#c2410c',
} as const;

/**
 * The focus of a docs control, on any surface: a 2px white ring at its edge,
 * inside a 2px solid docs-accent outline. On a light surface the outline
 * stands out, at 3:1 or more; on the dark terminal, where the accent is under
 * 3:1, the white ring does, and the accent is 3:1 or more on it. Both draw in
 * a shadow root too. A stylesheet there does not register Tailwind's
 * @property rules, so a `--tw-*` variable has no value there. So the ring is
 * a box-shadow of its own, not ring-2, and the outline's width is set alone,
 * not with outline-2, whose outline-style is `var(--tw-outline-style)`.
 */
export const FOCUS = {
    ring: 'focus-visible:[outline-width:2px] focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-docs-accent focus-visible:[box-shadow:0_0_0_2px_#fff]',
} as const;

/** Corner radii: sharp boxes everywhere, rounder only for terminals. */
export const RADII = {
    box: 'rounded-[2px]',
    terminal: 'rounded-[3px]',
    panel: 'rounded-[6px]',
} as const;

/** The space around a block in an article, and inside a box. */
export const SPACE = {
    block: 'my-6',
    figure: 'my-8',
    box: 'px-4 py-3',
} as const;
