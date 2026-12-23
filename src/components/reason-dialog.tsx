import { Loader2Icon } from 'lucide-react';
import { isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';
import { rejectionMessage } from '../lib/rejection-message';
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
    /** `destructive` styles the confirm button for an action such as a roll back or an archive. */
    variant?: 'default' | 'destructive';
    /** The fewest characters a reason has, after trimming; at least 1. Characters are code points, as Laravel's `min:` counts them. */
    minLength?: number;
    /** The most characters a reason has, after trimming; shows a counter when set. Counted as `minLength` is. */
    maxLength?: number;
    /**
     * The host's message about the reason, such as Inertia's `errors.reason`.
     * A message that changes after the dialog opens, or after the reason is
     * sent, is shown in place of the dialog's own message about a refusal. One
     * already set then belongs to an earlier attempt: it is shown only when the
     * send is refused with no words of its own (not an `Error` with a message
     * or a string), as a validation response is. A refusal's own words win.
     */
    error?: string | null;
    /**
     * Sends the trimmed reason. While the promise is pending the dialog shows
     * it is working and can be neither sent again nor closed. When the promise
     * resolves the dialog closes; when it rejects the dialog stays open with
     * the reason as typed, showing the rejection's message. The promise of an
     * opening that has since closed changes nothing. Any thenable will do.
     */
    onConfirm: (reason: string) => PromiseLike<unknown> | void;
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

const FAILED = "That didn't work. Try again.";

/** A reason's length in characters (code points), as Laravel's `mb_strlen` counts it. */
const characters = (text: string) => [...text].length;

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
    variant = 'default',
    minLength = 1,
    maxLength,
    error = null,
    onConfirm,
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
    const field = useRef<HTMLTextAreaElement>(null);
    // What had focus as the dialog opened, to give it back when there is no trigger to.
    const opener = useRef<Element | null>(null);

    if (isOpen !== wasOpen) {
        setWasOpen(isOpen);

        if (isOpen) {
            setOpening(opening + 1);
        }
    }

    // Before the form takes focus, so it is what opened the dialog: an open
    // field stops Radix from calling onOpenAutoFocus.
    useLayoutEffect(() => {
        if (isOpen) {
            opener.current = document.activeElement;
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
                if (next || !pending) {
                    setOpen(next);
                }
            }}
        >
            {hasTrigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
            <DialogContent
                className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
                closeDisabled={pending}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    field.current?.focus();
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
                }}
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
                    variant={variant}
                    minLength={Math.max(1, minLength)}
                    maxLength={maxLength}
                    error={error}
                    onConfirm={onConfirm}
                    field={field}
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
        'title' | 'confirmLabel' | 'cancelLabel' | 'reasonLabel' | 'variant' | 'minLength' | 'onConfirm'
    >
> &
    Pick<ReasonDialogProps, 'description' | 'placeholder' | 'maxLength'> & {
        error: string | null;
        field: RefObject<HTMLTextAreaElement | null>;
        /** Whether this form's opening is still open; a result that comes after it closed is dropped. */
        open: boolean;
        onPendingChange: (pending: boolean) => void;
        close: () => void;
    };

/** One opening's form: its reason, its messages and its confirm. */
function ReasonForm({
    title,
    description,
    confirmLabel,
    cancelLabel,
    reasonLabel,
    placeholder,
    variant,
    minLength,
    maxLength,
    error,
    onConfirm,
    field,
    open,
    onPendingChange,
    close,
}: ReasonFormProps) {
    const id = useId();
    const [reason, setReason] = useState('');
    const [tried, setTried] = useState(false);
    const [pending, setPendingState] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    // The host's message as the dialog opened, then as the reason was last sent: one from an earlier attempt.
    const [errorBefore, setErrorBefore] = useState(error);
    const [refused, setRefused] = useState(false);
    // Whether the last refusal carried words of its own: an Error's message or a string.
    const [refusalSaid, setRefusalSaid] = useState(false);
    // Counts resolved sends; the effect after each one reopens the latch if the dialog is still open.
    const [resolved, setResolved] = useState(0);
    // Set as the reason is sent and cleared only if it is refused, so a second press sends
    // nothing, even one before React draws the disabled button or as the dialog fades out.
    const sent = useRef(false);
    // Whether this form is mounted and its opening open: a confirm's result for a closed opening is dropped.
    const current = useRef(true);

    useEffect(() => {
        current.current = open;
    }, [open]);

    useEffect(() => {
        current.current = true;

        return () => {
            current.current = false;
            onPendingChange(false);
        };
    }, [onPendingChange]);

    // A form that mounts while the dialog is open takes focus, as Radix calls
    // onOpenAutoFocus only once: a reopening as the dialog fades out remounts
    // the form and removes the focused field.
    useEffect(() => {
        if (open) {
            field.current?.focus();
        }
        // Once, on mount.
    }, []);

    // A host that keeps the dialog open after a resolved send can send again,
    // from the same commit that enables Confirm.
    useLayoutEffect(() => {
        if (resolved > 0 && open) {
            sent.current = false;
        }
    }, [resolved]);

    const setPending = (next: boolean) => {
        setPendingState(next);
        onPendingChange(next);
    };

    const trimmed = reason.trim();
    const length = characters(trimmed);
    const problem =
        length === 0
            ? minLength > 1
                ? `Give a reason of at least ${minLength} characters.`
                : 'Give a reason.'
            : length < minLength
              ? `Give a reason of at least ${minLength} characters.`
              : maxLength !== undefined && length > maxLength
                ? `Keep the reason to ${maxLength} characters.`
                : null;
    const hostError =
        error !== null && (error !== errorBefore || (refused && !refusalSaid)) ? error : null;
    const message = (tried ? problem : null) ?? hostError ?? failure;

    const counterId = `${id}-counter`;
    const messageId = `${id}-message`;
    const describedBy =
        [maxLength === undefined ? null : counterId, message === null ? null : messageId]
            .filter((part) => part !== null)
            .join(' ') || undefined;

    const send = async () => {
        if (sent.current) {
            return;
        }

        setTried(true);

        if (problem !== null) {
            field.current?.focus();

            return;
        }

        sent.current = true;
        setFailure(null);
        setRefused(false);
        setErrorBefore(error);
        setPending(true);

        try {
            await onConfirm(trimmed);
        } catch (rejection) {
            if (current.current) {
                const said = rejectionMessage(rejection, '');

                sent.current = false;
                setPending(false);
                setFailure(said === '' ? FAILED : said);
                setRefusalSaid(said !== '');
                setRefused(true);
                field.current?.focus();
            }

            return;
        }

        if (current.current) {
            setPending(false);
            setResolved((count) => count + 1);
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
            void send();
        }
    };

    return (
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
                    onChange={(event) => setReason(event.target.value)}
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
                        {length} of {maxLength} characters
                    </p>
                )}
                {message !== null && (
                    <p id={messageId} role="alert" className="text-sm text-red-600 dark:text-red-400">
                        {message}
                    </p>
                )}
            </div>
            <p role="status" className="sr-only">
                {pending ? 'Working…' : ''}
            </p>
            <DialogFooter>
                <Button type="button" variant="outline" disabled={pending} onClick={close}>
                    {cancelLabel}
                </Button>
                <Button type="submit" variant={variant === 'destructive' ? 'destructive' : 'default'} disabled={pending}>
                    {pending && <Loader2Icon aria-hidden className="animate-spin" />}
                    {confirmLabel}
                </Button>
            </DialogFooter>
        </form>
    );
}
