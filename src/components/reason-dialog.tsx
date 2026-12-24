import { Loader2Icon } from 'lucide-react';
import { isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';
import { withDefaults } from '../lib/labels';
import { rejectionFieldMessage, rejectionMessage } from '../lib/rejection-message';
import { visibleText } from '../lib/visible-text';
import { Button } from './button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from './dialog';
import { Label } from './label';
import { Textarea } from './textarea';

export type ReasonDialogProps = {
    /** The dialog's title, which also names it: "Publish version 7". */
    title: ReactNode;
    /** What the action does, read out with the title. */
    description?: ReactNode;
    /** The confirm button's text. */
    confirmLabel: ReactNode;
    /** The cancel button's text; `Cancel` when absent. */
    cancelLabel?: ReactNode;
    /** The reason field's label; `Reason` when absent. */
    reasonLabel?: ReactNode;
    placeholder?: string;
    /**
     * The reason each opening starts with, such as the one a save the host
     * refused was sent with; empty when absent. It is read as an opening
     * starts, so a change while the dialog is open does not reach the reason,
     * and nothing else from an earlier opening reaches it either. The caret
     * starts after it. With `keepOpen`, a resolved send still empties the reason.
     */
    defaultReason?: string;
    /** The words the dialog writes itself, such as its messages and its counter; each one left out is the English. */
    labels?: Partial<ReasonDialogLabels>;
    /** `destructive` styles the confirm button for an action such as a roll back or an archive. */
    variant?: 'default' | 'destructive';
    /**
     * The fewest characters a reason has, after trimming; at least 1. Characters are code points, as
     * Laravel's `min:` counts them. Characters that draw nothing, such as zero-width spaces, do not
     * count, and a reason of only those is blank; the reason is still sent as typed. When every
     * character would meet the minimum but the visible ones fall short, the message says why.
     */
    minLength?: number;
    /**
     * The most characters a reason has, after trimming; shows a counter when set. Every code point
     * counts, those that draw nothing too, as Laravel's `max:` counts them.
     */
    maxLength?: number;
    /**
     * The host's message about the reason, such as Inertia's `errors.reason`.
     * Only a message that changes after this opening has sent is its own: one
     * set before then belongs to an earlier opening, an abandoned send or
     * another action, and never shows. When a send is refused, the dialog
     * shows, in order: the reason's message the rejection carries (see
     * `onConfirm`); this message, if it changed since the send; the
     * rejection's own words (an `Error`'s message, a string, or a plain
     * object's `message`); and last `labels.failed`, "That didn't work. Try again."
     *
     * A host that does not abort its request on `signal` drops a late result
     * itself, `if (!signal.aborted) setError(…)`: otherwise an abandoned
     * send's error can show while a later send is pending, or after it is
     * refused.
     */
    error?: string | null;
    /**
     * Sends the trimmed reason. While the promise (or any thenable) is pending
     * the dialog shows it is working, the reason is read-only, and it cannot
     * send again. When it resolves the dialog closes (with `keepOpen`, it
     * empties the reason for another); when it rejects the dialog stays open
     * with the reason as typed, showing why. A press made before the refusal
     * shows, or within half a second of it, sends nothing: a click of any
     * kind, or a key. An edit of the reason, or a moment's wait, lets it send
     * again. After the wait, the first click the system counts as a second or
     * later click is ignored once, unless an edit of the reason or a single
     * click after the wait came first.
     *
     * Reject a validation failure with the reason's message: Inertia's errors
     * bag, or a Laravel 422's body (`{ message, errors: { reason: ['…'] } }`),
     * not an HTTP client's own `Error`, whose words say only that the request
     * failed. Reject any other refusal with words: an `Error`, a string, or a
     * body whose `message` says why.
     *
     * Settle on every outcome, as in Inertia's `onFinish`: a send that never
     * settles leaves the dialog working until the user abandons it with
     * Cancel, Escape or the close button. Abandoning it, or the host closing
     * the dialog, aborts `signal`, and its result is dropped. Abandoning does
     * not undo a request the server has already received: reload what it may
     * have changed.
     */
    onConfirm: (reason: string, send: ReasonSend) => PromiseLike<unknown> | void;
    /**
     * Keeps the dialog open after a resolved send, its reason emptied for
     * another, as for notes added one after another; its status says "Sent.",
     * and a press before the emptied reason is touched sends nothing. Cancel,
     * Escape and the close button close it. Without it, each opening sends
     * once: after a resolved send nothing more is sent, however late the host
     * closes it.
     */
    keepOpen?: boolean;
    /** Controlled open state; leave out, with `trigger` or `defaultOpen`, to let the dialog keep its own. */
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    /**
     * The element that opens the dialog, such as a `Button`; focus goes back to
     * it when the dialog closes. Without one (or with `false` or `null`), focus
     * goes back to what had it as the dialog opened.
     */
    trigger?: ReactElement | false | null;
    /** Called as the dialog closes, before focus goes back; `event.preventDefault()` keeps it from moving. */
    onCloseAutoFocus?: (event: Event) => void;
};

/** What `onConfirm` gets with the reason. */
export type ReasonSend = {
    /**
     * Aborts when the send is abandoned: with Cancel, Escape or the close
     * button, or by the host closing the dialog. Abort the request with it, or
     * drop its late result: `if (!signal.aborted) setError(…)`.
     */
    signal: AbortSignal;
};

/**
 * The words `ReasonDialog` writes itself. A word that takes a number is a
 * function of it. The title, the buttons and the field's label are props:
 * `title`, `confirmLabel`, `cancelLabel` and `reasonLabel`.
 */
export type ReasonDialogLabels = {
    /** The close button's name, for a screen reader: `Close`. */
    close: string;
    /** The counter `maxLength` shows: `12 of 255 characters`. */
    counter: (length: number, maxLength: number) => string;
    /**
     * A reason short of `minLength`: `Give a reason.` for 1, and `Give a
     * reason of at least 20 characters.` above. When the counter, which counts
     * every character, shows the minimum met, `invisibleNote` is the note that
     * says why it is not, for the message to hold as the language joins
     * sentences; otherwise it is null. The English adds it after a space.
     */
    tooShort: (minLength: number, invisibleNote: string | null) => string;
    /** The note `tooShort` gets when characters that draw nothing make up the counter: `Characters that draw nothing, such as emoji joiners, don't count.` */
    invisibleNote: string;
    /** A reason past `maxLength`: `Keep the reason to 255 characters.` */
    tooLong: (maxLength: number) => string;
    /** A refusal with no words of its own: `That didn't work. Try again.` */
    failed: string;
    /** The status while a send is pending, for a screen reader: `Working…`. */
    working: string;
    /** The status after a send `keepOpen` kept the dialog open for, for a screen reader: `Sent.` */
    sent: string;
};

const LABELS: ReasonDialogLabels = {
    close: 'Close',
    counter: (length, maxLength) => `${length} of ${maxLength} characters`,
    tooShort: (minLength, invisibleNote) =>
        (minLength > 1 ? `Give a reason of at least ${minLength} characters.` : 'Give a reason.') + (invisibleNote === null ? '' : ` ${invisibleNote}`),
    invisibleNote: "Characters that draw nothing, such as emoji joiners, don't count.",
    tooLong: (maxLength) => `Keep the reason to ${maxLength} characters.`,
    failed: "That didn't work. Try again.",
    working: 'Working…',
    sent: 'Sent.',
};

/**
 * After a refusal, how long past its first frame a press, a click of any kind or a key, still counts
 * as one made before the refusal was readable, and sends nothing: half a second, a default system
 * double-click time. An edit of the reason, or a moment's wait, lets it send again. After the wait,
 * the first click the system counts as a second or later click is ignored once, unless an edit of the
 * reason or a single click after the wait came first.
 */
const SETTLE_MS = 500;

/** A reason's length in characters (code points), as Laravel's `mb_strlen` counts it. */
const characters = (text: string) => [...text].length;

/** Focuses the reason with the caret after what it holds, as an opening starts. */
function focusAtEnd(field: HTMLTextAreaElement | null) {
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
}

/**
 * A dialog that asks why before it confirms an action: a save, a publish, a
 * roll back or an archive. The reason is required and trimmed; it is sent
 * with Confirm or with Ctrl+Enter (Cmd+Enter on a Mac).
 */
export function ReasonDialog({
    title,
    description,
    confirmLabel,
    cancelLabel = 'Cancel',
    reasonLabel = 'Reason',
    placeholder,
    defaultReason = '',
    labels,
    variant = 'default',
    minLength = 1,
    maxLength,
    error = null,
    onConfirm,
    keepOpen = false,
    open,
    defaultOpen = false,
    onOpenChange,
    trigger,
    onCloseAutoFocus,
}: ReasonDialogProps) {
    const [ownOpen, setOwnOpen] = useState(defaultOpen);
    const isOpen = open ?? ownOpen;
    // Whether the current opening's confirm is pending, as its form reports it.
    const [pending, setPending] = useState(false);
    // Each opening gets a new form, so nothing from an earlier opening (a reason,
    // a pending confirm, its result) reaches it, even one reopened as it fades out.
    const [opening, setOpening] = useState(0);
    const [wasOpen, setWasOpen] = useState(isOpen);
    const hasTrigger = isValidElement(trigger);
    const words = withDefaults(LABELS, labels);
    const field = useRef<HTMLTextAreaElement>(null);
    const content = useRef<HTMLDivElement>(null);
    // What had focus as the dialog opened, to give it back when there is no trigger to.
    const opener = useRef<Element | null>(null);
    // The current opening's form: abandons its pending send, if it has one, and sends no more.
    const dismiss = useRef<(() => void) | null>(null);

    if (isOpen !== wasOpen) {
        setWasOpen(isOpen);

        if (isOpen) {
            setOpening(opening + 1);
        }
    }

    // Before the form takes focus, so it is what opened the dialog: an open
    // field stops Radix from calling onOpenAutoFocus. A reopening as the dialog
    // fades out has replaced the focused field, leaving focus on the body or in
    // the closing content; what opened the dialog before still did.
    useLayoutEffect(() => {
        const active = document.activeElement;

        if (isOpen && active !== null && active !== document.body && !content.current?.contains(active)) {
            opener.current = active;
        }
    }, [isOpen]);

    const setOpen = (next: boolean) => {
        if (open === undefined) {
            setOwnOpen(next);
        }

        onOpenChange?.(next);
    };

    return (
        <Dialog
            open={isOpen}
            onOpenChange={(next) => {
                // Escape and the close button abandon a pending send, and this opening sends no more;
                // so does a press outside, which is ignored while a send is pending.
                if (!next) {
                    dismiss.current?.();
                }

                setOpen(next);
            }}
        >
            {hasTrigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
            <DialogContent
                ref={content}
                className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
                onInteractOutside={(event) => {
                    // A stray press outside does not abandon a pending send; Cancel, Escape and Close do.
                    if (pending) {
                        event.preventDefault();
                    }
                }}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    focusAtEnd(field.current);
                }}
                onCloseAutoFocus={(event) => {
                    onCloseAutoFocus?.(event);

                    // Radix gives focus back to a trigger only; without one, it goes back to the opener.
                    if (!event.defaultPrevented && !hasTrigger) {
                        event.preventDefault();

                        if (opener.current instanceof HTMLElement && opener.current.isConnected) {
                            opener.current.focus();
                        }
                    }

                    opener.current = null;
                }}
                closeLabel={words.close}
                // Radix links the description itself; with none, it is told there is none.
                {...(description === undefined ? { 'aria-describedby': undefined } : {})}
            >
                <ReasonForm
                    key={opening}
                    title={title}
                    description={description}
                    confirmLabel={confirmLabel}
                    cancelLabel={cancelLabel}
                    reasonLabel={reasonLabel}
                    placeholder={placeholder}
                    defaultReason={defaultReason}
                    labels={words}
                    variant={variant}
                    // Numbers, whatever the host passed: the labels get them, and the checks compare with them.
                    minLength={Math.max(1, Number(minLength))}
                    maxLength={maxLength === undefined ? undefined : Number(maxLength)}
                    error={error}
                    onConfirm={onConfirm}
                    keepOpen={keepOpen}
                    field={field}
                    dismissRef={dismiss}
                    open={isOpen}
                    onPendingChange={setPending}
                    close={() => setOpen(false)}
                />
            </DialogContent>
        </Dialog>
    );
}

