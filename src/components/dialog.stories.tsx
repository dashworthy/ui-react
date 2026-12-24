import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { Button } from './button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from './dialog';
import { Input } from './input';

const meta = {
    title: 'UI/Dialog',
    component: Dialog,
    args: { defaultOpen: true },
} satisfies Meta<typeof Dialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: (args) => (
        <Dialog {...args}>
            <DialogTrigger asChild>
                <Button variant="outline">Edit profile</Button>
            </DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Edit profile</DialogTitle>
                    <DialogDescription>Make changes to your profile here.</DialogDescription>
                </DialogHeader>
                <Input defaultValue="Sample User" />
                <DialogFooter>
                    <DialogClose asChild>
                        <Button variant="outline">Cancel</Button>
                    </DialogClose>
                    <Button>Save changes</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    ),
};

export const Destructive: Story = {
    render: (args) => (
        <Dialog {...args}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Delete dashboard?</DialogTitle>
                    <DialogDescription>This action cannot be undone.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <DialogClose asChild>
                        <Button variant="outline">Cancel</Button>
                    </DialogClose>
                    <Button variant="destructive">Delete</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    ),
};

/*
 | Holds a closing dialog's fade-out, as a machine too busy to draw it does, so
 | the press lands while it runs: the content stays, closed, until the dialog
 | opens again. The name is the theme's own exit animation, so jsdom, which has
 | no theme and runs no animation, holds it too.
 */
const HOLD_FADE_OUT = '[data-slot="dialog-content"][data-state="closed"] { animation-name: exit; animation-play-state: paused; }';

/**
 * Its trigger pressed again as it fades out after Cancel: the page takes
 * presses again as a modal dialog fades out, and the click opens the dialog
 * again. Radix holds the press until that click, then would close the dialog
 * it opened, for a press outside the closing one; it stays open.
 */
export const ReopenedAsItFadesOut: Story = {
    args: { defaultOpen: false },
    render: (args) => (
        <>
            <style>{HOLD_FADE_OUT}</style>
            <Dialog {...args}>
                <DialogTrigger asChild>
                    <Button variant="outline">Rename flow</Button>
                </DialogTrigger>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Rename the flow</DialogTitle>
                        <DialogDescription>Its runs keep the name they started with.</DialogDescription>
                    </DialogHeader>
                    <Input aria-label="Name" defaultValue="Review flow" />
                    <DialogFooter>
                        <DialogClose asChild>
                            <Button variant="outline">Cancel</Button>
                        </DialogClose>
                        <Button>Rename</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    ),
    play: async ({ canvasElement }) => {
        // Found first: an open modal dialog hides the rest of the page from screen readers until it is gone.
        const trigger = within(canvasElement).getByRole('button', { name: 'Rename flow' });
        const page = within(document.body);

        await userEvent.click(trigger);
        await userEvent.click(within(await page.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
        await expect(page.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');

        await userEvent.click(trigger);

        await expect(page.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Review flow');
    },
};

/**
 * Its trigger pressed again once its overlay is gone, as its content still
 * fades out: the overlay fades out in 150 ms and the content in 200 ms. The
 * overlay comes back under the content, in the same place, so the dialog is
 * drawn on top and takes the presses meant for it.
 */
export const ReopenedOnceItsOverlayIsGone: Story = {
    args: { defaultOpen: false },
    render: ReopenedAsItFadesOut.render,
    play: async ({ canvasElement }) => {
        const trigger = within(canvasElement).getByRole('button', { name: 'Rename flow' });
        const page = within(document.body);
        const overlays = () => document.querySelectorAll('[data-slot="dialog-overlay"]');

        await userEvent.click(trigger);
        await userEvent.click(within(await page.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(overlays()).toHaveLength(0));
        await expect(page.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');

        await userEvent.click(trigger);

        const dialog = page.getByRole('dialog');
        await expect(dialog).toHaveAttribute('data-state', 'open');
        await expect(overlays()).toHaveLength(1);
        await expect(overlays()[0]!.compareDocumentPosition(dialog) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        // In a browser, each of the dialog's buttons is what a press at its centre lands on. jsdom lays nothing out.
        if (typeof document.elementFromPoint === 'function') {
            for (const button of within(dialog).getAllByRole('button')) {
                const { left, top, width, height } = button.getBoundingClientRect();

                await expect(button.contains(document.elementFromPoint(left + width / 2, top + height / 2))).toBe(true);
            }
        }

        await userEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
        await expect(dialog).toHaveAttribute('data-state', 'open');
        await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Review flow');
    },
};
