import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';

import { cn } from '../../lib/utils';
import { ProgressBar } from './tutorial';

/** A heading of the page, for the "On this page" list. */
export type TocEntry = {
    /** The heading's id, which the entry links to. */
    id: string;
    /** The heading as plain text. */
    title: string;
    /** 2 for an h2, 3 for an h3, which is drawn indented. */
    level: number;
    /** On a tutorial, the step an h2 is, from its number. */
    step?: number;
};

export type OnThisPageProps = {
    toc: TocEntry[];
    /** A tutorial's finished steps, or null on any other page. */
    done?: string[] | null;
};

/**
 * The "On this page" list, marking the section in view. On a tutorial, each
 * step shows its number, or a check when the reader marked it done, under a
 * bar of the steps done.
 */
export function OnThisPage({ toc, done = null }: OnThisPageProps) {
    const [active, setActive] = useState<string | null>(null);

    useEffect(() => {
        const update = () => {
            let current: string | null = toc[0]?.id ?? null;

            for (const entry of toc) {
                const el = document.getElementById(entry.id);

                if (el && el.getBoundingClientRect().top < 140) {
                    current = entry.id;
                }
            }

            setActive(current);
        };

        update();
        window.addEventListener('scroll', update, { passive: true });

        return () => window.removeEventListener('scroll', update);
    }, [toc]);

    if (toc.length === 0) {
        return null;
    }

    const steps = toc.filter((entry) => entry.step).length;

    return (
        <nav aria-label="On this page" className="text-sm">
            <h2 className="mb-3 font-mono text-[11px] tracking-wide text-slate-500 uppercase">
                On this page
            </h2>
            {done && steps > 0 && (
                <ProgressBar
                    done={toc.filter((e) => e.step && done.includes(e.id)).length}
                    total={steps}
                />
            )}
            <ul className="flex flex-col gap-2.5">
                {toc.map((entry) => {
                    const finished = !!done?.includes(entry.id);

                    return (
                        <li key={entry.id} className={cn(entry.level === 3 && 'pl-3')}>
                            <a
                                href={`#${entry.id}`}
                                aria-current={active === entry.id ? 'location' : undefined}
                                className={cn(
                                    'leading-snug',
                                    entry.step && done ? 'flex items-start gap-2' : 'block',
                                    active === entry.id
                                        ? 'font-medium text-docs-accent'
                                        : 'text-docs-body hover:text-docs-ink',
                                )}
                            >
                                {entry.step && done ? (
                                    <>
                                        <span
                                            className={cn(
                                                'mt-px flex size-[18px] flex-none items-center justify-center rounded-full border font-mono text-[10px]',
                                                finished
                                                    ? 'border-docs-accent bg-docs-accent text-white'
                                                    : 'border-docs-ink/20 bg-white text-docs-ink',
                                            )}
                                        >
                                            {finished ? (
                                                <Check className="size-3" aria-label="Done" />
                                            ) : (
                                                entry.step
                                            )}
                                        </span>
                                        <span>{entry.title.replace(/^\d+\.\s+/, '')}</span>
                                    </>
                                ) : (
                                    entry.title
                                )}
                            </a>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
