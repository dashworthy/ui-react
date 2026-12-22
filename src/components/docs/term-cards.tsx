import { ArrowRight } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { placeCard, samePage, termOf } from '../../lib/docs/term-cards';
import { DocsLink } from './docs-router';

/*
 * Term cards: a word that the glossary defines is a link to the glossary,
 * drawn by <Term>. With a mouse, hovering it opens a card with the word, its
 * meaning and the page that explains it. Focus opens the card too. On a
 * touch screen, the first tap opens the card and a second tap follows the
 * link. Escape, or a tap outside, closes it.
 */

const CARD_ID = 'docs-term-card';
const OPEN_DELAY = 120;
const CLOSE_DELAY = 160;

/** A word of the glossary, for its term card. */
export type TermDefinition = {
    /** The word as the glossary writes it, such as `Recorded value`. */
    term: string;
    /** What the word means, as React content. */
    meaning: ReactNode;
    /**
     * The meaning as plain text, for the link's tooltip before the cards
     * load. Leave it out when the meaning is a string.
     */
    text?: string;
    /** The page that explains the word, or null for none. */
    page?: { title: string; url: string } | null;
};

export type TermCardsProps = {
    /** The glossary: each word, by the name a <Term> gives, such as `gate` or `recorded value`. */
    terms: Record<string, TermDefinition>;
    /** The address of the glossary, which each term links to. */
    glossary: string;
    /** The article, whose terms open cards. */
    children: ReactNode;
};

export type TermProps = {
    /** The word's name in the glossary, such as `gate`. */
    name: string;
    /** The word as the sentence writes it, such as `gates`. */
    children: ReactNode;
};

const TermsContext = createContext<Pick<TermCardsProps, 'terms' | 'glossary'> | null>(null);

/**
 * A word that the glossary defines, in bold: a link to the glossary, whose
 * card the <TermCards> around it opens. A word the glossary does not have,
 * or one outside <TermCards>, is bold only.
 */
export function Term({ name, children }: TermProps) {
    const glossary = useContext(TermsContext);
    const term = glossary?.terms[name];

    if (!glossary || !term) {
        return <strong>{children}</strong>;
    }

    return (
        <DocsLink
            href={glossary.glossary}
            title={term.text ?? (typeof term.meaning === 'string' ? term.meaning : undefined)}
            className="docs-term font-semibold text-docs-ink no-underline decoration-dotted decoration-slate-400 underline-offset-[3px] hover:underline"
            data-term={name}
        >
            <strong>{children}</strong>
        </DocsLink>
    );
}

type Open = { key: string; anchor: HTMLAnchorElement };

/**
 * Opens a card over each <Term> in its children: the article. Put it around
 * the article, with the glossary.
 */
