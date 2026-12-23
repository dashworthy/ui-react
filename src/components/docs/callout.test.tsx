import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { stylesheetFor, unknownClasses, winner } from '../../lib/docs/cascade';
import { below, docsColor } from '../../test-contrast';
import { Callout } from './callout';
import type { CalloutVariant } from './callout';

const TOP = ['margin-top', 'margin-block-start', 'margin-block', 'margin'];

describe('Callout', () => {
    it('is a note with its label and its React content', () => {
        render(
            <Callout variant="note">
                Only a person answers a gate. <code>loom gate</code> refuses in an agent&apos;s shell.
            </Callout>,
        );

        const note = screen.getByRole('note');

        expect(note).toHaveTextContent(/^Note/);
        expect(note).toHaveTextContent("Only a person answers a gate. loom gate refuses in an agent's shell.");
        expect(note.querySelector('code')).toHaveTextContent('loom gate');
        expect(note).toHaveClass('border-docs-line');
    });

    it('labels a tip', () => {
        render(<Callout variant="tip">Check a pack on its own.</Callout>);

        expect(screen.getByRole('note')).toHaveTextContent(/^Tip/);
    });

    it('draws a warning in amber', () => {
        render(
            <Callout variant="warning">
                <p>A plugin is code, and Loom runs it with your permissions.</p>
            </Callout>,
        );

        const warning = screen.getByRole('note');

        expect(warning).toHaveTextContent(/^Warning/);
        expect(warning).toHaveClass('border-amber-300');
        expect(warning.querySelector('[aria-hidden="true"]')).toHaveClass('bg-amber-600');
        expect(warning.querySelector('p')).toHaveTextContent('A plugin is code');
    });

    it('keeps a list in its body', () => {
        render(
            <Callout variant="warning">
                <ul>
                    <li>localhost</li>
                    <li>a loopback address</li>
                </ul>
            </Callout>,
        );

        expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
            'localhost',
            'a loopback address',
        ]);
    });

    it('marks its label as its own, outside the article content', () => {
        render(<Callout variant="tip">Check a pack on its own.</Callout>);

        expect(screen.getByText('Tip').closest('.not-prose')).not.toBeNull();
        expect(screen.getByRole('note').closest('.not-prose')).toBeNull();
    });

    it('uses only classes that Tailwind draws', async () => {
        const { container } = render(
            <Callout variant="warning">
                <p>A plugin is code.</p>
            </Callout>,
        );

        expect(await unknownClasses(container, ['not-prose'])).toEqual([]);
    });

    it('draws its border with a style of its own, so it shows in a shadow root too', async () => {
        const { container } = render(<Callout variant="warning">Text</Callout>);
        const note = screen.getByRole('note');
        const sheet = await stylesheetFor(container);

        // Tailwind's `border` reads --tw-border-style, which only an @property rule sets, and a shadow root registers none.
        expect(winner(note, ['border-style'], sheet)?.value).toBe('solid');
        expect(winner(note, ['border-width'], sheet)?.value).toBe('1px');
    });

    it('keeps its label and text at 4.5:1, and the marker that tells a warning at 3:1', () => {
        for (const variant of ['note', 'tip', 'warning'] as CalloutVariant[]) {
            const { unmount } = render(<Callout variant={variant}>Text</Callout>);
            const note = screen.getByRole('note');
            const label = note.firstElementChild!;

            expect(below(4.5, [[`${variant} label`, docsColor(label.className, 'text')], [`${variant} text`, docsColor(note.className, 'text')]])).toEqual([]);
            expect(below(3, [[`${variant} marker`, docsColor(label.querySelector('[aria-hidden="true"]')!.className, 'bg')]])).toEqual([]);
            unmount();
        }
    });
});

describe('Callout in an article', () => {
    /** A callout of two paragraphs, with code, in an article. */
    const article = () =>
        render(
            <article className="prose docs-prose">
                <Callout variant="note">
                    <p>
                        Run <code>loom gate</code> in your own shell.
                    </p>
                    <p>An agent&apos;s shell has no terminal.</p>
                </Callout>
            </article>,
        ).container;

    it("draws code in the callout's own tint, over the article's", async () => {
        const root = article();
        const code = root.querySelector('code')!;
        const sheet = await stylesheetFor(root);

        expect(winner(code, ['background-color', 'background'], sheet)?.value).toBe('var(--color-docs-surface)');
        expect(winner(code, ['font-size'], sheet)?.value).toBe('.85em');
    });

    it('spaces its paragraphs apart, with none above the first', async () => {
        const root = article();
        const [first, second] = root.querySelectorAll('p');
        const sheet = await stylesheetFor(root);

        expect(winner(first!, TOP, sheet)?.value).toMatch(/^(0|calc\(var\(--spacing\) \* 0\))$/);
        expect(winner(second!, TOP, sheet)?.value).toBe('calc(var(--spacing) * 3)');
    });
});
