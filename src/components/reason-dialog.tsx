import { Loader2Icon } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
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
    /** The fewest characters a reason has, after trimming; at least 1. */
    minLength?: number;
    /** The most characters a reason has, after trimming; shows a counter when set. */
    maxLength?: number;
    /** The host's message about the reason, such as Inertia's `errors.reason`. */
    error?: string | null;
    /**
     * Sends the trimmed reason. While the promise is pending the dialog shows
     * it is working and can be neither sent again nor closed; when it settles
     * the dialog closes, and when it rejects the dialog stays open showing the
     * rejection's message, with the reason as typed.
     */
    onConfirm: (reason: string) => Promise<unknown> | void;
    /** Controlled open state; leave out, with `trigger` or `defaultOpen`, to let the dialog keep its own. */
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** The element that opens the dialog; focus goes back to it when the dialog closes. */
    trigger?: ReactNode;
    /** Called as the dialog closes, before focus goes back; `event.preventDefault()` keeps it from moving. */
    onCloseAutoFocus?: (event: Event) => void;
};

const FAILED = "That didn't work. Try again.";

/** What a rejection says: an Error's message or a string, otherwise a general failure. */
function messageOf(rejection: unknown): string {
    if (rejection instanceof Error && rejection.message.trim() !== '') {
        return rejection.message;
    }

    return typeof rejection === 'string' && rejection.trim() !== '' ? rejection : FAILED;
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
    const [pending, setPending] = useState(false);
    const isOpen = open ?? ownOpen;
    const field = useRef<HTMLTextAreaElement>(null);
    // What had focus as the dialog opened, to give it back when there is no trigger to.
    const opener = useRef<Element | null>(null);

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
                if (!(pending && !next)) {
                    setOpen(next);
                }
            }}
        >
            {trigger !== undefined && <DialogTrigger asChild>{trigger}</DialogTrigger>}
            <DialogContent
                aria-busy={pending}
                onOpenAutoFocus={(event) => {
                    opener.current = document.activeElement;
                    event.preventDefault();
                    field.current?.focus();
                }}
                onCloseAutoFocus={(event) => {
                    onCloseAutoFocus?.(event);

                    // Radix gives focus back to a trigger only; a controlled dialog gives it back to its opener.
                    if (!event.defaultPrevented && trigger === undefined) {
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
                    pending={pending}
                    setPending={setPending}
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
        pending: boolean;
        setPending: (pending: boolean) => void;
        close: () => void;
    };

/**
 * The dialog's form. It mounts with the dialog's content, so each opening
 * starts with an empty reason and no messages.
 */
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
    pending,
    setPending,
    close,
}: ReasonFormProps) {
    const id = useId();
    const [reason, setReason] = useState('');
    const [tried, setTried] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);

    const trimmed = reason.trim();
    const problem =
        trimmed.length === 0
            ? minLength > 1
                ? `Give a reason of at least ${minLength} characters.`
                : 'Give a reason.'
            : trimmed.length < minLength
              ? `Give a reason of at least ${minLength} characters.`
              : maxLength !== undefined && trimmed.length > maxLength
                ? `Keep the reason to ${maxLength} characters.`
                : null;
    const message = (tried ? problem : null) ?? failure ?? error;

    const counterId = `${id}-counter`;
    const messageId = `${id}-message`;
    const describedBy =
        [maxLength === undefined ? null : counterId, message === null ? null : messageId]
            .filter((part) => part !== null)
            .join(' ') || undefined;

    const send = async () => {
        if (pending) {
            return;
        }

        setTried(true);

        if (problem !== null) {
            field.current?.focus();

            return;
        }

        setFailure(null);
        setPending(true);

        try {
            await onConfirm(trimmed);
        } catch (rejection) {
            setPending(false);
            setFailure(messageOf(rejection));
            field.current?.focus();

            return;
        }

        setPending(false);
        close();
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
        <form noValidate onSubmit={onSubmit} className="grid gap-4">
            <DialogHeader>
                <DialogTitle>{title}</DialogTitle>
                {description !== undefined && <DialogDescription>{description}</DialogDescription>}
            </DialogHeader>
            <div className="grid gap-2">
                <Label htmlFor={`${id}-reason`}>{reasonLabel}</Label>
                <Textarea
                    ref={field}
                    id={`${id}-reason`}
                    value={reason}
                    placeholder={placeholder}
                    readOnly={pending}
                    aria-invalid={message !== null}
                    aria-describedby={describedBy}
                    onChange={(event) => setReason(event.target.value)}
                    onKeyDown={onKeyDown}
                />
                {maxLength !== undefined && (
                    <p
                        id={counterId}
                        className={
                            trimmed.length > maxLength
                                ? 'text-xs text-red-600 dark:text-red-400'
                                : 'text-xs text-muted-foreground'
                        }
                    >
                        {trimmed.length} of {maxLength} characters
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
