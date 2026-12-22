import type { ReactNode, Ref } from 'react';

/**
 * The frame of a docs figure, such as a diagram or a titled code block: a
 * light box with a bracketed caption, `[ fig. … ]`, over its content.
 */
export function FigureFrame({
    caption,
    label,
    plain = false,
    onReplay,
    figureRef,
    children,
}: {
    /** The caption, or null for none. */
    caption: string | null;
    /** The figure's accessible name. */
    label: string;
    /** Show the caption as it is, without `fig.` in front. */
    plain?: boolean;
    /** Play the figure's scroll-in again: a small ↻ at the caption row's right, shown on hover. */
    onReplay?: () => void;
    figureRef?: Ref<HTMLElement>;
    children: ReactNode;
}) {
    return (
        <figure
            ref={figureRef}
            className="group/figure not-prose relative my-8 rounded-[2px] border border-docs-line bg-docs-surface px-3 py-5 sm:px-6"
            aria-label={label}
        >
            {caption !== null && (
                <figcaption className="mb-5 text-center font-mono text-[11px] text-slate-500">
                    [ {plain || /^fig\b/.test(caption) ? caption : `fig. ${caption}`} ]
                </figcaption>
            )}
            {onReplay && (
                <button
                    type="button"
                    onClick={onReplay}
                    aria-label="Play the figure again"
                    title="Play again"
                    className="absolute top-3 right-3 flex size-6 items-center justify-center rounded-[2px] font-mono text-[13px] text-slate-400 opacity-0 transition-opacity group-hover/figure:opacity-100 hover:text-docs-accent focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-docs-accent"
                >
                    ↻
                </button>
            )}
            {children}
        </figure>
    );
}
