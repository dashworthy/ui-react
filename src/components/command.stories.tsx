import type { Meta, StoryObj } from '@storybook/react-vite';
import { Calculator, Calendar, CreditCard, Settings, Smile, User } from 'lucide-react';

import {
    Command,
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
    CommandShortcut,
} from './command';

const meta = {
    title: 'UI/Command',
    component: Command,
    args: { className: 'w-[360px] rounded-lg border shadow-md' },
} satisfies Meta<typeof Command>;

export default meta;

type Story = StoryObj<typeof meta>;

function Items() {
    return (
        <>
            <CommandEmpty>No results found.</CommandEmpty>
            <CommandGroup heading="Suggestions">
                <CommandItem>
                    <Calendar />
                    <span>Calendar</span>
                </CommandItem>
                <CommandItem>
                    <Smile />
                    <span>Search emoji</span>
                </CommandItem>
                <CommandItem disabled>
                    <Calculator />
                    <span>Calculator</span>
                </CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Settings">
                <CommandItem>
                    <User />
                    <span>Profile</span>
                    <CommandShortcut>⌘P</CommandShortcut>
                </CommandItem>
                <CommandItem>
                    <CreditCard />
                    <span>Billing</span>
                    <CommandShortcut>⌘B</CommandShortcut>
                </CommandItem>
                <CommandItem>
                    <Settings />
                    <span>Settings</span>
                    <CommandShortcut>⌘S</CommandShortcut>
                </CommandItem>
            </CommandGroup>
        </>
    );
}

/** A list filtered as you type, with groups, a disabled item and shortcuts. */
export const Default: Story = {
    render: (args) => (
        <Command {...args}>
            <CommandInput placeholder="Type a command or search…" />
            <CommandList>
                <Items />
            </CommandList>
        </Command>
    ),
};

/** Nothing matches what was typed. */
export const Empty: Story = {
    render: (args) => (
        <Command {...args}>
            <CommandInput placeholder="Type a command or search…" value="zzz" />
            <CommandList>
                <Items />
            </CommandList>
        </Command>
    ),
};

/** In a dialog, as a command palette. */
export const InDialog: Story = {
    render: () => (
        <CommandDialog defaultOpen>
            <CommandInput placeholder="Type a command or search…" />
            <CommandList>
                <Items />
            </CommandList>
        </CommandDialog>
    ),
};
