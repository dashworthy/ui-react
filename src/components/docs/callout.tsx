import type { ReactNode } from 'react';

import { cn } from '../../lib/utils';

/** Each callout is a sharp white box with a hairline, a small square marker and a mono label. */
const variants = {
    note: { label: 'Note', marker: 'bg-docs-accent', box: 'border-docs-line' },
    tip: { label: 'Tip', marker: 'bg-docs-accent', box: 'border-docs-line' },
    warning: {
        label: 'Warning',
        // 3:1 on every docs background, as the marker tells a warning from a note.
        marker: 'bg-amber-600',
        box: 'border-amber-300',
    },
} as const;

/** What a callout is: a note, a tip, or a warning of something that will cause a problem. */
export type CalloutVariant = keyof typeof variants;

export type CalloutProps = {
    variant: CalloutVariant;
    /** The callout's text: a sentence, paragraphs, or a list. */
    children: ReactNode;
};

/**
 * A note, tip or warning set off from the article. It sits in the article's
 * `prose docs-prose`, so a list or a link in it takes the article's styles.
 * Its label is the callout's own, so it is `not-prose`.
 */
export function Callout({ variant, children }: CalloutProps) {
    const { label, marker, box } = variants[variant];

    return (
        <div
            role="note"
            className={cn(
                // Its own border style and width: `border` reads a variable that a shadow root does not set.
                'my-7 flex flex-col gap-2 rounded-[2px] border-solid [border-width:1px] bg-white px-5 py-4 text-docs-ink',
                box,
            )}
        >
            <span className="not-prose flex items-center gap-2 font-mono text-[11px] tracking-wide text-slate-500 uppercase">
                <span aria-hidden="true" className={cn('size-2', marker)} />
                {label}
            </span>
            <div className="min-w-0 text-[15px] leading-[1.65] [&_code]:rounded-[2px] [&_code]:bg-docs-surface [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em] [&_p]:m-0 [&_p+p]:mt-3">
                {children}
            </div>
        </div>
    );
}
