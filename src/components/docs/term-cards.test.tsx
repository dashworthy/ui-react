import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { stylesheetFor, winner } from '../../lib/docs/cascade';
import { serverThenHydrate } from '../../lib/docs/server-render';
import { below, docsColor, focusRingFaults } from '../../test-contrast';
import { inShadow } from '../../test-shadow';
import { DocsRouterProvider } from './docs-router';
import type { DocsLinkProps } from './docs-router';
import { Term, TermCards } from './term-cards';
import type { TermDefinition } from './term-cards';

const GLOSSARY = '/docs/0.x/getting-started#words-youll-see';

const terms: Record<string, TermDefinition> = {
    gate: {
        term: 'Gate',
        meaning: 'A stop where a person approves or rejects.',
        // A path: #4's router hands the host only a page of this site, and reads any URL with an origin as another site's.
        page: { title: 'Gates', url: '/docs/0.x/gates' },
    },
    'recorded value': {
        term: 'Recorded value',
        meaning: (
            <>
                A typed value that a stage records, kept as <code>&lt;stage&gt;.&lt;name&gt;</code>.
            </>
        ),
        text: 'A typed value that a stage records, kept as <stage>.<name>.',
        page: null,
    },
};

/** How many times the host drew a term's link, to see when the terms draw again. */
let termDraws = 0;

/** Links drawn by a host's router, to see that the term and the card use it. */
function HostLink({ href, children, ...props }: DocsLinkProps) {
    if ('data-term' in props) {
        termDraws++;
    }

    return (
        <a {...props} href={href} data-router="host">
            {children}
        </a>
    );
}

function Page({ glossary = terms, article }: { glossary?: Record<string, TermDefinition>; article?: ReactNode }) {
    return (
        <DocsRouterProvider Link={HostLink}>
            <TermCards terms={glossary} glossary={GLOSSARY}>
                {article ?? (
                    <article className="prose docs-prose">
                        <p>
                            A <Term name="gate">gate</Term> stops a run. A stage keeps a{' '}
                            <Term name="recorded value">recorded value</Term>, not a <Term name="pony">pony</Term>.
                        </p>
                    </article>
                )}
            </TermCards>
        </DocsRouterProvider>
    );
}

const term = (name: string) => screen.getByRole('link', { name });

/** The card a term opened: the element that the term's aria-describedby names last. */
const cardOf = (name: string) => {
    const id = term(name).getAttribute('aria-describedby')?.split(' ').pop();

    return id ? document.getElementById(id) : null;
};

describe('Term', () => {
    it('draws the link the cards open on, through the host', () => {
        render(<Page />);

        const gate = term('gate');

        expect(gate).toHaveAttribute('href', GLOSSARY);
        expect(gate).toHaveAttribute('data-term', 'gate');
        expect(gate).toHaveAttribute('data-router', 'host');
        expect(gate).toHaveAttribute('title', 'A stop where a person approves or rejects.');
        expect(gate).toHaveClass('docs-term');
        expect(gate.firstElementChild?.tagName).toBe('STRONG');
        expect(term('recorded value')).toHaveAttribute('title', 'A typed value that a stage records, kept as <stage>.<name>.');
    });

    it('is bold only for a word the glossary does not have, or outside the cards', () => {
        render(<Page />);

        expect(screen.queryByRole('link', { name: 'pony' })).toBeNull();
        expect(screen.getByText('pony').tagName).toBe('STRONG');

        const html = renderToString(<Term name="gate">gate</Term>);

        expect(html).toBe('<strong>gate</strong>');
    });

    it('is bold only for a name that every object has, such as constructor, which the glossary does not', () => {
        render(
            <Page
                article={
                    <p>
                        The <Term name="constructor">constructor</Term> and <Term name="toString">toString</Term>.
                    </p>
                }
            />,
        );

        expect(screen.queryAllByRole('link')).toEqual([]);
        expect(screen.getByText('constructor').tagName).toBe('STRONG');
    });

    it('is underlined at all times in an article, with dots, as every link of the article is underlined', async () => {
        const { container } = render(<Page />);
        const sheet = await stylesheetFor(container);
        const gate = term('gate');

        expect(winner(gate, ['text-decoration-line', 'text-decoration'], sheet)?.value).toBe('underline');
        expect(winner(gate, ['text-decoration-style'], sheet)?.value).toBe('dotted');
        expect(winner(gate, ['text-decoration-color'], sheet)?.value).toBe('var(--color-slate-500)');
    });
});