export function TermCards({ terms, glossary, children }: TermCardsProps) {
    const [open, setOpen] = useState<Open | null>(null);
    const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
    const root = useRef<HTMLDivElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const timer = useRef<number | undefined>(undefined);
    const touched = useRef(false);
    const current = useRef<Open | null>(null);

    // The open card, for the event listeners, which are added once.
    useLayoutEffect(() => {
        current.current = open;
    }, [open]);

    const later = useCallback((run: () => void, delay: number) => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(run, delay);
    }, []);

    const show = useCallback(
        (anchor: HTMLAnchorElement) => {
            const key = anchor.dataset.term ?? '';

            if (!terms[key]) {
                return;
            }

            window.clearTimeout(timer.current);

            // The card shows the meaning: the native tooltip would repeat it.
            if (anchor.title) {
                anchor.dataset.meaning = anchor.title;
                anchor.removeAttribute('title');
            }

            setOpen((was) => (was?.anchor === anchor ? was : { key, anchor }));
        },
        [terms],
    );

    const hide = useCallback(() => {
        window.clearTimeout(timer.current);
        setOpen(null);
        setPlace(null);
    }, []);

    // Events on the article: hover, focus, and taps on a touch screen.
    useEffect(() => {
        const article = root.current;

        if (!article) {
            return;
        }

        const onOver = (event: PointerEvent) => {
            const anchor = termOf(event.target);

            if (anchor && event.pointerType !== 'touch') {
                later(() => show(anchor), OPEN_DELAY);
            }
        };

        const onOut = (event: PointerEvent) => {
            const anchor = termOf(event.target);

            if (
                anchor &&
                event.pointerType !== 'touch' &&
                !anchor.contains(event.relatedTarget as Node | null) &&
                !card.current?.contains(event.relatedTarget as Node | null)
            ) {
                later(hide, CLOSE_DELAY);
            }
        };

        const onDown = (event: PointerEvent) => {
            touched.current = event.pointerType === 'touch';
        };

        // A key press means the keyboard again, after a tap.
        const onKeyDown = () => {
            touched.current = false;
        };

        const onClick = (event: MouseEvent) => {
            const anchor = termOf(event.target);

            // The first tap on a touch screen opens the card; a second tap follows the link.
            if (anchor && touched.current && current.current?.anchor !== anchor) {
                event.preventDefault();
                show(anchor);
            }
        };

        const onFocusIn = (event: FocusEvent) => {
            const anchor = termOf(event.target);

            if (anchor && !touched.current) {
                show(anchor);
            }
        };

        const onFocusOut = (event: FocusEvent) => {
            if (termOf(event.target) && !touched.current) {
                later(hide, CLOSE_DELAY);
            }
        };

        article.addEventListener('pointerover', onOver);
        article.addEventListener('pointerout', onOut);
        article.addEventListener('pointerdown', onDown);
        article.addEventListener('click', onClick);
        article.addEventListener('focusin', onFocusIn);
        article.addEventListener('focusout', onFocusOut);
        document.addEventListener('keydown', onKeyDown);

        return () => {
            document.removeEventListener('keydown', onKeyDown);
            article.removeEventListener('pointerover', onOver);
            article.removeEventListener('pointerout', onOut);
            article.removeEventListener('pointerdown', onDown);
            article.removeEventListener('click', onClick);
            article.removeEventListener('focusin', onFocusIn);
            article.removeEventListener('focusout', onFocusOut);
        };
    }, [show, hide, later]);

    // Escape, a tap outside, or a new size closes the card.
    useEffect(() => {
        if (!open) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                hide();
            }
        };
        const onDown = (event: PointerEvent) => {
            const target = event.target as Node;

            if (!card.current?.contains(target) && !open.anchor.contains(target)) {
                hide();
            }
        };

        open.anchor.setAttribute('aria-describedby', CARD_ID);
        document.addEventListener('keydown', onKey);
        document.addEventListener('pointerdown', onDown);
        window.addEventListener('resize', hide);

        return () => {
            open.anchor.removeAttribute('aria-describedby');
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('pointerdown', onDown);
            window.removeEventListener('resize', hide);
        };
    }, [open, hide]);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    // Place the card once it has a size.
    useLayoutEffect(() => {
        if (!open || !card.current) {
            return;
        }

        const rect = open.anchor.getBoundingClientRect();
        const { top, left } = placeCard(
            rect,
            {
                width: card.current.offsetWidth,
                height: card.current.offsetHeight,
            },
            {
                width: document.documentElement.clientWidth,
                height: window.innerHeight,
                scrollX: window.scrollX,
                scrollY: window.scrollY,
            },
        );

        setPlace({ top, left });
    }, [open]);

    const term = open ? terms[open.key] : undefined;
    const page = term?.page && !samePage(term.page.url) ? term.page : null;

    return (
        <TermsContext.Provider value={{ terms, glossary }}>
            <div ref={root} className="contents">
                {children}
            </div>
            {open &&
                term &&
                createPortal(
                    <div
                        ref={card}
                        id={CARD_ID}
                        onPointerEnter={() => window.clearTimeout(timer.current)}
                        onPointerLeave={(event) => {
                            if (event.pointerType !== 'touch') {
                                later(hide, CLOSE_DELAY);
                            }
                        }}
                        style={{
                            top: place?.top ?? 0,
                            left: place?.left ?? 0,
                            visibility: place ? 'visible' : 'hidden',
                        }}
                        className="absolute z-50 w-[320px] max-w-[calc(100vw-24px)] rounded-[2px] border border-docs-line bg-white px-4 py-3.5 text-left font-sans shadow-[0_12px_32px_-12px_rgba(10,37,64,0.28)] motion-safe:animate-in motion-safe:fade-in-0"
                    >
                        <p className="font-mono text-[11px] tracking-wide text-slate-500 uppercase">Term</p>
                        <p className="mt-1 font-docs-heading text-[18px] leading-tight font-medium tracking-[-0.01em] text-docs-ink">
                            {term.term}
                        </p>
                        <p className="mt-1.5 text-[14.5px] leading-[1.6] text-docs-body [&_code]:rounded-[2px] [&_code]:bg-[#f1f2f4] [&_code]:px-[2px] [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-docs-ink">
                            {term.meaning}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-docs-line pt-2.5 text-[13px]">
                            {page && (
                                <DocsLink
                                    href={page.url}
                                    className="inline-flex items-center gap-1 font-medium text-docs-accent hover:underline"
                                >
                                    {page.title}
                                    <ArrowRight className="size-3.5" aria-hidden="true" />
                                </DocsLink>
                            )}
                            <DocsLink href={glossary} className="text-slate-500 hover:text-docs-ink hover:underline">
                                All terms
                            </DocsLink>
                        </div>
                    </div>,
                    document.body,
                )}
        </TermsContext.Provider>
    );
}
