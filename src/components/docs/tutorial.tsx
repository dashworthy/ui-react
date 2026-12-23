import { Check, Circle, ExternalLink, Pencil } from 'lucide-react';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

import { FOCUS_OUTLINE } from '../../lib/docs/focus';
import { useProgress } from '../../lib/docs/tutorial';
import { cn } from '../../lib/utils';

export * from '../../lib/docs/tutorial';

/*
 * The tutorial frame. A tutorial page heads each of its steps with a
 * StepHeading, such as step 2, "Write the workers", inside a
 * TutorialProvider. The reader marks a step done; the page keeps the
 * finished steps in localStorage, and the "On this page" rail shows them.
 *
 * In an article, the parts these draw for themselves, such as labels, the
 * bar and the footer, are not-prose. What the page gives them, such as a
 * step's heading or what the reader needs, keeps the article's styles.
 */


/** The tutorial a page is, for its step headings: where its progress is kept. */
const TutorialContext = createContext<string | null>(null);

export type TutorialProviderProps = {
    /** Where the page keeps its finished steps, such as `progressKey(version, page)`, or null on a page that is not a tutorial. */
    storageKey: string | null;
    children: ReactNode;
};

export function TutorialProvider({ storageKey, children }: TutorialProviderProps) {
    return (
        <TutorialContext.Provider value={storageKey}>
            {children}
        </TutorialContext.Provider>
    );
}

export type StepHeadingProps = {
    /** The heading's id, which the "On this page" rail links to and the progress keeps. */
    id: string;
    number: number;
    total: number;
    /** The heading, without its number. */
    children: ReactNode;
};

/**
 * A step's heading: "Step 2 of 5" over it, and a button to mark it done. The
 * button's name stays "Mark as done, step 2" whether it is pressed or not, so
 * a screen reader hears its state once, from aria-pressed.
 */
export function StepHeading({ id, number, total, children }: StepHeadingProps) {
    const key = useContext(TutorialContext);
    const [done, mark] = useProgress(key);
    const finished = done.includes(id);

    return (
        <div className="mt-14 first:mt-0">
            <div className="not-prose flex items-center gap-3">
                <span className="font-mono text-xs tracking-wide text-slate-500 uppercase">
                    Step {number} of {total}
                </span>
                {key && (
                    <button
                        type="button"
                        aria-pressed={finished}
                        aria-label={`Mark as done, step ${number}`}
                        onClick={() => mark(id, !finished)}
                        className={cn(
                            'ml-auto inline-flex h-7 items-center gap-1.5 rounded-[2px] border px-2.5 text-[12.5px] font-medium transition-colors',
                            FOCUS_OUTLINE,
                            'focus-visible:outline-offset-2',
                            finished
                                ? 'border-[#16a34a]/30 bg-[#f0fdf4] text-[#15803d]'
                                : 'border-docs-line bg-white text-slate-600 hover:border-docs-ink/40 hover:text-docs-ink',
                        )}
                    >
                        {finished ? (
                            <Check aria-hidden="true" className="size-3.5" />
                        ) : (
                            <Circle aria-hidden="true" className="size-3.5" />
                        )}
                        {finished ? 'Done' : 'Mark as done'}
                    </button>
                )}
            </div>
            <h2 id={id} className="mt-2!">
                {children}
            </h2>
        </div>
    );
}

export type TutorialIntroProps = {
    /** What the reader needs before they start, one item each. */
    needs?: ReactNode[];
    /** What the reader makes by the end. */
    makes?: ReactNode;
};

/**
 * What a tutorial needs and what the reader makes, under its lead. In an
 * article, its labels are not-prose and its list resets the article's
 * bullets, indent and margins, while each item keeps the article's styles
 * for its links and code.
 */
export function TutorialIntro({ needs = [], makes }: TutorialIntroProps) {
    if (needs.length === 0 && !makes) {
        return null;
    }

    const code =
        '[&_code]:rounded-[2px] [&_code]:bg-[#f1f2f4] [&_code]:px-[2px] [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-docs-ink';

    return (
        <div className="mt-7 grid gap-px overflow-hidden rounded-[2px] border border-docs-line bg-docs-line sm:grid-cols-2">
            {needs.length > 0 && (
                <div className="bg-white px-5 py-4">
                    <p className="not-prose font-mono text-[11px] tracking-wide text-slate-500 uppercase">
                        You need
                    </p>
                    <ul className="mt-2 mb-0 flex list-none flex-col gap-1 ps-0">
                        {needs.map((need, index) => (
                            <li
                                key={index}
                                className={cn(
                                    'mt-0 mb-0 flex gap-2 ps-0 text-[15px] leading-[1.55] text-docs-body',
                                    code,
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    className="mt-[9px] size-1.5 flex-none bg-docs-accent"
                                />
                                <span>{need}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {makes && (
                <div
                    className={cn(
                        'bg-white px-5 py-4',
                        needs.length === 0 && 'sm:col-span-2',
                    )}
                >
                    <p className="not-prose font-mono text-[11px] tracking-wide text-slate-500 uppercase">
                        You will make
                    </p>
                    <p
                        className={cn(
                            'mt-2 mb-0 text-[15px] leading-[1.55] text-docs-body',
                            code,
                        )}
                    >
                        {makes}
                    </p>
                </div>
            )}
        </div>
    );
}

export type ProgressBarProps = { done: number; total: number };

/**
 * The bar of finished steps over the rail. A count past the total, such as
 * one that still holds a renamed step's id, shows as all done.
 */
export function ProgressBar({ done, total }: ProgressBarProps) {
    const finished = Math.max(0, Math.min(done, total));
    const share = total === 0 ? 0 : finished / total;

    return (
        <div className="not-prose mb-4">
            <div
                role="progressbar"
                aria-label="Steps done"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={finished}
                className="h-1 overflow-hidden rounded-full bg-docs-line"
            >
                <div
                    className="h-full bg-docs-accent transition-[width] duration-300"
                    style={{ width: `${share * 100}%` }}
                />
            </div>
            <p className="mt-1.5 text-[12px] text-slate-500">
                {finished} of {total} steps done
            </p>
        </div>
    );
}

export type PageFooterProps = {
    /** Where a reader edits the page, such as its file in the repository. */
    editUrl?: string | null;
    /** Where a reader reports a problem with the page, such as a new-issue page. */
    issueUrl?: string | null;
};

/** Links under a page: where to edit it, and where to report a problem. */
export function PageFooter({ editUrl = null, issueUrl = null }: PageFooterProps) {
    if (!editUrl && !issueUrl) {
        return null;
    }

    return (
        <div className="not-prose mt-14 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13.5px]">
            {issueUrl && (
                <a
                    href={issueUrl}
                    className={cn('inline-flex items-center gap-1.5 text-slate-600 hover:text-docs-ink focus-visible:outline-offset-2', FOCUS_OUTLINE)}
                >
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                    Something wrong or missing? Report it
                </a>
            )}
            {editUrl && (
                <a
                    href={editUrl}
                    className={cn('inline-flex items-center gap-1.5 text-slate-600 hover:text-docs-ink focus-visible:outline-offset-2', FOCUS_OUTLINE)}
                >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    Edit this page
                </a>
            )}
        </div>
    );
}