describe('TermCards', () => {
    it('opens the card on focus, with the meaning and the page, and closes on Escape', () => {
        render(<Page />);

        act(() => term('gate').focus());

        const card = cardOf('gate');

        expect(card).toHaveTextContent('Gate');
        expect(card).toHaveTextContent('A stop where a person approves or rejects.');
        expect(card?.querySelector('a[href="/docs/0.x/gates"]')).toHaveAttribute('data-router', 'host');
        expect(card?.querySelector(`a[href="${GLOSSARY}"]`)).toHaveTextContent('All terms');
        // The card shows the meaning, so the native tooltip goes.
        expect(term('gate')).not.toHaveAttribute('title');

        fireEvent.keyDown(document, { key: 'Escape' });

        expect(card).not.toBeInTheDocument();
        expect(term('gate')).not.toHaveAttribute('aria-describedby');
    });

    it('opens the card of a term that had focus before the cards were ready, as when a reader tabs to it before the page hydrates', async () => {
        // The server's HTML is in the page, and has focus, before React hydrates it and the cards listen for focus.
        const container = document.createElement('div');

        container.innerHTML = renderToString(<Page />);
        document.body.append(container);
        container.querySelector<HTMLAnchorElement>('a[data-term="gate"]')!.focus();

        let root: Root | undefined;

        await act(async () => {
            root = hydrateRoot(container, <Page />);
        });

        expect(term('gate')).toHaveFocus();
        expect(cardOf('gate')).toHaveTextContent('A stop where a person approves or rejects.');

        act(() => root!.unmount());
        container.remove();
    });

    it('shows a meaning with code, and no page link for a term with no page', () => {
        render(<Page />);

        act(() => term('recorded value').focus());

        const card = cardOf('recorded value')!;

        expect(card.querySelector('code')).toHaveTextContent('<stage>.<name>');
        expect([...card.querySelectorAll('a')].map((link) => link.textContent)).toEqual(['All terms']);
    });

    it('puts the card right after its term, so Tab goes from the term into the card, and keeps it open there', async () => {
        render(<Page />);

        await userEvent.tab();

        const card = cardOf('gate');

        expect(term('gate')).toHaveFocus();
        expect(card).not.toBeNull();

        await userEvent.tab();

        expect(screen.getByRole('link', { name: 'Gates' })).toHaveFocus();

        // Longer than a card waits before it closes.
        await act(() => new Promise((done) => setTimeout(done, 400)));

        expect(card).toBeInTheDocument();

        await userEvent.tab();

        expect(screen.getByRole('link', { name: 'All terms' })).toHaveFocus();

        // Escape in the card closes it and gives focus back to the term.
        await userEvent.keyboard('{Escape}');

        expect(card).not.toBeInTheDocument();
        expect(term('gate')).toHaveFocus();
    });

    it('closes the card when focus leaves it', async () => {
        render(<Page />);

        await userEvent.tab();

        const first = cardOf('gate');

        await userEvent.tab();
        await userEvent.tab();

        expect(screen.getByRole('link', { name: 'All terms' })).toHaveFocus();

        // From All terms to the next term, whose card opens instead.
        await userEvent.tab();

        expect(term('recorded value')).toHaveFocus();
        expect(cardOf('recorded value')).toHaveTextContent('Recorded value');
        expect(first).not.toBeInTheDocument();
        expect(screen.getAllByRole('link', { name: 'All terms' })).toHaveLength(1);
    });

    it('closes the card when its term leaves the page, as when the router draws another article', () => {
        const { rerender } = render(<Page />);

        act(() => term('gate').focus());

        const card = cardOf('gate');

        expect(card).not.toBeNull();

        rerender(<Page article={<p>Another page.</p>} />);

        expect(card).not.toBeInTheDocument();
    });

    it('closes the card when a link of the card is followed', () => {
        render(<Page />);

        act(() => term('gate').focus());

        const card = cardOf('gate');
        const follow = (event: Event) => event.preventDefault();

        document.addEventListener('click', follow);
        act(() => {
            screen.getByRole('link', { name: 'All terms' }).click();
        });
        document.removeEventListener('click', follow);

        expect(card).not.toBeNull();
        expect(card).not.toBeInTheDocument();
    });

    it('adds the card to what describes the term, and gives that back when the card closes', () => {
        render(
            <Page
                article={
                    <p>
                        <span id="note">A note.</span>{' '}
                        <Term name="gate">gate</Term>
                    </p>
                }
            />,
        );

        term('gate').setAttribute('aria-describedby', 'note');
        act(() => term('gate').focus());

        expect(term('gate').getAttribute('aria-describedby')).toMatch(/^note \S+$/);
        expect(cardOf('gate')).toHaveTextContent('Gate');

        fireEvent.keyDown(document, { key: 'Escape' });

        expect(term('gate')).toHaveAttribute('aria-describedby', 'note');
    });

    it('gives each set of cards an id of its own', () => {
        render(
            <>
                <Page />
                <Page />
            </>,
        );

        const [first, second] = screen.getAllByRole('link', { name: 'gate' });

        act(() => first!.focus());

        const id = first!.getAttribute('aria-describedby');

        act(() => second!.focus());

        expect(second!.getAttribute('aria-describedby')).not.toBe(id);
    });

    it('does not draw the terms again as a card opens', () => {
        render(<Page />);

        const before = termDraws;

        act(() => term('gate').focus());
        act(() => term('recorded value').focus());

        expect(termDraws).toBe(before);
    });

    it('holds a meaning of paragraphs or a list in a block, not in a paragraph', () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            render(
                <Page
                    glossary={{
                        ...terms,
                        gate: {
                            ...terms.gate!,
                            meaning: (
                                <ul>
                                    <li>Approve, to go on.</li>
                                    <li>Reject, to go back.</li>
                                </ul>
                            ),
                            text: 'Approve, to go on, or reject, to go back.',
                        },
                    }}
                />,
            );

            act(() => term('gate').focus());

            expect(cardOf('gate')?.querySelector('ul')?.parentElement?.tagName).toBe('DIV');
            expect(errors).not.toHaveBeenCalled();
        } finally {
            errors.mockRestore();
        }
    });

    it('is the docs component, not the article, though it sits in the article', () => {
        render(<Page />);

        act(() => term('gate').focus());

        expect(cardOf('gate')).toHaveClass('not-prose');
        expect(cardOf('gate')?.closest('article')).not.toBeNull();
    });

    it('opens on the first tap of a touch screen, and follows the link on the second', () => {
        render(<Page />);

        /** Taps the term, and says whether the cards kept the link from being followed. */
        const tap = () => {
            // jsdom has no PointerEvent, so the event gets its pointer type by hand.
            const down = new Event('pointerdown', { bubbles: true });

            Object.defineProperty(down, 'pointerType', { value: 'touch' });
            term('gate').dispatchEvent(down);

            let prevented = false;
            // After the cards' listener: note what it did, then keep jsdom from loading the page.
            const follow = (event: Event) => {
                prevented = event.defaultPrevented;
                event.preventDefault();
            };

            document.addEventListener('click', follow);
            act(() => {
                term('gate').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            });
            document.removeEventListener('click', follow);

            return prevented;
        };

        expect(tap()).toBe(true);
        expect(cardOf('gate')).not.toBeNull();
        expect(tap()).toBe(false);
    });

    it('keeps its text at 4.5:1, and the term underline and the focus ring at 3:1', () => {
        render(<Page />);
        act(() => term('gate').focus());

        const gate = term('gate');
        const card = cardOf('gate')!;
        const [label, word] = card.querySelectorAll('p');

        expect(
            below(4.5, [
                ['term', docsColor(gate.className, 'text')],
                ['card label', docsColor(label!.className, 'text')],
                ['card word', docsColor(word!.className, 'text')],
                ['meaning', docsColor(card.querySelector('p + p + *')!.className, 'text')],
                ['page link', docsColor(screen.getByRole('link', { name: 'Gates' }).className, 'text')],
                ['All terms', docsColor(screen.getByRole('link', { name: 'All terms' }).className, 'text')],
            ]),
        ).toEqual([]);
        expect(below(3, [['term underline', docsColor(gate.className, 'decoration')]])).toEqual([]);
        expect(below(3, [['focus ring', docsColor(gate.className, 'focus-visible:outline')]])).toEqual([]);
    });

    it('draws its borders with a style of their own, so they show in a shadow root too', async () => {
        const { container } = render(<Page />);

        act(() => term('gate').focus());

        // Tailwind's `border` and `border-t` read --tw-border-style, which only an @property rule sets, and a shadow root registers none.
        const sheet = await stylesheetFor(container);
        const faults = [container, ...container.querySelectorAll('*')].flatMap((element) =>
            ['top', 'right', 'bottom', 'left']
                .map((side) => winner(element, [`border-${side}-style`, 'border-style'], sheet))
                .filter((found) => found?.value.includes('--tw-border-style'))
                .map((found) => `<${element.tagName.toLowerCase()}> ${found!.selector}`),
        );

        expect(cardOf('gate')).not.toBeNull();
        expect([...new Set(faults)]).toEqual([]);
    });

    it('draws the docs focus ring on each term and each link of the card', () => {
        const { container } = render(<Page />);

        act(() => term('gate').focus());

        expect(focusRingFaults(container)).toEqual([]);
    });

    it('hydrates the HTML the server drew, with no mismatch', async () => {
        const { errors, recovered, container } = await serverThenHydrate(<Page />);

        expect(errors).toEqual([]);
        expect(recovered).toEqual([]);
        expect(container.querySelectorAll('a.docs-term')).toHaveLength(2);
        container.remove();
    });
});

