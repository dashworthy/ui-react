import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DocsRouterProvider } from './docs-router';
import type { DocsLinkProps } from './docs-router';
import { Term, TermCards } from './term-cards';
import type { TermDefinition } from './term-cards';

const GLOSSARY = '/docs/0.x/getting-started#words-youll-see';

const terms: Record<string, TermDefinition> = {
    gate: {
        term: 'Gate',
        meaning: 'A stop where a person approves or rejects.',
        page: { title: 'Gates', url: 'http://localhost/docs/0.x/gates' },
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

/** Links drawn by a host's router, to see that the term and the card use it. */
function HostLink({ href, children, ...props }: DocsLinkProps) {
    return (
        <a {...props} href={href} data-router="host">
            {children}
        </a>
    );
}

function Page() {
    return (
        <DocsRouterProvider Link={HostLink}>
            <TermCards terms={terms} glossary={GLOSSARY}>
                <article>
                    <p>
                        A <Term name="gate">gate</Term> stops a run. A stage keeps a{' '}
                        <Term name="recorded value">recorded value</Term>, not a <Term name="pony">pony</Term>.
                    </p>
                </article>
            </TermCards>
        </DocsRouterProvider>
    );
}

const term = (name: string) => screen.getByRole('link', { name });
const card = () => document.getElementById('docs-term-card');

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
});

describe('TermCards', () => {
    it('opens the card on focus, with the meaning and the page, and closes on Escape', () => {
        render(<Page />);

        act(() => term('gate').focus());

        expect(card()).toHaveTextContent('Gate');
        expect(card()).toHaveTextContent('A stop where a person approves or rejects.');
        expect(card()?.querySelector('a[href="http://localhost/docs/0.x/gates"]')).toHaveAttribute(
            'data-router',
            'host',
        );
        expect(card()?.querySelector(`a[href="${GLOSSARY}"]`)).toHaveTextContent('All terms');
        expect(term('gate')).toHaveAttribute('aria-describedby', 'docs-term-card');
        // The card shows the meaning, so the native tooltip goes.
        expect(term('gate')).not.toHaveAttribute('title');

        fireEvent.keyDown(document, { key: 'Escape' });

        expect(card()).toBeNull();
        expect(term('gate')).not.toHaveAttribute('aria-describedby');
    });

    it('shows a meaning with code, and no page link for a term with no page', () => {
        render(<Page />);

        act(() => term('recorded value').focus());

        expect(card()?.querySelector('code')).toHaveTextContent('<stage>.<name>');
        expect([...card()!.querySelectorAll('a')].map((link) => link.textContent)).toEqual(['All terms']);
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
        expect(card()).not.toBeNull();
        expect(tap()).toBe(false);
    });
});
