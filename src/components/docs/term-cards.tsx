import { ArrowRight } from 'lucide-react';
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { placeCard, samePage, termOf } from '../../lib/docs/term-cards';
import { FOCUS } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';
import { DocsLink } from './docs-router';

/*
 * Term cards: a word that the glossary defines is a link to the glossary,
 * drawn by <Term>. With a mouse, hovering it opens a card with the word, its
 * meaning and the page that explains it. Focus opens the card too, and the
 * card sits right after its term in the page, so Tab goes on from the term
 * into the card's links, and the card stays open while focus is in it. On a
 * touch screen, the first tap opens the card and a second tap follows the
 * link. Escape, a tap outside, following a link, or the term leaving the
 * page closes it.
 */

const OPEN_DELAY = 120;
const CLOSE_DELAY = 160;

/*
 * The card's borders set their own style and width, and its shadow is a box-shadow of its own: `border`, `border-t` and
 * shadow-[…] read variables that a shadow root never gets.
 */

/** A word of the glossary, for its term card. */
export type TermDefinition = {
    /** The word as the glossary writes it, such as `Recorded value`. */
    term: string;
    /** What the word means, as React content: a sentence, or paragraphs and lists. */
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

/** The glossary's own word of this name: not a name that every object has, such as `constructor`. */
function definitionOf(terms: Record<string, TermDefinition>, name: string): TermDefinition | undefined {
    return Object.hasOwn(terms, name) ? terms[name] : undefined;
}

/**
 * A word that the glossary defines, in bold: a link to the glossary, whose
 * card the <TermCards> around it opens. It is underlined with dots at all
 * times, as every link of the article is underlined. A word the glossary
 * does not have, or one outside <TermCards>, is bold only.
 */
export function Term({ name, children }: TermProps) {
    const glossary = useContext(TermsContext);
    const term = glossary ? definitionOf(glossary.terms, name) : undefined;

    if (!glossary || !term) {
        return <strong>{children}</strong>;
    }

    return (
        <DocsLink
            href={glossary.glossary}
            title={term.text ?? (typeof term.meaning === 'string' ? term.meaning : undefined)}
            className={cn(
                'docs-term font-semibold text-docs-ink underline decoration-slate-500 decoration-dotted underline-offset-[3px] hover:decoration-solid',
                FOCUS.ring,
            )}
            data-term={name}
        >
            <strong>{children}</strong>
        </DocsLink>
    );
}

/** The open card: its term's name, the term's link, and the element after the link that holds the card. */
type Open = { key: string; anchor: HTMLAnchorElement; host: HTMLElement };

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
    // Whether the last press was on the open term or in its card, as the article saw it: a listener inside the root sees
    // where a press was, where one on document, outside a closed shadow root, sees only the host.
    const pressedOpen = useRef(false);
    // The open card as the event listeners see it, set as soon as it opens or closes.
    const current = useRef<Open | null>(null);
    const cardId = useId();
    const context = useMemo(() => ({ terms, glossary }), [terms, glossary]);

    const later = useCallback((run: () => void, delay: number) => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(run, delay);
    }, []);

    const hide = useCallback(() => {
        window.clearTimeout(timer.current);
        current.current = null;
        setOpen(null);
        setPlace(null);
    }, []);

    const show = useCallback(
        (anchor: HTMLAnchorElement) => {
            const key = anchor.dataset.term ?? '';

            if (!definitionOf(terms, key)) {
                return;
            }

            window.clearTimeout(timer.current);

            // The card shows the meaning: the native tooltip would repeat it.
            if (anchor.title) {
                anchor.dataset.meaning = anchor.title;
                anchor.removeAttribute('title');
            }

            if (current.current?.anchor === anchor) {
                return;
            }

            // The element that holds the card; it goes into the page right after the term.
            current.current = { key, anchor, host: document.createElement('span') };
            setOpen(current.current);
            setPlace(null);
        },
        [terms],
    );

    // Events on the article: hover, focus, and taps on a touch screen.
    useEffect(() => {
        const article = root.current;

        if (!article) {
            return;
        }

        /** Whether a node is the open term or in its card. */
        const ofOpen = (node: Node | null) =>
            node !== null && current.current !== null && (current.current.anchor.contains(node) || current.current.host.contains(node));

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
            pressedOpen.current = ofOpen(event.target as Node);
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

                return;
            }

            // Following a term, or a link of the card, closes the card.
            if (anchor || (ofOpen(event.target as Node) && (event.target as Element).closest('a'))) {
                hide();
            }
        };

        const onFocusIn = (event: FocusEvent) => {
            const anchor = termOf(event.target);

            if (anchor && !touched.current) {
                show(anchor);
            } else if (ofOpen(event.target as Node)) {
                window.clearTimeout(timer.current);
            }
        };

        // Focus that leaves the term and its card closes it; focus that moves between them keeps it.
        const onFocusOut = (event: FocusEvent) => {
            if (!touched.current && ofOpen(event.target as Node) && !ofOpen(event.relatedTarget as Node | null)) {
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

        // A term that had focus before the listeners were in, as when a reader tabs to it before the page hydrates, opens its card now.
        // The root node's focus, not the document's: in a shadow root, document.activeElement is the host.
        const focused = termOf((article.getRootNode() as Document | ShadowRoot).activeElement);

        if (focused && article.contains(focused)) {
            show(focused);
        }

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

    // Escape, a tap outside, or a new size closes the card. The term is described by the card, after what described it before.
    useEffect(() => {
        if (!open) {
            return;
        }

        const described = open.anchor.getAttribute('aria-describedby');

        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                // Focus in the card goes back to its term, as the card goes. The root node's focus: in a shadow root,
                // document.activeElement is the host.
                if (open.host.contains((open.anchor.getRootNode() as Document | ShadowRoot).activeElement)) {
                    open.anchor.focus();
                }

                hide();
            }
        };
        // On document, a press inside a shadow root has the host as its target, so the press's path says where it was.
        const onDown = (event: PointerEvent) => {
            const path = event.composedPath();
            const inside = pressedOpen.current || path.includes(open.host) || path.includes(open.anchor);

            pressedOpen.current = false;

            if (!inside) {
                hide();
            }
        };

        open.anchor.setAttribute('aria-describedby', described ? `${described} ${cardId}` : cardId);
        document.addEventListener('keydown', onKey);
        document.addEventListener('pointerdown', onDown);
        window.addEventListener('resize', hide);

        return () => {
            if (described === null) {
                open.anchor.removeAttribute('aria-describedby');
            } else {
                open.anchor.setAttribute('aria-describedby', described);
            }

            document.removeEventListener('keydown', onKey);
            document.removeEventListener('pointerdown', onDown);
            window.removeEventListener('resize', hide);
        };
    }, [open, hide, cardId]);

    // The card goes right after its term, so Tab goes from the term into the card. It leaves with the card.
    useLayoutEffect(() => {
        if (!open) {
            return;
        }

        open.anchor.after(open.host);

        return () => open.host.remove();
    }, [open]);

    // A term that has left the page, such as when the host's router draws another article, closes its card.
    useEffect(() => {
        if (open && !open.anchor.isConnected) {
            hide();
        }
    });

    useEffect(() => () => window.clearTimeout(timer.current), []);

    // Place the card once it has a size. Drawn at top 0 and left 0 first, it shows where those count from.
    useLayoutEffect(() => {
        if (!open || !card.current) {
            return;
        }

        const origin = card.current.getBoundingClientRect();

        setPlace(
            placeCard(
                open.anchor.getBoundingClientRect(),
                { width: card.current.offsetWidth, height: card.current.offsetHeight },
                { width: document.documentElement.clientWidth, height: window.innerHeight },
                { top: origin.top, left: origin.left },
            ),
        );
    }, [open]);

    const term = open ? definitionOf(terms, open.key) : undefined;
    const page = term?.page && !samePage(term.page.url) ? term.page : null;

    return (
        <TermsContext.Provider value={context}>
            <div ref={root} className="contents">
                {children}
            </div>
            {open &&
                term &&
                createPortal(
                    <div
                        ref={card}
                        id={cardId}
                        data-term-card=""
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
                        // The card is the docs' own, not the article's, though it sits in the article.
                        className="not-prose absolute z-50 block w-[320px] max-w-[calc(100vw-24px)] rounded-[2px] border-solid [border-width:1px] border-docs-line bg-white px-4 py-3.5 text-left font-sans font-normal whitespace-normal not-italic [box-shadow:0_12px_32px_-12px_rgba(10,37,64,0.28)] motion-safe:animate-in motion-safe:fade-in-0"
                    >
                        <p className="font-mono text-[11px] tracking-wide text-slate-500 uppercase">Term</p>
                        <p className="mt-1 font-docs-heading text-[18px] leading-tight font-medium tracking-[-0.01em] text-docs-ink">
                            {term.term}
                        </p>
                        <div className="mt-1.5 text-[14.5px] leading-[1.6] text-docs-body [&_code]:rounded-[2px] [&_code]:bg-[#f1f2f4] [&_code]:px-[2px] [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-docs-ink">
                            {term.meaning}
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 [border-top-style:solid] [border-top-width:1px] border-docs-line pt-2.5 text-[13px]">
                            {page && (
                                <DocsLink
                                    href={page.url}
                                    className={cn(
                                        'inline-flex items-center gap-1 rounded-[2px] font-medium text-docs-accent hover:underline',
                                        FOCUS.ring,
                                    )}
                                >
                                    {page.title}
                                    <ArrowRight className="size-3.5" aria-hidden="true" />
                                </DocsLink>
                            )}
                            <DocsLink
                                href={glossary}
                                className={cn('rounded-[2px] text-slate-500 hover:text-docs-ink hover:underline', FOCUS.ring)}
                            >
                                All terms
                            </DocsLink>
                        </div>
                    </div>,
                    open.host,
                )}
        </TermsContext.Provider>
    );
}