describe('TermCards, in a shadow root', () => {
    // There a listener on document sees an event's target as the host, and document.activeElement is the host.
    afterEach(() => document.body.replaceChildren());

    /** The page in a shadow root, with lookups that reach into it. */
    function drawnInShadow() {
        const { shadow, mount } = inShadow();

        render(<Page />, { container: mount });

        const termIn = (name: string) => within(mount).getByRole('link', { name });
        const cardIn = (name: string) => {
            const id = termIn(name).getAttribute('aria-describedby')?.split(' ').pop();

            return id ? shadow.getElementById(id) : null;
        };

        return { shadow, mount, termIn, cardIn };
    }

    /** Presses an element as a touch screen does. */
    function press(element: Element): void {
        // jsdom has no PointerEvent, so the event gets its pointer type by hand. A real one is composed, so it leaves the root.
        const down = new Event('pointerdown', { bubbles: true, composed: true });

        Object.defineProperty(down, 'pointerType', { value: 'touch' });
        act(() => {
            element.dispatchEvent(down);
        });
    }

    /** Clicks an element, and says whether the cards kept its link from being followed. */
    function click(element: Element): boolean {
        let prevented = false;
        const follow = (event: Event) => {
            prevented = event.defaultPrevented;
            event.preventDefault();
        };

        document.addEventListener('click', follow);
        act(() => {
            element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        });
        document.removeEventListener('click', follow);

        return prevented;
    }

    /** Taps an element as a touch screen does, and says whether the cards kept its link from being followed. */
    function tap(element: Element): boolean {
        press(element);

        return click(element);
    }

    it('keeps the card open on a press on its own link, or on its term, so the link can be followed', () => {
        const { termIn, cardIn } = drawnInShadow();

        act(() => termIn('gate').focus());

        const card = cardIn('gate')!;

        fireEvent.pointerDown(within(card).getByRole('link', { name: 'All terms' }));
        fireEvent.pointerDown(termIn('gate'));

        expect(card).toBeInTheDocument();
        expect(cardIn('gate')).toBe(card);
    });

    it('closes the card on a press outside it, in the root or out of it', () => {
        const { mount, termIn, cardIn } = drawnInShadow();

        act(() => termIn('gate').focus());
        fireEvent.pointerDown(mount.querySelector('p')!);

        expect(cardIn('gate')).toBeNull();

        act(() => termIn('gate').focus());
        fireEvent.pointerDown(document.body);

        expect(cardIn('gate')).toBeNull();
    });

    it('gives focus back to the term on Escape from the card', () => {
        const { shadow, termIn, cardIn } = drawnInShadow();
        const gate = termIn('gate');

        act(() => gate.focus());

        const all = within(cardIn('gate')!).getByRole('link', { name: 'All terms' });

        act(() => all.focus());
        fireEvent.keyDown(all, { key: 'Escape' });

        expect(cardIn('gate')).toBeNull();
        expect(shadow.activeElement).toBe(gate);
    });

    it('opens on the first tap of a touch screen, and follows the link on the second', () => {
        const { termIn, cardIn } = drawnInShadow();

        expect(tap(termIn('gate'))).toBe(true);
        expect(cardIn('gate')).not.toBeNull();
        expect(tap(termIn('gate'))).toBe(false);
    });

    it("follows a card's link on a tap", () => {
        const { termIn, cardIn } = drawnInShadow();

        tap(termIn('gate'));

        const all = within(cardIn('gate')!).getByRole('link', { name: 'All terms' });

        press(all);

        // A browser sends the tap's click to the link only if the press left it in the page.
        expect(all.isConnected).toBe(true);
        expect(click(all)).toBe(false);
    });

    it('opens the card of a term that had focus before the cards were ready, as before the page hydrates', async () => {
        const { shadow, mount } = inShadow();

        mount.innerHTML = renderToString(<Page />);
        mount.querySelector<HTMLAnchorElement>('a[data-term="gate"]')!.focus();

        let root: Root | undefined;

        await act(async () => {
            root = hydrateRoot(mount, <Page />);
        });

        const gate = mount.querySelector<HTMLAnchorElement>('a[data-term="gate"]')!;
        const id = gate.getAttribute('aria-describedby')?.split(' ').pop();

        expect(shadow.activeElement).toBe(gate);
        expect(id ? shadow.getElementById(id) : null).toHaveTextContent('A stop where a person approves or rejects.');

        act(() => root!.unmount());
    });
});

