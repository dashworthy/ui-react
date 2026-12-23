import { Children, Fragment, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';

export type StepsProps = {
    /** The first step's number. */
    start?: number;
    /** The steps: a <Step> each. */
    children: ReactNode;
};

export type StepProps = {
    /** What to do: the step's line of text. */
    lead: ReactNode;
    /** What goes under it, such as a code block or a terminal. It keeps the article's styles. */
    children?: ReactNode;
};

/**
 * The steps among `children`, each with a key of its own: those inside a
 * fragment count one by one, and what is not an element, such as a
 * condition that is false, is skipped.
 */
function stepsOf(children: ReactNode, prefix = ''): { key: string; step: ReactElement }[] {
    return Children.toArray(children).flatMap((child) => {
        if (!isValidElement(child)) {
            return [];
        }

        const key = `${prefix}${String(child.key)}`;

        if (child.type === Fragment) {
            return stepsOf((child.props as { children?: ReactNode }).children, `${key}/`);
        }

        return [{ key, step: child }];
    });
}

/**
 * Steps: a numbered list where each step may hold a command, a code block or
 * a terminal, kept inside the step.
 *
 * ```tsx
 * <Steps>
 *     <Step lead="Type the run id to confirm.">
 *         <CodeBlock … />
 *     </Step>
 * </Steps>
 * ```
 *
 * The list sits in the article, and a step's text and content keep the
 * article's styles: the list resets the article's numbers, margins and
 * indents with utilities, and only the number is `not-prose`. A screen
 * reader hears "Step 3" for the third step, from `start` on.
 */
export function Steps({ start = 1, children }: StepsProps) {
    return (
        // role="list": Safari leaves out the list role of a list drawn with no markers.
        <ol
            start={start}
            role="list"
            className="mt-6 mb-6 flex list-none flex-col gap-5 ps-0 [&>li]:mt-0 [&>li]:mb-0 [&>li]:ps-0"
        >
            {stepsOf(children).map(({ key, step }, n) => (
                <li key={key} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3">
                    {/* Its own border style and width: `border` reads a variable that a shadow root does not set. */}
                    <span className="not-prose mt-[3px] flex size-6 items-center justify-center rounded-full border-solid [border-width:1px] border-docs-ink/20 bg-white font-mono text-[12px] text-docs-ink">
                        <span className="sr-only">Step </span>
                        {start + n}
                    </span>
                    {step}
                </li>
            ))}
        </ol>
    );
}

/** One step of <Steps>: its text, and what goes under it. */
export function Step({ lead, children }: StepProps) {
    return (
        <div className="min-w-0">
            <div className="text-[16px] leading-[1.7] text-docs-body [&_p]:mt-1 [&_p]:mb-1">{lead}</div>
            {Children.toArray(children).length > 0 && (
                <div className="[&>*:first-child]:mt-3 [&>*:last-child]:mb-0">{children}</div>
            )}
        </div>
    );
}
