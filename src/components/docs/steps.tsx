import { Children, isValidElement } from 'react';
import type { ReactNode } from 'react';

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
 */
export function Steps({ start = 1, children }: StepsProps) {
    const steps = Children.toArray(children).filter(isValidElement);

    return (
        <ol className="not-prose my-6 space-y-5">
            {steps.map((step, n) => (
                <li key={step.key ?? n} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3">
                    <span
                        aria-hidden="true"
                        className="mt-[3px] flex size-6 items-center justify-center rounded-full border border-docs-ink/20 bg-white font-mono text-[12px] text-docs-ink"
                    >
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
            <div className="text-[16px] leading-[1.7] text-docs-body [&_a]:font-medium [&_a]:text-docs-accent [&_code]:rounded-[2px] [&_code]:bg-[#f1f2f4] [&_code]:px-[2px] [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-docs-ink [&_p]:my-1 [&_strong]:font-semibold [&_strong]:text-docs-ink">
                {lead}
            </div>
            {Children.toArray(children).length > 0 && (
                <div className="docs-prose prose max-w-none [&>*:first-child]:mt-3 [&>*:last-child]:mb-0">
                    {children}
                </div>
            )}
        </div>
    );
}
