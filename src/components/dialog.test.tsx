import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { holdFadeOut, renderBetweenClickListeners } from '../test-support';
import { Button } from './button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './dialog';

// Each closing dialog stays mounted, as it fades out, until the test ends its fade.
beforeEach(() => holdFadeOut());
// Each click is a person's: React renders what its handler did before Radix's listener on the document hears it.
beforeEach(() => renderBetweenClickListeners());

/** A dialog's own words and its Cancel. */
function Body({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Make changes to the flow here.</DialogDescription>
            {children}
            <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
            </DialogClose>
        </>
    );
}

/** A dialog behind its trigger, which keeps its own open state. */
function Edit({ onOpenChange, modal }: { onOpenChange?: (open: boolean) => void; modal?: boolean }) {
    return (
        <Dialog onOpenChange={onOpenChange} modal={modal}>
            <DialogTrigger asChild>
                <Button>Edit</Button>
            </DialogTrigger>
            <DialogContent>
                <Body title="Edit the flow" />
            </DialogContent>
        </Dialog>
    );
}

const dialog = () => screen.getByRole('dialog', { hidden: true });

describe('Dialog', () => {
    it('stays open when its trigger is pressed again as it fades out', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();

        render(<Edit onOpenChange={onOpenChange} />);
        const trigger = screen.getByRole('button', { name: 'Edit' });

        await user.click(trigger);
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(dialog()).toHaveAttribute('data-state', 'closed');

        // The page takes presses again as a modal dialog fades out: Radix holds this one until its click,
        // which opens the dialog again.
        await user.click(trigger);

        expect(dialog()).toHaveAttribute('data-state', 'open');
        expect(onOpenChange.mock.calls).toEqual([[true], [false], [true]]);
    });

    it('stays open when a button outside it opens it again as it fades out, as a host that holds its open state does', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();

        function Host() {
            const [open, setOpen] = useState(false);

            return (
                <>
                    <Button onClick={() => setOpen(true)}>Retire</Button>
                    <Dialog
                        open={open}
                        onOpenChange={(next) => {
                            onOpenChange(next);
                            setOpen(next);
                        }}
                    >
                        <DialogContent>
                            <Body title="Retire coder" />
                        </DialogContent>
                    </Dialog>
                </>
            );
        }

        render(<Host />);
        const retire = screen.getByRole('button', { name: 'Retire' });

        await user.click(retire);
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(dialog()).toHaveAttribute('data-state', 'closed');

        await user.click(retire);

        expect(dialog()).toHaveAttribute('data-state', 'open');
        expect(onOpenChange.mock.calls).toEqual([[false]]);
    });

    it('closes on a press outside it while it is open', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();

        render(<Edit onOpenChange={onOpenChange} />);
        await user.click(screen.getByRole('button', { name: 'Edit' }));
        expect(dialog()).toHaveAttribute('data-state', 'open');

        // The overlay takes the press: the page under a modal dialog takes none while it is open.
        await user.click(document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!);

        expect(dialog()).toHaveAttribute('data-state', 'closed');
        expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    });

    it('closes on Escape', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();

        render(<Edit onOpenChange={onOpenChange} />);
        await user.click(screen.getByRole('button', { name: 'Edit' }));
        await user.keyboard('{Escape}');

        expect(dialog()).toHaveAttribute('data-state', 'closed');
        expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    });

    it('leaves a non-modal dialog as Radix has it: a press elsewhere as it fades out keeps focus where the press put it', async () => {
        const user = userEvent.setup();
        const onCloseAutoFocus = vi.fn();

        render(
            <>
                <input aria-label="Search" />
                <Dialog modal={false}>
                    <DialogTrigger asChild>
                        <Button>Edit</Button>
                    </DialogTrigger>
                    <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
                        <Body title="Edit the flow" />
                    </DialogContent>
                </Dialog>
            </>,
        );
        const search = screen.getByRole('textbox', { name: 'Search' });

        await user.click(screen.getByRole('button', { name: 'Edit' }));
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await user.click(search);
        expect(search).toHaveFocus();

        // The fade ends, and the content unmounts. Radix gives focus back to the trigger only when
        // nothing outside the dialog was pressed, which it decides as it calls onCloseAutoFocus. jsdom
        // has no AnimationEvent, so the event carries the animation's name by hand.
        const content = dialog();
        fireEvent(content, Object.assign(new Event('animationend', { bubbles: true }), { animationName: 'exit' }));
        await waitFor(() => expect(onCloseAutoFocus).toHaveBeenCalledTimes(1));

        expect(content).not.toBeInTheDocument();
        expect(search).toHaveFocus();
    });
});
