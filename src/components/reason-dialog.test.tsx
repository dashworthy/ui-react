import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './button';
import { ReasonDialog } from './reason-dialog';
import type { ReasonDialogProps } from './reason-dialog';

/** A promise and the functions that settle it, for an `onConfirm` a test finishes by hand. */
function deferred() {
    let resolve!: () => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<void>((done, fail) => {
        resolve = done;
        reject = fail;
    });

    return { promise, resolve, reject };
}

/**
 * Makes Radix keep closing content mounted, as a browser does while the exit
 * animation runs: jsdom runs no animations, so the content reports one by name
 * and never ends it. Call `exit()` once the dialog is open, before it closes.
 */
function stubExitAnimation() {
    let animation = 'enter';
    const real = window.getComputedStyle.bind(window);

    vi.stubGlobal('getComputedStyle', (element: Element, pseudo?: string | null) =>
        new Proxy(real(element, pseudo), {
            get: (target, key) => {
                if (key === 'animationName') {
                    return animation;
                }

                const value = Reflect.get(target, key, target);

                return typeof value === 'function' ? value.bind(target) : value;
            },
        }),
    );

    return { exit: () => (animation = 'exit') };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

/** Renders the dialog behind a "Publish" trigger and opens it. */
async function openWithTrigger(props: Partial<ReasonDialogProps> = {}) {
    const user = userEvent.setup({ delay: null });
    const onConfirm = props.onConfirm ?? vi.fn();

    render(
        <ReasonDialog
            title="Publish version 7"
            confirmLabel="Publish version 7"
            trigger={<Button>Publish</Button>}
            {...props}
            onConfirm={onConfirm}
        />,
    );

    await user.click(screen.getByRole('button', { name: 'Publish' }));

    return { user, onConfirm, reason: () => screen.getByRole('textbox', { name: 'Reason' }) };
}

const confirmButton = () => screen.getByRole('button', { name: 'Publish version 7' });

describe('ReasonDialog', () => {
    it('opens from its trigger with focus in the labelled reason, and gives focus back on cancel', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ description: 'New runs start on it.' });

        const dialog = screen.getByRole('dialog', { name: 'Publish version 7' });
        expect(dialog).toHaveAccessibleDescription('New runs start on it.');
        expect(reason()).toHaveFocus();
        expect(reason()).not.toHaveAttribute('aria-invalid', 'true');

        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Publish' })).toHaveFocus();
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('sends nothing for an empty or blank reason, and says why beside it', async () => {
        const { user, onConfirm, reason } = await openWithTrigger();

        await user.click(confirmButton());
        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveAttribute('aria-invalid', 'true');
        expect(reason()).toHaveAccessibleDescription('Give a reason.');
        expect(reason()).toHaveFocus();

        await user.type(reason(), '   ');
        await user.click(confirmButton());
        expect(onConfirm).not.toHaveBeenCalled();

        await user.type(reason(), 'Fixes the gate');
        expect(reason()).not.toHaveAttribute('aria-invalid', 'true');
        expect(screen.queryByText('Give a reason.')).not.toBeInTheDocument();
    });

    it('sends the reason trimmed, then closes and gives focus back to its trigger', async () => {
        const { user, onConfirm, reason } = await openWithTrigger();

        await user.type(reason(), '  Fixes the gate  ');
        await user.click(confirmButton());

        expect(onConfirm).toHaveBeenCalledWith('Fixes the gate');
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Publish' })).toHaveFocus();
    });

    it('asks for the minimum length, counted after trimming', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ minLength: 5 });

        await user.type(reason(), '  abc  ');
        await user.click(confirmButton());

        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveAccessibleDescription('Give a reason of at least 5 characters.');

        await user.type(reason(), 'de');
        await user.click(confirmButton());
        expect(onConfirm).toHaveBeenCalledWith('abc  de');
    });

    it('counts towards a maximum and refuses a reason past it', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ maxLength: 10 });

        expect(reason()).toHaveAccessibleDescription('0 of 10 characters');
        await user.type(reason(), ' Too long a reason ');
        expect(screen.getByText('17 of 10 characters')).toBeInTheDocument();

        await user.click(confirmButton());
        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveAccessibleDescription(
            '17 of 10 characters Keep the reason to 10 characters.',
        );
    });

    it('sends with Ctrl+Enter or Cmd+Enter, and Enter alone starts a new line', async () => {
        const { user, onConfirm, reason } = await openWithTrigger();

        await user.type(reason(), 'First line{Enter}second');
        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveValue('First line\nsecond');

        await user.keyboard('{Control>}{Enter}{/Control}');
        expect(onConfirm).toHaveBeenCalledWith('First line\nsecond');
    });

    it('sends with Cmd+Enter', async () => {
        const { user, onConfirm, reason } = await openWithTrigger();

        await user.type(reason(), 'Fixes the gate');
        await user.keyboard('{Meta>}{Enter}{/Meta}');

        expect(onConfirm).toHaveBeenCalledWith('Fixes the gate');
    });

    it('shows that it is working while the confirm is pending, and cannot be closed or sent again', async () => {
        const pending = deferred();
        const onConfirm = vi.fn(() => pending.promise);
        const { user, reason } = await openWithTrigger({ onConfirm });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());

        expect(confirmButton()).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
        expect(screen.getByRole('status')).toHaveTextContent('Working…');

        reason().focus();
        await user.keyboard('{Control>}{Enter}{/Control}');
        await user.keyboard('{Escape}');
        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('dialog')).toBeInTheDocument();

        await act(async () => pending.resolve());
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it("shows a refusal's message, keeps the reason and gives focus back to it", async () => {
        const pending = deferred();
        const { user, reason } = await openWithTrigger({ onConfirm: () => pending.promise });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());
        await act(async () => pending.reject(new Error('Version 7 is already published.')));

        expect(await screen.findByRole('alert')).toHaveTextContent('Version 7 is already published.');
        expect(reason()).toHaveValue('Fixes the gate');
        expect(reason()).toHaveAttribute('aria-invalid', 'true');
        expect(reason()).toHaveAccessibleDescription('Version 7 is already published.');
        expect(reason()).toHaveFocus();
        expect(confirmButton()).toBeEnabled();
        expect(screen.getByRole('status')).toHaveTextContent('');
    });

    it('shows a string refusal as it is, and anything else as a general failure', async () => {
        let refusal: unknown = 'Someone published another version first.';
        const { user, reason } = await openWithTrigger({ onConfirm: () => Promise.reject(refusal) });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());
        expect(await screen.findByRole('alert')).toHaveTextContent('Someone published another version first.');

        refusal = { status: 500 };
        await user.click(confirmButton());
        await waitFor(() =>
            expect(screen.getByRole('alert')).toHaveTextContent("That didn't work. Try again."),
        );
    });

    it('shows a message the host sends while it is open beside the reason', () => {
        const props = { defaultOpen: true, title: 'Publish version 7', confirmLabel: 'Publish version 7', onConfirm: vi.fn() };
        const { rerender } = render(<ReasonDialog {...props} />);

        rerender(<ReasonDialog {...props} error="The reason may not be greater than 255 characters." />);

        const reason = screen.getByRole('textbox', { name: 'Reason' });
        expect(reason).toHaveAttribute('aria-invalid', 'true');
        expect(reason).toHaveAccessibleDescription('The reason may not be greater than 255 characters.');
    });

    it("prefers the host's message to its own when a send is refused", async () => {
        const user = userEvent.setup({ delay: null });
        const refusal = deferred();

        // As an Inertia host does: the errors bag gets the message, and the visit fails.
        function Host() {
            const [error, setError] = useState<string | null>(null);

            return (
                <ReasonDialog
                    defaultOpen
                    title="Publish version 7"
                    confirmLabel="Publish version 7"
                    error={error}
                    onConfirm={() => {
                        setError('The reason must be at least 20 characters.');

                        return refusal.promise;
                    }}
                />
            );
        }

        render(<Host />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'Too short');
        await user.click(confirmButton());
        await act(async () => refusal.reject({ status: 422 }));

        expect(reason).toHaveAccessibleDescription('The reason must be at least 20 characters.');
        expect(screen.getByRole('alert')).toHaveTextContent('The reason must be at least 20 characters.');
    });

    it('ignores a message the host still holds from an earlier attempt when it opens', () => {
        render(
            <ReasonDialog
                defaultOpen
                title="Publish version 7"
                confirmLabel="Publish version 7"
                error="The reason must be at least 20 characters."
                onConfirm={vi.fn()}
            />,
        );

        expect(screen.getByRole('textbox', { name: 'Reason' })).not.toHaveAttribute('aria-invalid', 'true');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it("shows the host's message again when the next send is refused, even though it has not changed", async () => {
        const user = userEvent.setup({ delay: null });
        const refusal = deferred();

        render(
            <ReasonDialog
                defaultOpen
                title="Publish version 7"
                confirmLabel="Publish version 7"
                error="The reason must be at least 20 characters."
                onConfirm={() => refusal.promise}
            />,
        );

        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'Still too short');
        await user.click(confirmButton());
        await act(async () => refusal.reject({ status: 422 }));

        expect(reason).toHaveAccessibleDescription('The reason must be at least 20 characters.');
    });

    it('styles its confirm as destructive for the destructive variant', async () => {
        await openWithTrigger({ variant: 'destructive' });

        expect(confirmButton()).toHaveClass('bg-destructive');
    });

    it('opens empty again after a refusal and a cancel', async () => {
        const { user, reason } = await openWithTrigger({ onConfirm: () => Promise.reject(new Error('No.')) });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());
        await screen.findByRole('alert');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await user.click(screen.getByRole('button', { name: 'Publish' }));

        expect(reason()).toHaveValue('');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('works controlled, telling its host when it opens and closes', async () => {
        const user = userEvent.setup({ delay: null });
        const onOpenChange = vi.fn();
        const onConfirm = vi.fn();

        function Host() {
            const [open, setOpen] = useState(false);

            return (
                <>
                    <Button onClick={() => setOpen(true)}>Roll back</Button>
                    <ReasonDialog
                        open={open}
                        onOpenChange={(next) => {
                            onOpenChange(next);
                            setOpen(next);
                        }}
                        title="Roll back to version 3"
                        confirmLabel="Roll back to version 3"
                        variant="destructive"
                        onConfirm={onConfirm}
                    />
                </>
            );
        }

        render(<Host />);

        await user.click(screen.getByRole('button', { name: 'Roll back' }));
        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveFocus();

        await user.keyboard('{Escape}');
        expect(onOpenChange).toHaveBeenLastCalledWith(false);
        expect(screen.getByRole('button', { name: 'Roll back' })).toHaveFocus();

        await user.click(screen.getByRole('button', { name: 'Roll back' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Version 4 broke the gate');
        await user.click(screen.getByRole('button', { name: 'Roll back to version 3' }));

        expect(onConfirm).toHaveBeenCalledWith('Version 4 broke the gate');
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });

    it('lets its host move focus when it closes', async () => {
        const onCloseAutoFocus = vi.fn((event: Event) => event.preventDefault());
        const { user } = await openWithTrigger({ onCloseAutoFocus });

        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onCloseAutoFocus).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Publish' })).not.toHaveFocus();
    });

    it('takes its own labels', async () => {
        const user = userEvent.setup({ delay: null });

        render(
            <ReasonDialog
                defaultOpen
                title="Archive the flow"
                confirmLabel="Archive"
                cancelLabel="Keep it"
                reasonLabel="Why archive it?"
                placeholder="It was replaced by…"
                onConfirm={vi.fn()}
            />,
        );

        const reason = screen.getByRole('textbox', { name: 'Why archive it?' });
        expect(reason).toHaveAttribute('placeholder', 'It was replaced by…');
        await user.click(screen.getByRole('button', { name: 'Keep it' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('keeps a long reason from pushing the title and buttons off screen', async () => {
        const { reason } = await openWithTrigger();

        // A class check: jsdom lays nothing out. The Storybook build measures it in a browser.
        expect(reason().className).toMatch(/(^|\s)max-h-\S+/);
        // In a short window too: the cap follows the viewport's height, so the buttons fit below it.
        expect(reason().className).toMatch(/(^|\s)max-h-\[min\([^\]]*dvh\)\]/);
        expect(reason()).toHaveClass('overflow-y-auto');
        expect(screen.getByRole('dialog').className).toMatch(/(^|\s)max-h-\S+/);
        expect(screen.getByRole('dialog')).toHaveClass('overflow-y-auto');
    });

    it('starts each opening afresh: closed during a confirm, it reopens idle, and the old confirm cannot close it', async () => {
        const user = userEvent.setup({ delay: null });
        const first = deferred();
        const onOpenChange = vi.fn();
        const props = {
            title: 'Roll back to version 3',
            confirmLabel: 'Roll back to version 3',
            onConfirm: vi.fn().mockReturnValueOnce(first.promise),
            onOpenChange,
        };
        const { rerender } = render(<ReasonDialog {...props} open />);

        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Version 4 broke the gate');
        await user.click(screen.getByRole('button', { name: 'Roll back to version 3' }));
        expect(screen.getByRole('status')).toHaveTextContent('Working…');

        rerender(<ReasonDialog {...props} open={false} />);
        rerender(<ReasonDialog {...props} open />);

        expect(screen.getByRole('status')).toHaveTextContent('');
        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('');
        expect(screen.getByRole('button', { name: 'Roll back to version 3' })).toBeEnabled();

        await act(async () => first.resolve());

        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(onOpenChange).not.toHaveBeenCalledWith(false);
    });

    it('ignores a trigger that is not an element, such as text', () => {
        render(
            <ReasonDialog
                defaultOpen
                trigger={'Publish' as unknown as ReactElement}
                title="Publish version 7"
                confirmLabel="Publish version 7"
                onConfirm={vi.fn()}
            />,
        );

        expect(screen.getByRole('dialog', { name: 'Publish version 7' })).toBeInTheDocument();
    });

    it.each([false, null] as const)('gives focus back to its opener when its trigger is %s', async (trigger) => {
        const user = userEvent.setup({ delay: null });

        function Host() {
            const [open, setOpen] = useState(false);

            return (
                <>
                    <Button onClick={() => setOpen(true)}>Archive</Button>
                    <ReasonDialog
                        open={open}
                        onOpenChange={setOpen}
                        trigger={trigger}
                        title="Archive the flow"
                        confirmLabel="Archive the flow"
                        onConfirm={vi.fn()}
                    />
                </>
            );
        }

        render(<Host />);
        await user.click(screen.getByRole('button', { name: 'Archive' }));
        await user.keyboard('{Escape}');

        expect(screen.getByRole('button', { name: 'Archive' })).toHaveFocus();
    });

    it('disables its close button while the confirm is pending', async () => {
        const pending = deferred();
        const { user, reason } = await openWithTrigger({ onConfirm: () => pending.promise });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());

        expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
        await act(async () => pending.resolve());
    });

    it('counts characters as Laravel does, not UTF-16 units', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ minLength: 3, maxLength: 5 });

        await user.paste('😀😀');
        await user.click(confirmButton());

        expect(onConfirm).not.toHaveBeenCalled();
        expect(screen.getByText('2 of 5 characters')).toBeInTheDocument();

        reason().focus();
        await user.paste('😀😀😀');
        expect(screen.getByText('5 of 5 characters')).toBeInTheDocument();
        await user.click(confirmButton());

        expect(onConfirm).toHaveBeenCalledWith('😀😀😀😀😀');
    });

    it('marks the form busy while the confirm is pending, not the dialog that holds its status', async () => {
        const pending = deferred();
        const { user, reason } = await openWithTrigger({ onConfirm: () => pending.promise });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());

        expect(reason().closest('form')).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-busy');
        await act(async () => pending.resolve());
    });

    it('marks the reason as required', async () => {
        const { reason } = await openWithTrigger();

        expect(reason()).toBeRequired();
    });

    it('sends once when Confirm is pressed again as the dialog fades out', async () => {
        const { exit } = stubExitAnimation();
        const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
        const onConfirm = vi.fn();

        render(
            <ReasonDialog
                title="Publish version 7"
                confirmLabel="Publish version 7"
                trigger={<Button>Publish</Button>}
                onConfirm={onConfirm}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Publish' }));
        exit();
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');
        const confirm = screen.getByRole('button', { name: 'Publish version 7' });

        await user.click(confirm);
        await waitFor(() =>
            expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed'),
        );
        await user.click(confirm);

        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('starts afresh when reopened as it fades out: not working, no old reason, and the old confirm cannot close it', async () => {
        const { exit } = stubExitAnimation();
        const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
        const first = deferred();
        const onOpenChange = vi.fn();
        const props = {
            title: 'Roll back to version 3',
            confirmLabel: 'Roll back to version 3',
            onConfirm: vi.fn().mockReturnValueOnce(first.promise),
            onOpenChange,
        };
        const { rerender } = render(<ReasonDialog {...props} open />);

        exit();
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Version 4 broke the gate');
        await user.click(screen.getByRole('button', { name: 'Roll back to version 3' }));
        expect(screen.getByRole('status')).toHaveTextContent('Working…');

        rerender(<ReasonDialog {...props} open={false} />);
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
        rerender(<ReasonDialog {...props} open />);

        expect(screen.getByRole('status')).toHaveTextContent('');
        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('');
        expect(screen.getByRole('button', { name: 'Roll back to version 3' })).toBeEnabled();

        await act(async () => first.resolve());

        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        expect(onOpenChange).not.toHaveBeenCalledWith(false);
    });

    it('puts focus in the new reason when it reopens as it fades out', () => {
        const { exit } = stubExitAnimation();
        const props = { title: 'Publish version 7', confirmLabel: 'Publish version 7', onConfirm: vi.fn() };
        const { rerender } = render(<ReasonDialog {...props} open />);

        exit();
        rerender(<ReasonDialog {...props} open={false} />);
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
        rerender(<ReasonDialog {...props} open />);

        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveFocus();
    });

    it('can send again when its host keeps it open after a confirm resolves', async () => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn();

        render(<ReasonDialog open onOpenChange={() => {}} title="Add a note" confirmLabel="Add the note" onConfirm={onConfirm} />);

        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'First note');
        await user.click(screen.getByRole('button', { name: 'Add the note' }));
        await user.click(screen.getByRole('button', { name: 'Add the note' }));

        expect(onConfirm).toHaveBeenCalledTimes(2);
    });

    it("shows a refusal's own words, not a host message unchanged since the send", async () => {
        const user = userEvent.setup({ delay: null });
        const refusal = deferred();

        render(
            <ReasonDialog
                defaultOpen
                title="Publish version 7"
                confirmLabel="Publish version 7"
                error="The reason must be at least 20 characters."
                onConfirm={() => refusal.promise}
            />,
        );

        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'The gate now asks who owns the changed files.');
        await user.click(confirmButton());
        await act(async () => refusal.reject(new Error('The server failed. Try again.')));

        expect(reason).toHaveAccessibleDescription('The server failed. Try again.');
    });

    it("shows a later refusal's own words after a host message in the same opening", async () => {
        const user = userEvent.setup({ delay: null });
        const refusals = [deferred(), deferred()];

        // A 422 fills the errors bag; a later 500 leaves the bag as it was, as Inertia does.
        function Host() {
            const [error, setError] = useState<string | null>(null);
            const [sends, setSends] = useState(0);

            return (
                <ReasonDialog
                    defaultOpen
                    title="Publish version 7"
                    confirmLabel="Publish version 7"
                    error={error}
                    onConfirm={() => {
                        setSends(sends + 1);

                        if (sends === 0) {
                            setError('The reason must be at least 20 characters.');
                        }

                        return refusals[sends].promise;
                    }}
                />
            );
        }

        render(<Host />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'Too short');
        await user.click(confirmButton());
        await act(async () => refusals[0].reject({ status: 422 }));
        expect(reason).toHaveAccessibleDescription('The reason must be at least 20 characters.');

        await user.type(reason, ', now long enough to pass');
        await user.click(confirmButton());
        await act(async () => refusals[1].reject(new Error('The server failed. Try again.')));

        expect(reason).toHaveAccessibleDescription('The server failed. Try again.');
    });
});
