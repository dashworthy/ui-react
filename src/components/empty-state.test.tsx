import { render, screen } from '@testing-library/react';
import { Bot } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { EmptyState } from './empty-state';

describe('EmptyState', () => {
    it('says what the list holds and who adds to it, its icon hidden from a screen reader', () => {
        render(<EmptyState icon={Bot} title="No active workers" description="Add worker, above, adds one." testId="workers-empty" />);

        const slot = screen.getByTestId('workers-empty');

        expect(slot).toHaveTextContent('No active workersAdd worker, above, adds one.');
        expect(slot.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('draws its action under the words, and takes a class of its own', () => {
        render(<EmptyState icon={Bot} title="No models" description="Add model adds one." action={<button type="button">Add model</button>} className="py-4" testId="models-empty" />);

        const slot = screen.getByTestId('models-empty');

        expect(slot.lastElementChild).toBe(screen.getByRole('button', { name: 'Add model' }));
        expect(slot).toHaveClass('py-4', 'text-center', 'whitespace-normal');
        expect(slot).not.toHaveClass('py-10');
    });
});
