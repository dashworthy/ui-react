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

    it("lets its list grow taller than a plain list's 300px, as its rows are taller, and ends the list above its bottom edge", () => {
        render(
            <CommandDialog open>
                <CommandInput placeholder="Type a command" />
                <CommandList />
            </CommandDialog>,
        );

        const list = within(screen.getByRole('dialog')).getByRole('listbox');
        const command = list.closest('[cmdk-root]')!;

        // Six rows of 44px and two group headings fit, as in the InDialog story, instead of a sliver of the sixth.
        expect(command).toHaveClass('[&_[cmdk-list]]:max-h-[min(400px,60vh)]');
        // Below the list, not in it: padding inside a list that scrolls scrolls with its rows.
        expect(command).toHaveClass('pb-2');
        expect(list).not.toHaveClass('pb-2');
    });
});
