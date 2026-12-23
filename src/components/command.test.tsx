import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CommandDialog, CommandInput, CommandList } from './command';

describe('CommandDialog', () => {
    it('keeps its title and description inside the dialog, so the page holds neither while it is closed', () => {
        const dialog = (open: boolean) => (
            <CommandDialog open={open} title="Find a command" description="Type a command's name">
                <CommandInput placeholder="Type a command" />
                <CommandList />
            </CommandDialog>
        );
        const { rerender } = render(dialog(false));

        expect(screen.queryByText('Find a command')).toBeNull();
        expect(screen.queryByText("Type a command's name")).toBeNull();

        rerender(dialog(true));

        const shown = screen.getByRole('dialog', { name: 'Find a command' });

        expect(shown).toHaveAccessibleDescription("Type a command's name");
        expect(within(shown).getByText('Find a command')).toBeInTheDocument();
        expect(within(shown).getByText("Type a command's name")).toBeInTheDocument();
    });
});
