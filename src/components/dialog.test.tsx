import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { endFadeOut, holdFadeOut, holdOverlayFadeOut, renderBetweenClickListeners } from '../test-support';
import { Button } from './button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './dialog';

// Each closing dialog stays mounted, as it fades out, until the test ends its fade.
beforeEach(() => holdFadeOut());
// Each click is a person's: React renders what its handler did before Radix's listener on the document hears it.
beforeEach(() => renderBetweenClickListeners());

/** A dialog's own words and its Cancel. */
function Body({ title }: { title: string }) {
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Make changes to the flow here.</DialogDescription>
            <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
            </DialogClose>
        </>
    );
}

/** A dialog behind its trigger, which keeps its own open state. */
function Edit({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
    return (
        <Dialog onOpenChange={onOpenChange}>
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
        // Cancel's close, and no other: the button opens the dialog through the host's own state.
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

/*
 | Dialog's overlay fades out in 150 ms and its content in 200 ms. Radix's
 | DialogPortal gave each of them a portal of its own, mounted and unmounted
 | with it, so a dialog opened again in the 50 ms between, once its overlay was
 | gone and while its content still faded, mounted the overlay again in a new
 | portal, after the content's. Both are fixed at z-50, so the later one is
 | drawn on top: the overlay covered the dialog, and took every press meant
 | for it. Mill's Retire, then Restore, did it.
 */
describe('Dialog opened again once its overlay is gone, as its content still fades out', () => {
    beforeEach(() => holdOverlayFadeOut());

    const overlays = () => document.querySelectorAll('[data-slot="dialog-overlay"]');
    const overlay = () => {
        expect(overlays()).toHaveLength(1);

        return overlays()[0];
    };

    /**
     * The open dialog is drawn over its overlay, and so over the page: the one
     * overlay comes before the content, beside it in the same parent. Both
     * are fixed at z-50, so they share a layer, where the later is on top.
     * jsdom lays nothing out, so the story checks the element at each button's
     * centre in a browser.
     */
    function expectOverlayBeneath() {
        const content = screen.getByRole('dialog');

        expect(content).toHaveAttribute('data-state', 'open');
        expect(overlay()).toHaveAttribute('data-state', 'open');
        expect(overlay().parentNode).toBe(content.parentNode);
        expect(overlay().compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(overlay()).toHaveClass('fixed', 'z-50');
        expect(content).toHaveClass('fixed', 'z-50');
    }

    /** A dialog with a field and a button that closes nothing, so a test can see it take presses. */
    function Rename({ onRename }: { onRename: (name: string) => void }) {
        return (
            <>
                <DialogTitle>Rename the flow</DialogTitle>
                <DialogDescription>Its runs keep the name they started with.</DialogDescription>
                <input aria-label="Name" defaultValue="Review flow" />
                <Button onClick={() => onRename(screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value)}>Rename</Button>
                <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                </DialogClose>
            </>
        );
    }

    /** Mill's Retire: a button beside a dialog whose open state the host holds. */
    function Host({ onOpenChange, onRename }: { onOpenChange: (open: boolean) => void; onRename: (name: string) => void }) {
        const [open, setOpen] = useState(false);

        return (
            <>
                <main>
                    <Button onClick={() => setOpen(true)}>Retire</Button>
                </main>
                <Dialog
                    open={open}
                    onOpenChange={(next) => {
                        onOpenChange(next);
                        setOpen(next);
                    }}
                >
                    <DialogContent>
                        <Rename onRename={onRename} />
                    </DialogContent>
                </Dialog>
            </>
        );
    }

    /** The dialog behind its trigger. */
    function Triggered({ onOpenChange, onRename }: { onOpenChange: (open: boolean) => void; onRename: (name: string) => void }) {
        return (
            <main>
                <Dialog onOpenChange={onOpenChange}>
                    <DialogTrigger asChild>
                        <Button>Rename flow</Button>
                    </DialogTrigger>
                    <DialogContent>
                        <Rename onRename={onRename} />
                    </DialogContent>
                </Dialog>
            </main>
        );
    }

    /** Opens the dialog with `opener`, presses Cancel, and ends the overlay's fade: its content still fades out. */
    async function closeUntilTheOverlayIsGone(user: ReturnType<typeof userEvent.setup>, opener: HTMLElement) {
        await user.click(opener);
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(dialog()).toHaveAttribute('data-state', 'closed');

        endFadeOut(overlay());
        expect(overlays()).toHaveLength(0);
        expect(dialog()).toHaveAttribute('data-state', 'closed');
    }

    /** The open dialog takes a press, and a typed name, and stays open. */
    async function expectItTakesPresses(user: ReturnType<typeof userEvent.setup>, onRename: ReturnType<typeof vi.fn>) {
        const name = screen.getByRole('textbox', { name: 'Name' });

        await user.clear(name);
        await user.type(name, 'Triage flow');
        await user.click(screen.getByRole('button', { name: 'Rename' }));

        expect(onRename).toHaveBeenCalledExactlyOnceWith('Triage flow');
        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        expectOverlayBeneath();
    }

    it('draws its overlay under it, takes presses and stays open, when a button beside it opens it again, as a host that holds its open state does', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();
        const onRename = vi.fn();

        render(<Host onOpenChange={onOpenChange} onRename={onRename} />);
        const retire = screen.getByRole('button', { name: 'Retire' });

        await closeUntilTheOverlayIsGone(user, retire);
        await user.click(retire);

        expectOverlayBeneath();
        await expectItTakesPresses(user, onRename);
        expect(onOpenChange.mock.calls).toEqual([[false]]);
    });

    it('draws its overlay under it, takes presses and stays open, when its trigger opens it again', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();
        const onRename = vi.fn();

        render(<Triggered onOpenChange={onOpenChange} onRename={onRename} />);
        const trigger = screen.getByRole('button', { name: 'Rename flow' });

        await closeUntilTheOverlayIsGone(user, trigger);
        await user.click(trigger);

        expectOverlayBeneath();
        await expectItTakesPresses(user, onRename);
        expect(onOpenChange.mock.calls).toEqual([[true], [false], [true]]);
    });

    it('draws its overlay under it when the overlay and the content fade out for as long, and it opens again as both fade', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();
        const onRename = vi.fn();

        render(<Host onOpenChange={onOpenChange} onRename={onRename} />);
        const retire = screen.getByRole('button', { name: 'Retire' });

        await user.click(retire);
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(overlay()).toHaveAttribute('data-state', 'closed');
        expect(dialog()).toHaveAttribute('data-state', 'closed');

        await user.click(retire);

        expectOverlayBeneath();
        await expectItTakesPresses(user, onRename);
        expect(onOpenChange.mock.calls).toEqual([[false]]);
    });

    it('draws its overlay under it when the content fades out first, and its trigger, which has focus back, opens it again as the overlay still fades', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();
        const onRename = vi.fn();

        render(<Triggered onOpenChange={onOpenChange} onRename={onRename} />);
        const trigger = screen.getByRole('button', { name: 'Rename flow' });

        await user.click(trigger);
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        endFadeOut(dialog());
        expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
        expect(overlay()).toHaveAttribute('data-state', 'closed');
        // The overlay still covers the page, so the trigger is pressed from the keyboard: Radix gave it focus back.
        await waitFor(() => expect(trigger).toHaveFocus());

        await user.keyboard('{Enter}');

        expectOverlayBeneath();
        await expectItTakesPresses(user, onRename);
        expect(onOpenChange.mock.calls).toEqual([[true], [false], [true]]);
    });

    describe('and is still a modal dialog', () => {
        /** Mill's case: the host's button opens it again once its overlay is gone. */
        async function reopen() {
            const user = userEvent.setup();
            const onOpenChange = vi.fn();

            render(<Host onOpenChange={onOpenChange} onRename={vi.fn()} />);
            const retire = screen.getByRole('button', { name: 'Retire' });

            await closeUntilTheOverlayIsGone(user, retire);
            await user.click(retire);
            expectOverlayBeneath();
            onOpenChange.mockClear();

            return { user, onOpenChange, retire };
        }

        /** Ends what still fades, once it closes: Radix unmounts the overlay and the content. */
        function endEveryFade() {
            for (const element of [...overlays(), ...document.querySelectorAll('[role="dialog"]')]) {
                endFadeOut(element);
            }

            expect(overlays()).toHaveLength(0);
            expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
        }

        it('closes on Escape', async () => {
            const { user, onOpenChange } = await reopen();

            await user.keyboard('{Escape}');

            expect(dialog()).toHaveAttribute('data-state', 'closed');
            expect(onOpenChange.mock.calls).toEqual([[false]]);
        });

        it('closes on a press on its overlay, outside it', async () => {
            const { user, onOpenChange } = await reopen();

            await user.click(overlay() as HTMLElement);

            expect(dialog()).toHaveAttribute('data-state', 'closed');
            expect(onOpenChange.mock.calls).toEqual([[false]]);
        });

        it('keeps Tab in the dialog', async () => {
            const { user } = await reopen();
            const content = screen.getByRole('dialog');

            await user.click(screen.getByRole('textbox', { name: 'Name' }));

            for (let press = 0; press < 6; press += 1) {
                await user.tab();
                expect(content).toContainElement(document.activeElement as HTMLElement);
            }

            for (let press = 0; press < 6; press += 1) {
                await user.tab({ shift: true });
                expect(content).toContainElement(document.activeElement as HTMLElement);
            }
        });

        it('hides the rest of the page from assistive technology while it is open, and not once it is gone', async () => {
            const { user } = await reopen();
            const page = screen.getByRole('main', { hidden: true });

            expect(page.closest('[aria-hidden="true"]')).not.toBeNull();
            expect(screen.getByRole('dialog').closest('[aria-hidden="true"]')).toBeNull();

            await user.keyboard('{Escape}');
            endEveryFade();

            expect(page.closest('[aria-hidden="true"]')).toBeNull();
        });

        it('locks the page from scrolling while it is open, and not once it is gone', async () => {
            const { user } = await reopen();

            expect(document.body).toHaveAttribute('data-scroll-locked');

            await user.keyboard('{Escape}');
            endEveryFade();

            expect(document.body).not.toHaveAttribute('data-scroll-locked');
        });
    });
});
