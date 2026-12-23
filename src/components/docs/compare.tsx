import { useId } from 'react';
import type { ReactNode } from 'react';

import { cn } from '../../lib/utils';
import { CodeBlock } from './code-block';

/** One side of a comparison: a block of code, and what it shows. */
export type CompareSide = {
    /** What the side shows, such as "Without --handoff"; "Wrong" or "Right" when left out. */
    title?: ReactNode;
    /** The file the code is from, such as `loom/flows/default.yaml`, over the code. */
    file?: string | null;
    /** The language, such as `yaml` or `text`. A console block draws as a terminal. */
    lang: string;
    code: string;
};

/**
 * Each side's mark, word and colour. The colours reach 4.5:1 on the page,
 * the surface and white; the mark is for the eye, and the word says which
 * side is which to a screen reader, before the side's title.
 */
const SIDES = {
    wrong: { mark: '✕', word: 'Wrong', className: 'text-rose-700' },
    right: { mark: '✓', word: 'Right', className: 'text-green-700' },
} as const;

/** One side: a figure named by its title, which says Wrong or Right first, then its code. */
function Side({ side, kind }: { side: CompareSide; kind: keyof typeof SIDES }) {
    const id = useId();
    const { mark, word, className } = SIDES[kind];
    const titled = side.title !== undefined && side.title !== null;

    return (
        <figure aria-labelledby={id} className="min-w-0">
            <figcaption
                id={id}
                className={cn('mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold', className)}
            >
                <span aria-hidden="true">{mark}</span>
                {titled ? (
                    <span>
                        <span className="sr-only">{word}: </span>
                        {side.title}
                    </span>
                ) : (
                    <span>{word}</span>
                )}
            </figcaption>
            <div className="[&>*]:my-0">
                <CodeBlock title={side.file ?? null} lang={side.lang} code={side.code} />
            </div>
        </figure>
    );
}

/**
 * Compare: the wrong way and the right way, side by side, or stacked on a
 * phone. Each side is a figure named "Wrong: …" or "Right: …", so a screen
 * reader hears which is which, not only a colour and a mark.
 */
export function Compare({
    wrong,
    right,
}: {
    wrong: CompareSide;
    right: CompareSide;
}) {
    return (
        <div className="not-prose my-6 grid gap-4 md:grid-cols-2">
            <Side side={wrong} kind="wrong" />
            <Side side={right} kind="right" />
        </div>
    );
}
