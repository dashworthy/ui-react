import type { ReactNode } from 'react';

import { COLOURS } from '../../lib/docs/tokens';
import { CodeBlock } from './code-block';

/** One side of a comparison: a block of code, and what it shows. */
export type CompareSide = {
    /** What the side shows, such as "Without --handoff"; "Wrong" or "Right" when left out. */
    title?: ReactNode;
    /** The language, such as `yaml` or `text`. A console block draws as a terminal. */
    lang: string;
    code: string;
};

/** Compare: the wrong way and the right way, side by side, or stacked on a phone. */
export function Compare({
    wrong,
    right,
}: {
    wrong: CompareSide;
    right: CompareSide;
}) {
    const side = (data: CompareSide, isRight: boolean) => (
        <div className="min-w-0">
            <p
                className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold"
                style={{ color: isRight ? COLOURS.green : COLOURS.rose }}
            >
                <span aria-hidden="true">{isRight ? '✓' : '✕'}</span>
                {data.title ?? (isRight ? 'Right' : 'Wrong')}
            </p>
            <div className="[&>*]:my-0">
                <CodeBlock lang={data.lang} code={data.code} />
            </div>
        </div>
    );

    return (
        <div className="not-prose my-6 grid gap-4 md:grid-cols-2">
            {side(wrong, false)}
            {side(right, true)}
        </div>
    );
}
