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
    green: '#16a34a',
    loop: '#ea580c',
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
