/*
 * The docs components' design values that are not theme colours. Colours
 * the theme names (docs-ink, docs-accent, docs-surface, docs-line,
 * docs-body, docs-terminal) are used as classes; these are the rest. The
 * terminal's colours are in components/docs/terminal.tsx. FigureFrame and
 * TerminalWindow take their corners and space from here.
 */

/** Text and line colours outside the theme. */
export const COLOURS = {
    ink: '#0f1115',
    hairline: '#e6e8eb',
    muted: '#6b7280',
    faint: '#9ca3af',
    rose: '#e11d48',
    roseText: '#9f1239',
    roseWash: '#fff1f2',
    /** Green-700: 4.5:1 or more on the page, white and the surface, so it may be drawn as text. */
    green: '#15803d',
    loop: '#ea580c',
} as const;

/**
 * The focus of a docs control, on any surface: a 2px white ring at its edge,
 * inside a 2px solid docs-accent outline. On a light surface the outline
 * stands out, at 3:1 or more; on the dark terminal, where the accent is under
 * 3:1, the white ring does, and the accent is 3:1 or more on it. The outline
 * is solid in its own right, not only through Tailwind's @property default,
 * which a shadow root ignores.
 */
export const FOCUS = {
    ring: 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-docs-accent focus-visible:ring-2 focus-visible:ring-white',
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
