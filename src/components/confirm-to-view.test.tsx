import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithAdapter, testAdapter } from '../test-support';
import { ConfirmToView } from './confirm-to-view';

describe('ConfirmToView', () => {
    it("opens the host's confirm page", async () => {
        const adapter = testAdapter();
        adapter.confirm.available = true;

        renderWithAdapter(<ConfirmToView />, adapter);
        await userEvent.click(
            screen.getByRole('button', { name: 'Confirm password' }),
        );

        expect(adapter.confirm.open).toHaveBeenCalledOnce();
    });

    it('hides its button when the host has no confirm page', () => {
        renderWithAdapter(<ConfirmToView />);

        expect(
            screen.getByText('Confirm your password to see this.'),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Confirm password' }),
        ).not.toBeInTheDocument();
    });
});
