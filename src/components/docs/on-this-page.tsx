import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { followFragment } from '../../lib/docs/fragment';
import { FOCUS } from '../../lib/docs/tokens';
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

/** How far down the window a heading has to scroll to be the one in view, in px. */
const IN_VIEW = 140;

/**
 * Whether the page, or the element that scrolls the article, has scrolled to
 * its end, where a last section shorter than the window cannot bring its
 * heading up to the top. A page that does not scroll is at its start.
 */
function atEnd(scroller: Element | null): boolean {
    if (scroller) {
        return scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    }

    return window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
}

/**
 * The "On this page" list, marking the section in view: the last heading
 * scrolled up past the top, or the last heading once the page is at its
 * end. It follows the page's scroll and that of any element holding the
 * headings, measuring them at most once a frame. In a shadow root it finds
 * the headings there, follows a scroll there, and scrolls to the heading an
 * entry links to, which a browser looks for only outside the root. On a tutorial, each step
 * shows its number, or a check when the reader marked it done, under a bar
 * of the steps done. A step's link is named "1. Write the flow", with
 * ", done" after it once it is, so a screen reader hears the number with a
 * space and the check in words.
 */
export function OnThisPage({ toc, done = null }: OnThisPageProps) {
    const [active, setActive] = useState<string | null>(null);
    const nav = useRef<HTMLElement>(null);

    useEffect(() => {
        // The rail and its headings share a root: the document, or the shadow root a site holds its docs in.
        const root = nav.current?.getRootNode();
        const scope: Document | ShadowRoot = root instanceof ShadowRoot ? root : document;
        let frame = 0;
        // The element whose scroll moved the headings last, or null for the page.
        let scroller: Element | null = null;

        const update = () => {
            frame = 0;

            let current: string | null = toc[0]?.id ?? null;

            for (const entry of toc) {
                const el = scope.getElementById(entry.id);

                if (el && el.getBoundingClientRect().top < IN_VIEW) {
                    current = entry.id;
                }
            }

            if (toc.length > 0 && atEnd(scroller)) {
                current = toc[toc.length - 1].id;
            }

            setActive(current);
        };

        const schedule = (event: Event) => {
            // The element that scrolled, not a shadow host the event was retargeted to.
            const target = event.composedPath()[0] ?? event.target;

            if (target instanceof Element) {
                const first = toc[0] ? scope.getElementById(toc[0].id) : null;

                // Another element's scroll, such as a code block's or the rail's own, moves no heading.
                if (!first || !target.contains(first)) {
                    return;
                }

                scroller = target;
            } else {
                scroller = null;
            }

            if (frame === 0) {
                frame = requestAnimationFrame(update);
            }
        };

        update();
        // An element's scroll does not bubble, so the document catches it on the way down; the page's reaches the window.
        // A scroll is not composed either: one inside a shadow root reaches only that root.
        document.addEventListener('scroll', schedule, { capture: true, passive: true });
        if (scope !== document) {
            scope.addEventListener('scroll', schedule, { capture: true, passive: true });
        }
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule, { passive: true });

        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener('scroll', schedule, { capture: true });
            scope.removeEventListener('scroll', schedule, { capture: true });
            window.removeEventListener('scroll', schedule);
            window.removeEventListener('resize', schedule);
        };
    }, [toc]);

    if (toc.length === 0) {
        return null;
    }

    const steps = toc.filter((entry) => entry.step).length;

    return (
        <nav ref={nav} aria-label="On this page" className="not-prose text-sm">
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
                    const step = entry.step && done ? entry.step : null;
                    const title = step ? entry.title.replace(/^\d+\.\s+/, '') : entry.title;

                    return (
                        <li key={entry.id} className={cn(entry.level === 3 && 'pl-3')}>
                            <a
                                href={`#${entry.id}`}
                                // In a shadow root, where the browser does not look for the heading, it scrolls to it itself.
                                onClick={followFragment}
                                aria-current={active === entry.id ? 'location' : undefined}
                                aria-label={step ? `${step}. ${title}${finished ? ', done' : ''}` : undefined}
                                className={cn(
                                    'leading-snug',
                                    FOCUS.ring,
                                    step ? 'flex items-start gap-2' : 'block',
                                    active === entry.id
                                        ? 'font-medium text-docs-accent'
                                        : 'text-docs-body hover:text-docs-ink',
                                )}
                            >
                                {step ? (
                                    <>
                                        <span
                                            aria-hidden="true"
                                            className={cn(
                                                'mt-px flex size-[18px] flex-none items-center justify-center rounded-full border-solid [border-width:1px] font-mono text-[10px]',
                                                finished
                                                    ? 'border-docs-accent bg-docs-accent text-white'
                                                    : 'border-docs-ink/20 bg-white text-docs-ink',
                                            )}
                                        >
                                            {finished ? <Check className="size-3" /> : step}
                                        </span>
                                        <span>{title}</span>
                                    </>
                                ) : (
                                    title
                                )}
                            </a>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