/** As inShadow(), but closed: a web component that keeps its root to itself. */
function inClosedShadow() {
    const host = document.createElement('div');

    document.body.append(host);

    const shadow = host.attachShadow({ mode: 'closed' });
    const mount = document.createElement('div');

    shadow.append(mount);

    return { shadow, mount };
}

describe('TermCards, in a closed shadow root', () => {
    afterEach(() => document.body.replaceChildren());

    function drawn() {
        const { shadow, mount } = inClosedShadow();

        render(
            <TermCards terms={terms} glossary={GLOSSARY}>
                <p>
                    A <Term name="gate">gate</Term> stops a run.
                </p>
            </TermCards>,
            { container: mount },
        );

        const gate = within(mount).getByRole('link', { name: 'gate' });
        const card = () => {
            const id = gate.getAttribute('aria-describedby')?.split(' ').pop();

            return id ? shadow.getElementById(id) : null;
        };

        return { gate, card };
    }

    it('keeps the card open on a press on its own link, or on its term', () => {
        const { gate, card } = drawn();

        act(() => gate.focus());

        const open = card()!;

        fireEvent.pointerDown(within(open).getByRole('link', { name: 'All terms' }));
        expect(card()).toBe(open);

        fireEvent.pointerDown(gate);
        expect(card()).toBe(open);
    });

    it('follows the term on a second tap of a touch screen', () => {
        const { gate, card } = drawn();
        const tap = () => {
            const down = new Event('pointerdown', { bubbles: true, composed: true });
            let prevented = false;
            const follow = (event: Event) => {
                prevented = event.defaultPrevented;
                event.preventDefault();
            };

            Object.defineProperty(down, 'pointerType', { value: 'touch' });
            act(() => {
                gate.dispatchEvent(down);
            });
            document.addEventListener('click', follow);
            act(() => {
                gate.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
            });
            document.removeEventListener('click', follow);

            return prevented;
        };

        expect(tap()).toBe(true);
        expect(card()).not.toBeNull();
        expect(tap()).toBe(false);
    });

    it('still closes the card on a press outside it', () => {
        const { gate, card } = drawn();

        act(() => gate.focus());
        fireEvent.pointerDown(document.body);

        expect(card()).toBeNull();
    });
});