type ReasonFormProps = Required<
    Pick<
        ReasonDialogProps,
        | 'title'
        | 'confirmLabel'
        | 'cancelLabel'
        | 'reasonLabel'
        | 'defaultReason'
        | 'variant'
        | 'minLength'
        | 'onConfirm'
        | 'keepOpen'
    >
> &
    Pick<ReasonDialogProps, 'description' | 'placeholder' | 'maxLength'> & {
        error: string | null;
        labels: ReasonDialogLabels;
        field: RefObject<HTMLTextAreaElement | null>;
        /** Set to this form's dismiss, for Escape, the close button and a press outside. */
        dismissRef: RefObject<(() => void) | null>;
        /** Whether this form's opening is still open; a result that comes after it closed is dropped. */
        open: boolean;
        onPendingChange: (pending: boolean) => void;
        close: () => void;
    };

/** Why a send was refused, as its rejection says it. */
type Refusal = {
    /** The reason's own message, from an errors bag. */
    field: string | null;
    /** An `Error`'s message or a string. */
    words: string | null;
};

/** One opening's form: its reason, its messages and its confirm. */
function ReasonForm({
    title,
    description,
    confirmLabel,
    cancelLabel,
    reasonLabel,
    placeholder,
    defaultReason,
    labels,
    variant,
    minLength,
    maxLength,
    error,
    onConfirm,
    keepOpen,
    field,
    dismissRef,
    open,
    onPendingChange,
    close,
}: ReasonFormProps) {
    const id = useId();
    // Read once, as this opening starts.
    const [reason, setReason] = useState(defaultReason);
    const [tried, setTried] = useState(false);
    const [pending, setPendingState] = useState(false);
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    // The host's message as last drawn, and whether it has changed since this opening last sent.
    // A change before this opening has sent is not its own, however late it comes.
    const [lastError, setLastError] = useState(error);
    const [hasSent, setHasSent] = useState(false);
    const [changedSinceSend, setChangedSinceSend] = useState(false);
    // Counts resolved sends; without keepOpen, the first ends this opening's sending.
    const [resolved, setResolved] = useState(0);
    // With keepOpen, whether the last resolved send says "Sent." in the status.
    const [announced, setAnnounced] = useState(false);
    // Set by Cancel, Escape, the close button or a press outside: this opening sends no more, however
    // late its host closes it. A host that keeps it open anyway lets the next edit of the reason send.
    const [dismissed, setDismissedState] = useState(false);
    const dismissedNow = useRef(false);
    // Set as a send starts, so a second press sends nothing, even one before React draws the
    // disabled button. A refused or abandoned send clears it; a resolved one does so only with keepOpen.
    const sent = useRef(false);
    // With keepOpen, set as a resolved send empties the reason: a press before it is touched sends nothing.
    const emptied = useRef(false);
    // The resolved sends whose reason keepOpen has emptied.
    const emptiedFor = useRef(0);
    // The pending send's controller; a send that is no longer it was abandoned, and its result is dropped.
    const active = useRef<AbortController | null>(null);
    // Set from a refusal until a frame and SETTLE_MS have passed, or the reason is edited: a press made
    // before the refusal was readable, a click of any kind or a key, sends nothing. An edit of the reason,
    // or a moment's wait, lets it send again. Holds the function that cancels its timers.
    const settling = useRef<(() => void) | null>(null);
    // Set by a refusal: after the wait, the first click the system counts as a second or later click is
    // ignored once. An edit of the reason, or a single click after the wait, clears it, so a long system
    // double-click time costs at most one click for each refusal, never every retry.
    const ignoreDouble = useRef(false);

    if (error !== lastError) {
        setLastError(error);

        if (hasSent) {
            setChangedSinceSend(true);
        }
    }

    const setDismissed = (next: boolean) => {
        dismissedNow.current = next;
        setDismissedState(next);
    };

    const setPending = (next: boolean) => {
        setPendingState(next);
        onPendingChange(next);
    };

    const abandon = () => {
        const controller = active.current;

        if (controller !== null) {
            active.current = null;
            sent.current = false;
            setPending(false);
            controller.abort();
        }
    };

    const dismiss = () => {
        abandon();
        setDismissed(true);
    };

    const endSettling = () => {
        settling.current?.();
        settling.current = null;
    };

    const startSettling = () => {
        endSettling();

        let timer: ReturnType<typeof setTimeout> | undefined;
        const frame = requestAnimationFrame(() => {
            timer = setTimeout(endSettling, SETTLE_MS);
        });

        settling.current = () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
        };
    };

    useEffect(() => {
        dismissRef.current = dismiss;

        return () => {
            abandon();
            endSettling();
            onPendingChange(false);

            if (dismissRef.current === dismiss) {
                dismissRef.current = null;
            }
        };
        // Once: dismiss reads only refs and setters.
    }, []);

    // An opening its host closes during a send abandons it.
    useEffect(() => {
        if (!open) {
            abandon();
        }
    }, [open]);

    // A form that mounts while the dialog is open takes focus, as Radix calls
    // onOpenAutoFocus only once: a reopening as the dialog fades out remounts
    // the form and removes the focused field.
    useEffect(() => {
        if (open) {
            focusAtEnd(field.current);
        }
        // Once, on mount.
    }, []);

    // With keepOpen, a resolved send leaves the dialog open and empty for another reason,
    // once for each send, even one that resolved before keepOpen was turned on.
    useLayoutEffect(() => {
        if (resolved > emptiedFor.current && keepOpen && open) {
            emptiedFor.current = resolved;
            sent.current = false;
            emptied.current = true;
            setReason('');
            setTried(false);
            field.current?.focus();
        }
    }, [resolved, keepOpen, open]);

    const trimmed = reason.trim();
    const length = characters(trimmed);
    // Characters that draw nothing, such as zero-width spaces, neither fill a reason nor count towards its minimum.
    const visible = characters(visibleText(trimmed));
    // The counter counts every character, so it can show the minimum met: then the message says why it is not.
    const short = visible >= minLength ? null : labels.tooShort(minLength, length >= minLength ? labels.invisibleNote : null);
    const problem = short ?? (maxLength !== undefined && length > maxLength ? labels.tooLong(maxLength) : null);
    // A host message that changed since this opening last sent.
    const hostNew = changedSinceSend ? error : null;
    const refusalMessage = refusal === null ? hostNew : (refusal.field ?? hostNew ?? refusal.words ?? labels.failed);
    const message = (tried ? problem : null) ?? refusalMessage;
    // Without keepOpen, an opening whose send resolved sends no more.
    const finished = resolved > 0 && !keepOpen;

    const counterId = `${id}-counter`;
    const messageId = `${id}-message`;
    const describedBy =
        [maxLength === undefined ? null : counterId, message === null ? null : messageId]
            .filter((part) => part !== null)
            .join(' ') || undefined;

    const send = async () => {
        // Not while a send is pending or done, nor after Cancel, Escape or Close, nor as the
        // dialog closes, nor (with keepOpen) before the reason a send emptied is touched,
        // nor with a press made before a refusal showed.
        if (sent.current || settling.current !== null || dismissedNow.current || emptied.current || !open) {
            return;
        }

        setTried(true);

        if (problem !== null) {
            field.current?.focus();

            return;
        }

        const controller = new AbortController();
        let refused = false;
        let rejection: unknown;
        let live = false;

        sent.current = true;
        active.current = controller;
        setRefusal(null);
        setHasSent(true);
        setChangedSinceSend(false);
        setAnnounced(false);
        setPending(true);

        try {
            await onConfirm(trimmed, { signal: controller.signal });
        } catch (caught) {
            refused = true;
            rejection = caught;
        } finally {
            // Settled: unless it was abandoned, the dialog stops working before anything else.
            live = active.current === controller;

            if (live) {
                active.current = null;
                setPending(false);

                if (refused) {
                    sent.current = false;
                }
            }
        }

        if (!live) {
            return;
        }

        if (refused) {
            startSettling();
            ignoreDouble.current = true;
            setRefusal({
                field: rejectionFieldMessage(rejection, 'reason'),
                words: rejectionMessage(rejection, '') || null,
            });
            field.current?.focus();

            return;
        }

        setResolved((count) => count + 1);

        if (keepOpen) {
            setAnnounced(true);
        } else {
            close();
        }
    };

    const onSubmit = (event: FormEvent) => {
        event.preventDefault();
        void send();
    };

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();

            // A held key repeats: one press sends once.
            if (!event.repeat) {
                void send();
            }
        }
    };

    return (
        <>
            <form noValidate aria-busy={pending} onSubmit={onSubmit} className="grid gap-4">
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    {description !== undefined && <DialogDescription>{description}</DialogDescription>}
                </DialogHeader>
                <div className="grid gap-2">
                    <Label htmlFor={`${id}-reason`}>{reasonLabel}</Label>
                    <Textarea
                        ref={field}
                        id={`${id}-reason`}
                        // At most 16rem, or about a third of a short window, so the title and buttons stay on screen.
                        className="max-h-[min(16rem,35dvh)]"
                        value={reason}
                        placeholder={placeholder}
                        readOnly={pending}
                        aria-required
                        aria-invalid={message !== null}
                        aria-describedby={describedBy}
                        onChange={(event) => {
                            setReason(event.target.value);
                            emptied.current = false;
                            endSettling();
                            // The click after an edit is a new, deliberate press.
                            ignoreDouble.current = false;
                            setAnnounced(false);
                            // A host that kept the dialog open after Cancel lets an edited reason send.
                            setDismissed(false);
                        }}
                        onKeyDown={onKeyDown}
                    />
                    {maxLength !== undefined && (
                        <p
                            id={counterId}
                            className={
                                length > maxLength
                                    ? 'text-xs text-red-600 dark:text-red-400'
                                    : 'text-xs text-muted-foreground'
                            }
                        >
                            {labels.counter(length, maxLength)}
                        </p>
                    )}
                    {message !== null && (
                        <p id={messageId} role="alert" className="text-sm text-red-600 dark:text-red-400">
                            {message}
                        </p>
                    )}
                </div>
                <DialogFooter>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                            dismiss();
                            close();
                        }}
                    >
                        {cancelLabel}
                    </Button>
                    <Button
                        type="submit"
                        variant={variant === 'destructive' ? 'destructive' : 'default'}
                        disabled={pending || finished || dismissed}
                        onClick={(event) => {
                            // While the wait holds, `send` drops every press, and a single click leaves the
                            // one-time drop in place. After the wait, a single click clears it, and the first
                            // click counted as a second or later click is ignored once.
                            if (event.detail === 1) {
                                if (settling.current === null) {
                                    ignoreDouble.current = false;
                                }
                            } else if (event.detail > 1 && settling.current === null && ignoreDouble.current) {
                                ignoreDouble.current = false;
                                event.preventDefault();
                            }
                        }}
                    >
                        {pending && <Loader2Icon aria-hidden className="animate-spin" />}
                        {confirmLabel}
                    </Button>
                </DialogFooter>
            </form>
            {/* Outside the busy form, so "Working…" and "Sent." are read as they change. */}
            <p role="status" className="sr-only">
                {pending ? labels.working : keepOpen && announced ? labels.sent : ''}
            </p>
        </>
    );
}
