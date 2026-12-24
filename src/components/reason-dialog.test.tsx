import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startTransition, useState } from 'react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { holdFadeOut, renderBetweenClickListeners } from '../test-support';
import { Button } from './button';
import { ReasonDialog } from './reason-dialog';
import type { ReasonDialogLabels, ReasonDialogProps } from './reason-dialog';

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
 * and never ends it. Call `exit()` once the dialog is open, before it closes,
 * and `done()` for a close that unmounts at once, as with no animation.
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

    return { exit: () => (animation = 'exit'), done: () => (animation = 'none') };
}

/** What `onConfirm` gets after the reason: the send's signal, which aborts if the send is abandoned. */
const SENT = { signal: expect.any(AbortSignal) };

const FAILED = "That didn't work. Try again.";

/** A thenable that never settles, as a request that hangs, or an Inertia visit that fails on a 500. */
const never = () => ({ then() {} }) as unknown as PromiseLike<void>;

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

        expect(onConfirm).toHaveBeenCalledWith('Fixes the gate', SENT);
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Publish' })).toHaveFocus();
        // A send that resolved is not abandoned by the close that follows it.
        expect(vi.mocked(onConfirm).mock.calls[0][1].signal.aborted).toBe(false);
    });

    it('asks for the minimum length, counted after trimming', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ minLength: 5 });

        await user.type(reason(), '  abc  ');
        await user.click(confirmButton());

        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveAccessibleDescription('Give a reason of at least 5 characters.');

        await user.type(reason(), 'de');
        await user.click(confirmButton());
        expect(onConfirm).toHaveBeenCalledWith('abc  de', SENT);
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
        expect(onConfirm).toHaveBeenCalledWith('First line\nsecond', SENT);
    });

    it('sends with Cmd+Enter', async () => {
        const { user, onConfirm, reason } = await openWithTrigger();

        await user.type(reason(), 'Fixes the gate');
        await user.keyboard('{Meta>}{Enter}{/Meta}');

        expect(onConfirm).toHaveBeenCalledWith('Fixes the gate', SENT);
    });

    it('shows that it is working while the confirm is pending, and cannot be sent again', async () => {
        const pending = deferred();
        const onConfirm = vi.fn(() => pending.promise);
        const { user, reason } = await openWithTrigger({ onConfirm });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());

        expect(confirmButton()).toBeDisabled();
        expect(screen.getByRole('status')).toHaveTextContent('Working…');
        // The reason sent cannot change while it is pending; the contrast test checks that it looks read-only.
        expect(reason()).toHaveAttribute('readonly');
        await user.type(reason(), ' and more');
        expect(reason()).toHaveValue('Fixes the gate');

        reason().focus();
        await user.keyboard('{Control>}{Enter}{/Control}');
        fireEvent.submit(reason().closest('form') as HTMLFormElement);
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
        // Past the next frame and 500ms after the refusal: a new press.
        await act(() => new Promise((done) => setTimeout(done, 600)));
        await user.click(confirmButton());
        await waitFor(() =>
            expect(screen.getByRole('alert')).toHaveTextContent("That didn't work. Try again."),
        );
    });

    it('shows no host message that changes before this opening has sent', () => {
        const props = { defaultOpen: true, title: 'Publish version 7', confirmLabel: 'Publish version 7', onConfirm: vi.fn() };
        const { rerender } = render(<ReasonDialog {...props} />);

        // Nothing this opening sent can have caused it: it belongs to an earlier send or another action.
        rerender(<ReasonDialog {...props} error="The reason may not be greater than 255 characters." />);

        const reason = screen.getByRole('textbox', { name: 'Reason' });
        expect(reason).not.toHaveAttribute('aria-invalid', 'true');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it("shows no late host message from a send abandoned in an earlier opening, from a host that ignores the signal", async () => {
        const user = userEvent.setup({ delay: null });
        const first = deferred();

        // A host that sets its errors from the 422 however late it comes, without `if (!signal.aborted)`.
        function Host() {
            const [error, setError] = useState<string | null>(null);

            return (
                <ReasonDialog
                    title="Publish version 7"
                    confirmLabel="Publish version 7"
                    trigger={<Button>Publish</Button>}
                    error={error}
                    onConfirm={async () => {
                        try {
                            await first.promise;
                        } catch (failure) {
                            setError('The reason must be at least 20 characters.');
                            throw failure;
                        }
                    }}
                />
            );
        }

        render(<Host />);
        await user.click(screen.getByRole('button', { name: 'Publish' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Too short');
        await user.click(confirmButton());
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await user.click(screen.getByRole('button', { name: 'Publish' }));
        await act(async () => first.reject({ status: 422 }));

        expect(screen.getByRole('textbox', { name: 'Reason' })).not.toHaveAttribute('aria-invalid', 'true');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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

    it('shows no host message from before it opened, even when a send is refused with no words of its own', async () => {
        const user = userEvent.setup({ delay: null });
        const refusal = deferred();

        // The message belongs to an earlier opening or another action; this send failed for another reason.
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
        await act(async () => refusal.reject({ status: 500 }));

        expect(reason).toHaveAccessibleDescription(FAILED);
    });

    it("shows the general failure, not an earlier send's host message, when a later send in the same opening is refused with no words", async () => {
        const user = userEvent.setup({ delay: null });
        const refusals = [deferred(), deferred()];

        // A 422 fills the errors bag; a later 500 leaves it as it was, as Inertia does, and rejects with no words.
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
        await act(async () => refusals[1].reject({ status: 500 }));

        expect(reason).toHaveAccessibleDescription(FAILED);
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

        expect(onConfirm).toHaveBeenCalledWith('Version 4 broke the gate', SENT);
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

    it('opens holding its defaultReason as each opening starts it, with the caret after it', () => {
        const props = { title: 'Save version 4', confirmLabel: 'Save version 4', onConfirm: vi.fn() };
        const { rerender } = render(<ReasonDialog {...props} defaultReason="A file" open />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });

        expect(reason).toHaveValue('A file');
        expect(reason).toHaveFocus();
        expect(reason).toHaveProperty('selectionStart', 6);
        expect(reason).not.toHaveAttribute('aria-invalid', 'true');

        // Read as an opening starts: a change while it is open leaves the reason alone.
        rerender(<ReasonDialog {...props} defaultReason="Another file" open />);
        expect(reason).toHaveValue('A file');

        rerender(<ReasonDialog {...props} defaultReason="Another file" open={false} />);
        rerender(<ReasonDialog {...props} defaultReason="Another file" open />);
        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('Another file');
    });

    it('reopens holding the reason its host kept from a refused save, and nothing else from that opening', async () => {
        // As a host does that closes the dialog when the server refuses another field, and shows the errors on its form.
        const user = userEvent.setup({ delay: null });
        const saves: string[] = [];
        let refuse!: (reason: unknown) => void;

        function Host() {
            const [open, setOpen] = useState(false);
            const [kept, setKept] = useState('');

            return (
                <>
                    <Button onClick={() => setOpen(true)}>Save new version</Button>
                    <ReasonDialog
                        open={open}
                        onOpenChange={setOpen}
                        defaultReason={kept}
                        title="Save a new version"
                        confirmLabel="Save"
                        onConfirm={(reason) => {
                            saves.push(reason);

                            return new Promise<void>((_, fail) => {
                                refuse = (errors) => {
                                    setKept(reason);
                                    setOpen(false);
                                    fail(errors);
                                };
                            });
                        }}
                    />
                </>
            );
        }

        render(<Host />);
        await user.click(screen.getByRole('button', { name: 'Save new version' }));
        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('');
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), '  A file ');
        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(screen.getByRole('status')).toHaveTextContent('Working…');
        await act(async () => refuse({ reason: 'Not this one.', name: 'The name is taken.' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        await user.click(screen.getByRole('button', { name: 'Save new version' }));

        const reason = screen.getByRole('textbox', { name: 'Reason' });
        expect(reason).toHaveValue('A file');
        expect(reason).toHaveFocus();
        expect(reason).toHaveProperty('selectionStart', 6);
        expect(reason).not.toHaveAttribute('aria-invalid', 'true');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('');
        expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();

        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(saves).toEqual(['A file', 'A file']);
    });

    it('empties a defaultReason, as any reason, after a resolved send that keeps it open', async () => {
        const user = userEvent.setup({ delay: null });

        const onConfirm = vi.fn();

        render(<ReasonDialog defaultOpen keepOpen defaultReason="Note" title="Add a note" confirmLabel="Add the note" onConfirm={onConfirm} />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });

        await user.click(screen.getByRole('button', { name: 'Add the note' }));

        expect(onConfirm).toHaveBeenCalledWith('Note', SENT);
        await waitFor(() => expect(reason).toHaveValue(''));
    });

    it('takes its built-in words from labels, and keeps the English for each it is not given', async () => {
        const labels: ReasonDialogLabels = {
            failed: 'Cela n’a pas marché. Réessayez.',
            counter: (length, maxLength) => `${length} caractères sur ${maxLength}`,
            tooShort: (minLength, invisibleNote) => `Donnez une raison d’au moins ${minLength} caractères.${invisibleNote === null ? '' : ` ${invisibleNote}`}`,
            invisibleNote: 'Les caractères invisibles ne comptent pas.',
            tooLong: (maxLength) => `Pas plus de ${maxLength} caractères.`,
            working: 'En cours…',
            sent: 'Envoyée.',
            close: 'Fermer',
        };
        const pending = deferred();
        const onConfirm = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
        const { user, reason } = await openWithTrigger({ minLength: 5, maxLength: 10, keepOpen: true, labels, onConfirm });

        expect(screen.getByText('0 caractères sur 10')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Fermer' })).toBeInTheDocument();

        await user.type(reason(), 'Oui');
        await user.click(confirmButton());
        expect(screen.getByRole('alert')).toHaveTextContent('Donnez une raison d’au moins 5 caractères.');

        fireEvent.change(reason(), { target: { value: 'Oui\u200B\u200B' } });
        expect(screen.getByRole('alert')).toHaveTextContent('Donnez une raison d’au moins 5 caractères. Les caractères invisibles ne comptent pas.');

        fireEvent.change(reason(), { target: { value: 'Beaucoup trop long' } });
        expect(screen.getByRole('alert')).toHaveTextContent('Pas plus de 10 caractères.');

        fireEvent.change(reason(), { target: { value: 'Correct' } });
        await user.click(confirmButton());
        expect(screen.getByRole('status')).toHaveTextContent('En cours…');
        await act(async () => pending.reject({ status: 500 }));
        expect(screen.getByRole('alert')).toHaveTextContent('Cela n’a pas marché. Réessayez.');

        fireEvent.change(reason(), { target: { value: 'Correct!' } });
        await user.click(confirmButton());
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Envoyée.'));
    });

    it('keeps the English for each built-in word its labels leave out', async () => {
        const { user, reason } = await openWithTrigger({ maxLength: 10, labels: { counter: (length) => `${length} caractères` } });

        expect(screen.getByText('0 caractères')).toBeInTheDocument();
        await user.click(confirmButton());
        expect(reason()).toHaveAccessibleDescription('0 caractères Give a reason.');
        expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    });

    it("gives a host's tooShort its note on characters that draw nothing, to join as the host's language does", async () => {
        const tooShort = vi.fn((_minLength: number, invisibleNote: string | null) => `理由を書いてください。${invisibleNote ?? ''}`);
        const { user, reason } = await openWithTrigger({ labels: { tooShort, invisibleNote: '見えない文字は数えません。' } });

        await user.click(confirmButton());
        expect(reason()).toHaveAccessibleDescription('理由を書いてください。');
        expect(tooShort).toHaveBeenLastCalledWith(1, null);

        fireEvent.change(reason(), { target: { value: '\u200B' } });
        expect(reason()).toHaveAccessibleDescription('理由を書いてください。見えない文字は数えません。');
        expect(tooShort).toHaveBeenLastCalledWith(1, '見えない文字は数えません。');
    });

    it('gives its labels the limits as numbers, whatever the host passes', async () => {
        const labels = {
            counter: vi.fn((length: number, maxLength: number) => `${length}/${maxLength}`),
            tooShort: vi.fn(() => 'Trop court.'),
            tooLong: vi.fn(() => 'Trop long.'),
        };
        const { user, reason } = await openWithTrigger({ minLength: '5' as unknown as number, maxLength: '10' as unknown as number, labels });

        await user.type(reason(), 'Oui');
        await user.click(confirmButton());
        expect(labels.counter).toHaveBeenLastCalledWith(3, 10);
        expect(labels.tooShort).toHaveBeenLastCalledWith(5, null);

        fireEvent.change(reason(), { target: { value: 'Beaucoup trop long' } });
        expect(labels.tooLong).toHaveBeenLastCalledWith(10);
        expect(screen.getByText('18/10')).toBeInTheDocument();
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
        // A host that closes the dialog during a send abandons it.
        expect(props.onConfirm.mock.calls[0][1].signal.aborted).toBe(true);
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

        expect(onConfirm).toHaveBeenCalledWith('😀😀😀😀😀', SENT);
    });

    it('marks the form busy while the confirm is pending, and keeps its status outside anything busy', async () => {
        const pending = deferred();
        const { user, reason } = await openWithTrigger({ onConfirm: () => pending.promise });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());

        expect(reason().closest('form')).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-busy');
        // A busy region's changes may be held back until it is no longer busy, so "Working…" would not be read.
        expect(screen.getByRole('status')).toHaveTextContent('Working…');
        expect(screen.getByRole('status').closest('[aria-busy="true"]')).toBeNull();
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

    it('stays open, and sends, when the button beside it is pressed again as it fades out after Cancel', async () => {
        // As Mill's Retire does: a button beside the dialog opens it, and the host holds its open state.
        onTestFinished(holdFadeOut());
        onTestFinished(renderBetweenClickListeners());
        const user = userEvent.setup();
        const onConfirm = vi.fn();

        function Host() {
            const [open, setOpen] = useState(false);

            return (
                <>
                    <Button onClick={() => setOpen(true)}>Retire</Button>
                    <ReasonDialog open={open} onOpenChange={setOpen} title="Retire coder" confirmLabel="Retire coder" onConfirm={onConfirm} />
                </>
            );
        }

        render(<Host />);
        const retire = screen.getByRole('button', { name: 'Retire' });

        await user.click(retire);
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
        // Radix holds the press until its click, which opens the dialog again.
        await user.click(retire);

        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Still in use');
        await user.click(screen.getByRole('button', { name: 'Retire coder' }));
        expect(onConfirm).toHaveBeenCalledWith('Still in use', SENT);
    });

    it('stays open when its trigger is pressed again as it fades out after Cancel', async () => {
        onTestFinished(holdFadeOut());
        onTestFinished(renderBetweenClickListeners());
        const user = userEvent.setup();

        render(<ReasonDialog title="Publish version 7" confirmLabel="Publish version 7" trigger={<Button>Publish</Button>} onConfirm={vi.fn()} />);
        const publish = screen.getByRole('button', { name: 'Publish' });

        await user.click(publish);
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
        await user.click(publish);

        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveFocus();
    });

    it('holds its defaultReason as it is then, with the caret after it, when it reopens as it fades out', async () => {
        const user = userEvent.setup({ delay: null });
        const { exit } = stubExitAnimation();
        const props = { title: 'Save version 4', confirmLabel: 'Save version 4', onConfirm: vi.fn() };
        const { rerender } = render(<ReasonDialog {...props} defaultReason="A file" open />);

        await user.type(screen.getByRole('textbox', { name: 'Reason' }), ' and more');
        exit();
        rerender(<ReasonDialog {...props} defaultReason="Another file" open={false} />);
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
        rerender(<ReasonDialog {...props} defaultReason="Another file" open />);

        const reason = screen.getByRole('textbox', { name: 'Reason' });
        expect(reason).toHaveValue('Another file');
        expect(reason).toHaveFocus();
        expect(reason).toHaveProperty('selectionStart', 12);
    });

    it('stays open, emptied, for another reason after each resolved send when it keeps open', async () => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn();

        render(<ReasonDialog defaultOpen keepOpen title="Add a note" confirmLabel="Add the note" onConfirm={onConfirm} />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });

        await user.type(reason, 'First note');
        await user.click(screen.getByRole('button', { name: 'Add the note' }));
        await waitFor(() => expect(reason).toHaveValue(''));
        expect(reason).toHaveFocus();
        expect(screen.getByRole('dialog')).toBeInTheDocument();

        await user.type(reason, 'Second note');
        await user.click(screen.getByRole('button', { name: 'Add the note' }));

        expect(onConfirm.mock.calls.map(([sent]) => sent)).toEqual(['First note', 'Second note']);
    });

    it('sends once per opening when its host keeps it open without keepOpen', async () => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn();

        render(<ReasonDialog open onOpenChange={() => {}} title="Add a note" confirmLabel="Add the note" onConfirm={onConfirm} />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });

        await user.type(reason, 'First note');
        await user.click(screen.getByRole('button', { name: 'Add the note' }));
        await user.click(screen.getByRole('button', { name: 'Add the note' }));
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });

        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Add the note' })).toBeDisabled();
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

    it.each([
        ['at once', (close: () => void) => close()],
        ['a microtask later', (close: () => void) => queueMicrotask(close)],
        ['in a transition', (close: () => void) => startTransition(close)],
        ['50ms later', (close: () => void) => void setTimeout(close, 50)],
    ])('sends once when its host closes it %s and Confirm is pressed again', async (_, later) => {
        const { exit } = stubExitAnimation();
        const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
        const onConfirm = vi.fn();

        function Host() {
            const [open, setOpen] = useState(true);

            return (
                <ReasonDialog
                    open={open}
                    onOpenChange={(next) => later(() => setOpen(next))}
                    title="Publish version 7"
                    confirmLabel="Publish version 7"
                    onConfirm={onConfirm}
                />
            );
        }

        render(<Host />);
        exit();
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        const confirm = confirmButton();
        const pressAgain = async () => {
            await user.click(confirm);
            fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
        };

        await user.type(reason, 'Fixes the gate');
        await user.click(confirm);
        await waitFor(() => expect(screen.getByRole('status', { hidden: true })).toHaveTextContent(''));
        // Before its host has closed it, or as it does.
        await pressAgain();
        await waitFor(() =>
            expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed'),
        );
        // As it fades out.
        await pressAgain();

        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('sends nothing when Confirm is pressed after Cancel, as the dialog fades out', async () => {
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
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        const confirm = confirmButton();
        await user.type(reason, 'Fixes the gate');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');

        await user.click(confirm);
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });

        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('ignores a held Ctrl+Enter after a refusal', async () => {
        const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));
        const { user, reason } = await openWithTrigger({ onConfirm });

        await user.type(reason(), 'Fixes the gate');
        fireEvent.keyDown(reason(), { key: 'Enter', ctrlKey: true });
        await screen.findByRole('alert');
        // The key stays down: each repeat is a keydown with `repeat` set.
        fireEvent.keyDown(reason(), { key: 'Enter', ctrlKey: true, repeat: true });
        fireEvent.keyDown(reason(), { key: 'Enter', ctrlKey: true, repeat: true });
        await act(async () => {});

        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('ignores a held Ctrl+Enter after a success that keeps it open, even once a new note is typed', async () => {
        const onConfirm = vi.fn();

        render(<ReasonDialog defaultOpen keepOpen title="Add a note" confirmLabel="Add the note" onConfirm={onConfirm} />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        fireEvent.change(reason, { target: { value: 'First note' } });
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
        await waitFor(() => expect(reason).toHaveValue(''));
        // Only the key's repeat stands between this keydown and a second send: the dialog is open,
        // nothing is pending, and the reason holds new text.
        fireEvent.change(reason, { target: { value: 'Second note' } });
        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true, repeat: true });
        await act(async () => {});

        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(reason).toHaveValue('Second note');
    });

    it('ignores a press while the reason a kept-open send emptied is untouched, and says the send went', async () => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn();

        render(<ReasonDialog defaultOpen keepOpen title="Add a note" confirmLabel="Add the note" onConfirm={onConfirm} />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        const add = screen.getByRole('button', { name: 'Add the note' });

        await user.type(reason, 'First note');
        await user.click(add);
        await waitFor(() => expect(reason).toHaveValue(''));
        expect(screen.getByRole('status')).toHaveTextContent('Sent.');

        // A second press that lands just after a fast send asks for no reason.
        await user.click(add);
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(reason).not.toHaveAttribute('aria-invalid', 'true');

        // Once touched, the reason is checked again, and the status says nothing old.
        await user.type(reason, ' ');
        expect(screen.getByRole('status')).toHaveTextContent('');
        await user.click(add);
        expect(reason).toHaveAccessibleDescription('Give a reason.');
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('sends again once keepOpen is turned on after a resolved send, its reason emptied', async () => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn();
        const props = { open: true, onOpenChange: () => {}, title: 'Add a note', confirmLabel: 'Add the note', onConfirm };
        const { rerender } = render(<ReasonDialog {...props} />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });

        await user.type(reason, 'First note');
        await user.click(screen.getByRole('button', { name: 'Add the note' }));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Add the note' })).toBeDisabled());

        rerender(<ReasonDialog {...props} keepOpen />);
        await waitFor(() => expect(reason).toHaveValue(''));
        await user.type(reason, 'Second note');
        await user.click(screen.getByRole('button', { name: 'Add the note' }));

        expect(onConfirm.mock.calls.map(([sent]) => sent)).toEqual(['First note', 'Second note']);
    });

    it('sends nothing after Cancel with nothing pending, while its host has yet to close the dialog', async () => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn();
        const closing = deferred();

        // A host that closes late, as after a visit or in a transition; the test says when.
        function Host() {
            const [open, setOpen] = useState(true);

            return (
                <ReasonDialog
                    open={open}
                    onOpenChange={(next) => void closing.promise.then(() => setOpen(next))}
                    title="Publish version 7"
                    confirmLabel="Publish version 7"
                    onConfirm={onConfirm}
                />
            );
        }

        render(<Host />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'Fixes the gate');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        expect(confirmButton()).toBeDisabled();
        fireEvent.click(confirmButton());
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
        fireEvent.submit(reason.closest('form') as HTMLFormElement);
        await act(async () => {});
        expect(onConfirm).not.toHaveBeenCalled();

        await act(async () => closing.resolve());
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it.each([
        ['Cancel', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
        ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
        ['its close button', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Close' }))],
    ])('sends once when a pending send is left with %s and its host has yet to close the dialog', async (_, leave) => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn((_reason: string, _sent: { signal: AbortSignal }) => never());
        const closing = deferred();

        function Host() {
            const [open, setOpen] = useState(true);

            return (
                <ReasonDialog
                    open={open}
                    onOpenChange={(next) => void closing.promise.then(() => setOpen(next))}
                    title="Publish version 7"
                    confirmLabel="Publish version 7"
                    onConfirm={onConfirm}
                />
            );
        }

        render(<Host />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'Fixes the gate');
        await user.click(confirmButton());
        await leave(user);

        expect(onConfirm.mock.calls[0][1].signal.aborted).toBe(true);
        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        expect(confirmButton()).toBeDisabled();
        fireEvent.click(confirmButton());
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
        await act(async () => {});
        expect(onConfirm).toHaveBeenCalledTimes(1);

        await act(async () => closing.resolve());
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('sends again after Cancel only once the reason is edited, when its host keeps the dialog open', async () => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn();

        render(<ReasonDialog open onOpenChange={() => {}} title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'Fixes the gate');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(confirmButton()).toBeDisabled();
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
        expect(onConfirm).not.toHaveBeenCalled();

        await user.type(reason, '.');
        expect(confirmButton()).toBeEnabled();
        await user.click(confirmButton());

        expect(onConfirm).toHaveBeenCalledWith('Fixes the gate.', SENT);
    });

    it('gives focus back to its opener after it is reopened as it fades out, then closed', async () => {
        const { exit, done } = stubExitAnimation();
        const props = { title: 'Archive the flow', confirmLabel: 'Archive the flow', onConfirm: vi.fn() };

        function Page({ open }: { open: boolean }) {
            return (
                <>
                    <Button>Archive</Button>
                    <ReasonDialog {...props} open={open} onOpenChange={() => {}} />
                </>
            );
        }

        const { rerender } = render(<Page open={false} />);
        const archive = screen.getByRole('button', { name: 'Archive' });
        archive.focus();

        rerender(<Page open />);
        exit();
        rerender(<Page open={false} />);
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
        // The new opening's form replaces the focused field, so focus is on the body as it reopens.
        rerender(<Page open />);
        done();
        rerender(<Page open={false} />);

        expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
        // Radix gives focus back a task after the content unmounts.
        await waitFor(() => expect(archive).toHaveFocus());
    });

    it.each([
        ['Cancel', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
        ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
        ['its close button', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Close' }))],
    ])('abandons a send that never settles with %s: it closes, aborts the signal and gives focus back', async (_, leave) => {
        const onConfirm = vi.fn((_reason: string, _sent: { signal: AbortSignal }) => never());
        const { user, reason } = await openWithTrigger({ onConfirm });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());
        expect(screen.getByRole('status')).toHaveTextContent('Working…');

        await leave(user);

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Publish' })).toHaveFocus();
        expect(onConfirm.mock.calls[0][1].signal.aborted).toBe(true);
    });

    it("drops an abandoned send's result: its later refusal changes nothing in the next opening", async () => {
        const first = deferred();
        const onConfirm = vi.fn().mockReturnValueOnce(first.promise);
        const { user, reason } = await openWithTrigger({ onConfirm });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await user.click(screen.getByRole('button', { name: 'Publish' }));
        await act(async () => first.reject(new Error('The server failed.')));

        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('');
        expect(confirmButton()).toBeEnabled();
    });

    it('keeps a pending send when the pointer goes down outside the dialog', async () => {
        const pending = deferred();
        const { user, reason } = await openWithTrigger({ onConfirm: () => pending.promise });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());
        await act(async () => {
            fireEvent.pointerDown(document.body);
        });

        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('Working…');
        await act(async () => pending.resolve());
    });

    it.each([
        ['an object', { text: 'The server failed.' }],
        ['null', null],
    ])('stays usable when a refusal carries %s as its message', async (_, message) => {
        const refusal = deferred();
        const { user, reason } = await openWithTrigger({ onConfirm: () => refusal.promise });

        await user.type(reason(), 'Fixes the gate');
        await user.click(confirmButton());
        // As `Object.assign(new Error(), json)` gives, for a JSON body whose `message` is not a string.
        await act(async () => refusal.reject(Object.assign(new Error(), { message })));

        expect(reason()).toHaveAccessibleDescription(FAILED);
        expect(screen.getByRole('status')).toHaveTextContent('');
        expect(confirmButton()).toBeEnabled();

        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it.each([
        ['an Inertia errors bag', { reason: 'The reason must be at least 20 characters.' }],
        [
            'a Laravel validation body',
            {
                message: 'The given data was invalid.',
                errors: { reason: ['The reason must be at least 20 characters.'] },
            },
        ],
    ])("shows the reason's message a refusal carries in %s", async (_, rejection) => {
        const { user, reason } = await openWithTrigger({ onConfirm: () => Promise.reject(rejection) });

        await user.type(reason(), 'Too short');
        await user.click(confirmButton());

        await waitFor(() => expect(reason()).toHaveAccessibleDescription('The reason must be at least 20 characters.'));
    });

    it("shows the reason's message on each 422 when an axios host rejects with the response's body", async () => {
        const user = userEvent.setup({ delay: null });
        const message = 'The reason must be at least 20 characters.';
        // As axios, ky and ofetch do: a 422 rejects with an Error whose own words say nothing about the reason.
        const post = vi.fn(() =>
            Promise.reject(
                Object.assign(new Error('Request failed with status code 422'), {
                    response: { status: 422, data: { message, errors: { reason: [message] } } },
                }),
            ),
        );

        render(
            <ReasonDialog
                defaultOpen
                title="Publish version 7"
                confirmLabel="Publish version 7"
                onConfirm={async () => {
                    try {
                        await post();
                    } catch (error) {
                        const response = (error as { response?: { status: number; data: unknown } }).response;

                        throw response?.status === 422 ? response.data : error;
                    }
                }}
            />,
        );

        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'Too short');
        await user.click(confirmButton());
        await waitFor(() => expect(reason).toHaveAccessibleDescription(message));

        await user.type(reason, ' still');
        await user.click(confirmButton());
        await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(confirmButton()).toBeEnabled());

        expect(reason).toHaveAccessibleDescription(message);
    });

    it("prefers a host message that changed while the send was pending to the refusal's own words", async () => {
        const user = userEvent.setup({ delay: null });
        const message = 'The reason must be at least 20 characters.';
        const post = vi.fn(() => Promise.reject(new Error('Request failed with status code 422')));

        // A host that clears its errors as it sends, sets them from the 422, and passes the client's Error on.
        function Host() {
            const [error, setError] = useState<string | null>(null);

            return (
                <ReasonDialog
                    defaultOpen
                    title="Publish version 7"
                    confirmLabel="Publish version 7"
                    error={error}
                    onConfirm={async () => {
                        setError(null);

                        try {
                            await post();
                        } catch (failure) {
                            setError(message);
                            throw failure;
                        }
                    }}
                />
            );
        }

        render(<Host />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        await user.type(reason, 'Too short');
        await user.click(confirmButton());
        await waitFor(() => expect(reason).toHaveAccessibleDescription(message));

        await user.type(reason, ' still');
        await user.click(confirmButton());
        await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(confirmButton()).toBeEnabled());

        expect(reason).toHaveAccessibleDescription(message);
    });

    describe('with the delay a browser puts between events', () => {
        // `delay: null` runs a double-click's two clicks before the first send settles, so it hides
        // a second click that lands once a refusal has enabled Confirm again. These tests keep
        // user-event's default delay, a macrotask between events, as a browser has.

        it('sends once on a single click, and closes', async () => {
            const user = userEvent.setup();
            const onConfirm = vi.fn();

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');
            await user.click(confirmButton());

            expect(onConfirm).toHaveBeenCalledTimes(1);
            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        });

        it('sends nothing on the second click of a double-click that a refusal answered, and sends on a new click', async () => {
            const user = userEvent.setup();
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');
            await user.dblClick(confirmButton());

            expect(onConfirm).toHaveBeenCalledTimes(1);
            expect(screen.getByRole('alert')).toHaveTextContent('Version 7 is already published.');

            // Past the next frame and 500ms after the refusal: a new press.
            await act(() => new Promise((done) => setTimeout(done, 600)));
            await user.click(confirmButton());
            expect(onConfirm).toHaveBeenCalledTimes(2);
        });

        it('sends nothing on a second single click made before the refusal has settled, and sends on one a moment later', async () => {
            const user = userEvent.setup();
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');

            // A double-click whose pointer moved more than the system allows: two single clicks.
            fireEvent.click(confirmButton(), { detail: 1 });
            await act(() => new Promise((done) => setTimeout(done, 120)));
            fireEvent.click(confirmButton(), { detail: 1 });
            await act(async () => {});

            expect(onConfirm).toHaveBeenCalledTimes(1);
            expect(screen.getByRole('alert')).toHaveTextContent('Version 7 is already published.');

            await act(() => new Promise((done) => setTimeout(done, 500)));
            fireEvent.click(confirmButton(), { detail: 1 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(2);
        });

        it('sends nothing on a click made just after a refused Ctrl+Enter, and sends on one a moment later', async () => {
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));
            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            const reason = screen.getByRole('textbox', { name: 'Reason' });
            await userEvent.setup({ delay: null }).type(reason, 'Fixes the gate');

            fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
            await act(() => new Promise((done) => setTimeout(done, 60)));
            fireEvent.click(confirmButton(), { detail: 1 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(1);

            await act(() => new Promise((done) => setTimeout(done, 600)));
            fireEvent.click(confirmButton(), { detail: 1 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(2);
        });

        it('sends on a later click after a refusal, even one the system counts as a second click, after ignoring one once', async () => {
            const user = userEvent.setup();
            const onConfirm = vi.fn(() => Promise.reject(new Error("That didn't go through.")));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');
            await user.click(confirmButton());
            await screen.findByRole('alert');

            // A long system double-click time: each retry, however late, counts as another click.
            await act(() => new Promise((done) => setTimeout(done, 1000)));
            fireEvent.click(confirmButton(), { detail: 2 });
            await act(async () => {});
            // The first such click after the refusal is taken for a slow double-click's second click.
            expect(onConfirm).toHaveBeenCalledTimes(1);

            await act(() => new Promise((done) => setTimeout(done, 1000)));
            fireEvent.click(confirmButton(), { detail: 3 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(2);
        });

        it('ignores the third click of a slow triple-click whose second click came during the wait', async () => {
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            await userEvent.setup({ delay: null }).type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');

            fireEvent.click(confirmButton(), { detail: 1 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(1);

            // The second click lands during the wait, which drops it; the one-time drop is still owed,
            // so the third, after the wait, is ignored too.
            await act(() => new Promise((done) => setTimeout(done, 100)));
            fireEvent.click(confirmButton(), { detail: 2 });
            await act(() => new Promise((done) => setTimeout(done, 600)));
            fireEvent.click(confirmButton(), { detail: 3 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(1);

            fireEvent.click(confirmButton(), { detail: 1 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(2);
        });

        it('sends nothing on the second click of a double-click started during the wait, and sends on a later click', async () => {
            const user = userEvent.setup();
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');
            await user.click(confirmButton());
            await screen.findByRole('alert');

            // A first click during the wait was made before the refusal was readable: it sends nothing,
            // and it leaves the one-time drop in place, so the second click of its double-click, made
            // after the wait (a long system double-click time), sends nothing too.
            fireEvent.click(confirmButton(), { detail: 1 });
            await act(() => new Promise((done) => setTimeout(done, 600)));
            fireEvent.click(confirmButton(), { detail: 2 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(1);

            await act(() => new Promise((done) => setTimeout(done, 600)));
            fireEvent.click(confirmButton(), { detail: 1 });
            await act(async () => {});
            expect(onConfirm).toHaveBeenCalledTimes(2);
        });

        it('sends on a click the system counts as a second click once the reason has been edited after a refusal', async () => {
            const user = userEvent.setup();
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            const reason = screen.getByRole('textbox', { name: 'Reason' });
            await user.type(reason, 'Fixes the gate');
            await user.click(confirmButton());
            await screen.findByRole('alert');

            // After the wait, the user edits the reason: the click that follows is a new, deliberate
            // press, even when a long system double-click time counts it as a second click.
            await act(() => new Promise((done) => setTimeout(done, 600)));
            await user.type(reason, '.');
            fireEvent.click(confirmButton(), { detail: 2 });
            await act(async () => {});

            expect(onConfirm).toHaveBeenCalledTimes(2);
        });

        it('sends nothing on the second click of a slow double-click, after the refusal has settled', async () => {
            const user = userEvent.setup();
            // 600ms between the clicks: still a double-click to a system with a long double-click time,
            // but past the frame and 500ms after the refusal, so only the click's own count tells it
            // from a new press.
            const slow = userEvent.setup({ delay: 600 });
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');
            await slow.dblClick(confirmButton());

            expect(onConfirm).toHaveBeenCalledTimes(1);
            expect(screen.getByRole('alert')).toHaveTextContent('Version 7 is already published.');
        });

        it('sends nothing on a second quick Ctrl+Enter that a refusal answered, and sends once the reason is edited', async () => {
            const user = userEvent.setup();
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            const reason = screen.getByRole('textbox', { name: 'Reason' });
            await user.type(reason, 'Fixes the gate');
            // Two presses, not a held key: each keydown has no `repeat`.
            await user.keyboard('{Control>}{Enter}{Enter}{/Control}');

            expect(onConfirm).toHaveBeenCalledTimes(1);
            expect(screen.getByRole('alert')).toHaveTextContent('Version 7 is already published.');

            await user.type(reason, '.');
            await user.keyboard('{Control>}{Enter}{/Control}');
            expect(onConfirm).toHaveBeenCalledTimes(2);
        });

        it('sends on a Ctrl+Enter a moment after a refusal, with the reason unchanged', async () => {
            const user = userEvent.setup();
            const onConfirm = vi.fn(() => Promise.reject(new Error('Version 7 is already published.')));

            render(<ReasonDialog defaultOpen title="Publish version 7" confirmLabel="Publish version 7" onConfirm={onConfirm} />);
            await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Fixes the gate');
            await user.keyboard('{Control>}{Enter}{/Control}');
            await screen.findByRole('alert');
            // Past the next frame and 500ms, a press is a new one.
            await act(() => new Promise((done) => setTimeout(done, 600)));
            await user.keyboard('{Control>}{Enter}{/Control}');

            expect(onConfirm).toHaveBeenCalledTimes(2);
        });
    });

    it('asks for a reason when the reason holds only characters that draw nothing', async () => {
        const { user, onConfirm, reason } = await openWithTrigger();

        fireEvent.change(reason(), { target: { value: '\u200B\u2060\u3164\u2800' } });
        await user.click(confirmButton());

        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveAccessibleDescription(
            "Give a reason. Characters that draw nothing, such as emoji joiners, don't count.",
        );
    });

    it('treats a reason of only invisible characters as blank', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ minLength: 20 });

        fireEvent.change(reason(), { target: { value: '\u200B'.repeat(20) } });
        await user.click(confirmButton());

        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveAccessibleDescription(
            "Give a reason of at least 20 characters. Characters that draw nothing, such as emoji joiners, don't count.",
        );
    });

    it('treats a reason of only control characters as blank', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ minLength: 20 });

        fireEvent.change(reason(), { target: { value: '\u0001'.repeat(20) } });
        await user.click(confirmButton());

        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveAccessibleDescription(
            "Give a reason of at least 20 characters. Characters that draw nothing, such as emoji joiners, don't count.",
        );
    });

    it('says why the minimum is not met when the counter shows it is', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ minLength: 20, maxLength: 100 });

        // 18 characters, a check mark and an emoji variation selector: 20 code points, 19 that draw.
        fireEvent.change(reason(), { target: { value: 'Ship the gate fix \u2714\uFE0F' } });
        await user.click(confirmButton());

        expect(onConfirm).not.toHaveBeenCalled();
        expect(screen.getByText('20 of 100 characters')).toBeInTheDocument();
        expect(screen.getByRole('alert')).toHaveTextContent(
            "Give a reason of at least 20 characters. Characters that draw nothing, such as emoji joiners, don't count.",
        );
    });

    it('counts only visible characters towards the minimum, and sends the reason as typed', async () => {
        const { user, onConfirm, reason } = await openWithTrigger({ minLength: 5 });

        fireEvent.change(reason(), { target: { value: ' Fix\u200B\u200B\u200B ' } });
        await user.click(confirmButton());
        expect(onConfirm).not.toHaveBeenCalled();
        expect(reason()).toHaveAccessibleDescription(
            "Give a reason of at least 5 characters. Characters that draw nothing, such as emoji joiners, don't count.",
        );

        fireEvent.change(reason(), { target: { value: ' Fixes\u200D the gate ' } });
        await user.click(confirmButton());
        expect(onConfirm).toHaveBeenCalledWith('Fixes\u200D the gate', SENT);
    });

    it('sends nothing after a press outside with nothing pending, while its host has yet to close the dialog', async () => {
        const user = userEvent.setup({ delay: null });
        const onConfirm = vi.fn();
        const onOpenChange = vi.fn();
        const closing = deferred();

        function Host() {
            const [open, setOpen] = useState(true);

            return (
                <ReasonDialog
                    open={open}
                    onOpenChange={(next) => {
                        onOpenChange(next);
                        void closing.promise.then(() => setOpen(next));
                    }}
                    title="Publish version 7"
                    confirmLabel="Publish version 7"
                    onConfirm={onConfirm}
                />
            );
        }

        render(<Host />);
        const reason = screen.getByRole('textbox', { name: 'Reason' });
        // Radix starts listening for presses outside a task after the dialog opens. Before then, the
        // press that types would leave its "inside" flag set, and the next press outside would only clear it.
        await act(() => new Promise((done) => setTimeout(done, 0)));
        await user.type(reason, 'Fixes the gate');
        // The press and its click: with jsdom 29's PointerEvent, a left button's pointerdown alone is held
        // by Radix until the click that ends the press (the body takes no pointer from user-event while the dialog is modal).
        await act(async () => {
            fireEvent.pointerDown(document.body);
            fireEvent.click(document.body);
        });

        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        expect(confirmButton()).toBeDisabled();
        fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
        await act(async () => {});
        expect(onConfirm).not.toHaveBeenCalled();

        await act(async () => closing.resolve());
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });
});
