import { useId } from 'react';
import type { ReactNode, Ref } from 'react';

import { FOCUS, RADII, SPACE } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';

/**
 * The frame of a docs figure, such as a diagram or a titled code block: a
 * light box with a bracketed caption, `[ fig. … ]`, over its content. A
 * caption that starts with `fig` or `figure`, in any case, has no second
 * `fig.` put in front. The caption names the figure; without one, `label`
 * does.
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
    /** The figure's accessible name when it has no caption. */
    label: string;
    /** Show the caption as it is, without `fig.` in front. */
    plain?: boolean;
    /** Play the figure's scroll-in again: a small ↻ at the caption row's right, shown on hover. */
    onReplay?: () => void;
    figureRef?: Ref<HTMLElement>;
    children: ReactNode;
}) {
    const captionId = useId();

    return (
        <figure
            ref={figureRef}
            className={cn(
                // Each border sets its own style and width, not Tailwind's border, which reads --tw-border-style: a shadow root never sets it.
                'group/figure not-prose relative border-solid [border-width:1px] border-docs-line bg-docs-surface px-3 py-5 sm:px-6',
                RADII.box,
                SPACE.figure,
            )}
            aria-labelledby={caption !== null ? captionId : undefined}
            aria-label={caption === null ? label : undefined}
        >
            {caption !== null && (
                <figcaption id={captionId} className="mb-5 text-center font-mono text-[11px] text-slate-500">
                    [ {plain || /^fig(?:ure)?\b/i.test(caption) ? caption : `fig. ${caption}`} ]
                </figcaption>
            )}
            {onReplay && (
                <button
                    type="button"
                    onClick={onReplay}
                    aria-label="Play the figure again"
                    title="Play again"
                    className={cn(
                        'absolute top-3 right-3 z-10 flex size-6 items-center justify-center rounded-[2px] font-mono text-[13px] text-slate-500 opacity-0 transition-opacity group-hover/figure:opacity-100 hover:text-docs-accent focus-visible:opacity-100',
                        // It may sit over a terminal's bar, where the accent alone is under 3:1. The bar is positioned and
                        // later in the tree, so without z-10 it would paint over the control and take its clicks.
                        FOCUS.ring,
                    )}
                >
                    ↻
                </button>
            )}
            {children}
        </figure>
    );
}
