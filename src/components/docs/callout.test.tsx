import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Callout } from './callout';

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
        expect(warning.querySelector('[aria-hidden="true"]')).toHaveClass('bg-amber-500');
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
});
