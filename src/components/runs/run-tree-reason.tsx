import { CircleAlertIcon, RotateCcwIcon, SquareIcon } from 'lucide-react';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { moveFocus, useHideOthers } from '../../lib/docs/shadow-focus';
import { SettleLayoutContext, useSettledClick } from '../../lib/runs/settled-click';
import type { SettledClick, SettleLayout } from '../../lib/runs/settled-click';
import { isEnded, isLive, RunStatusBadge, statusLabel } from '../../lib/runs/status';
import { cutText, dataText, nodeName, plainText } from '../../lib/runs/text';
import type { RunAnswer, RunNode, RunSteer } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Alert, AlertTitle } from '../alert';
import { Button } from '../button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '../dialog';
import { Isolated } from '../../lib/runs/isolated';

/**
 * The focus outline of the run views' own buttons: 3:1 or more in both
 * themes, and in Tailwind 4 given a style again on focus, so it shows in a
 * shadow root too, where the shared `Button`'s ring draws nothing.
 */
export const BUTTON_FOCUS =
    'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground';

/** How long Stop says "Stopping…" after a press, and takes no other: a second Stop does no harm, a Stop that cannot be sent does. */
export const STOP_HOLD_MS = 3_000;

/** How much of the host's message on a send that was not taken its alert shows and reads out. */
export const NOT_TAKEN_LENGTH = 280;

export type RunCallbacks = {
    onAnswer?: (node: RunNode, answer: RunAnswer) => void;
    onSteer?: (node: RunNode, steer: RunSteer) => void;
};

/**
 * Calls `handBack` when the component goes while focus is in one of
 * `parts`: an answer or a steer moves a card on, and the button pressed
 * goes with the status it belonged to, so focus goes back to the card
 * rather than to the page. It reads what has focus in each part's own
 * root, as in a shadow root the page's active element is the root's host.
 */
export function useHandBackFocus(parts: RefObject<HTMLElement | null>[], handBack: (() => void) | undefined): void {
    const latest = useRef({ parts, handBack });

    latest.current = { parts, handBack };

    useLayoutEffect(
        () => () => {
            const { parts: current, handBack: give } = latest.current;
            const holdsFocus = (part: HTMLElement | null) => {
                const active = part === null ? null : ((part.getRootNode() as Partial<Document | ShadowRoot>).activeElement ?? null);

                return part !== null && active !== null && part.contains(active);
            };

            if (current.some((part) => holdsFocus(part.current))) {
                give?.();
            }
        },
        [],
    );
}

/**
 * Makes a dialog drawn in a shadow root (`container`) modal there, as Radix
 * makes it in the page. In a shadow root Radix's focus trap and aria-hidden
 * read `document.activeElement` and `document.body`, which see only the
 * host (see lib/docs/shadow-focus). So on the dialog's box, `ref` keeps
 * `content` and hides the rest of the root from assistive technology, its
 * live regions kept, and `onKeyDown` takes Tab and Shift+Tab round the
 * dialog's buttons and fields. In the page, with no `container`, neither
 * does anything, and Radix does the work.
 */
export function useShadowModal(
    container: ShadowRoot | undefined,
    content: RefObject<HTMLDivElement | null>,
): { ref: (element: HTMLDivElement | null) => void; onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void } {
    /* The dialog's box while it is open: Radix mounts it a render after the dialog opens. */
    const [box, setBox] = useState<HTMLDivElement | null>(null);
    const ref = useCallback(
        (element: HTMLDivElement | null) => {
            content.current = element;
            setBox(element);
        },
        [content],
    );

    useHideOthers(container ?? null, box);

    const onKeyDown = useCallback(
        (event: KeyboardEvent<HTMLDivElement>) => {
            if (event.key !== 'Tab' || container === undefined) {
                return;
            }

            event.preventDefault();
            moveFocus([...event.currentTarget.querySelectorAll<HTMLElement>('button, input')], container, event.shiftKey ? 'previous' : 'next', true);
        },
        [container],
    );

    return { ref, onKeyDown };
}

/**
 * A card opens its reason when it carries one, whatever its status: why it
 * failed or stopped, what it waits on, or what it asks a person. A failed
 * card or one that needs a person opens even without one when the app can
 * act on it (retry the one, answer the other). With neither there is
 * nothing to open.
 */
export function opensReason(node: RunNode, { onAnswer, onSteer }: RunCallbacks): boolean {
    if (dataText(node.reason) !== '') {
        return true;
    }

    return (node.status === 'failed' && onSteer !== undefined) || (node.status === 'needs-person' && onAnswer !== undefined);
}

/**
 * A card's status as a button that opens its reason in a dialog, with
 * Approve and Reject for a card that needs a person when the app passes
 * `onAnswer`, and Retry for a failed one when it passes `onSteer`. The
 * node's name and reason are the host's text, each isolated, so a
 * bidirectional control in one does not reorder the words after it. The
 * dialog opens with focus on what it says, so a held or doubled key on the
 * status does not answer before the question is read; it closes on Escape
 * or once answered, and gives focus back to the status, or, when an answer
 * or retry has moved the card on and the status has gone, to
 * `handBackFocus`. Its answers and Retry take a pointer's click only once
 * they have stood half a second (see `ReasonActions`). When it closes, for
 * any reason, every guard in the view waits again, as a click aimed at the
 * dialog would land on what stood under it. In a shadow root it opens
 * inside that root, and is modal there too (see `useShadowModal`).
 * `sentAnswer` is the answer sent to this gate that still waits on the
 * host, and `retrying` says a retry sent waits: the buttons then say so
 * and take no press.
 */
export function ReasonStatus({
    node,
    onAnswer,
    onSteer,
    handBackFocus,
    tabIndex,
    place,
    sentAnswer = null,
    retrying = false,
}: {
    node: RunNode;
    handBackFocus?: () => void;
    tabIndex?: number;
    place?: unknown;
    sentAnswer?: RunAnswer | null;
    retrying?: boolean;
} & RunCallbacks) {
    const [open, setOpen] = useState(false);
    const [container, setContainer] = useState<ShadowRoot | undefined>(undefined);
    const trigger = useRef<HTMLButtonElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const modal = useShadowModal(container, content);
    const description = useRef<HTMLParagraphElement>(null);
    /*
     | The view's checks, and one more as the dialog's open animation ends:
     | its zoom moves the buttons once they have mounted.
     */
    const layout = useContext(SettleLayoutContext);
    const dialogLayout = useMemo<SettleLayout | null>(
        () =>
            layout === null
                ? null
                : {
                      ...layout,
                      watch: (guard) => {
                          const off = layout.watch(guard);
                          const element = content.current;

                          element?.addEventListener('animationend', guard.check);

                          return () => {
                              off();
                              element?.removeEventListener('animationend', guard.check);
                          };
                      },
                  },
        [layout],
    );

    /*
     | Each opening is new, even one as the dialog fades out, which shows its
     | content again still mounted: its answers or Retry mount afresh, and
     | wait half a second from this opening (see ReasonActions).
     */
    const [opening, setOpening] = useState(0);
    /* Whether this opening shows content still mounted as it fades out. */
    const reopened = useRef(false);

    useHandBackFocus([trigger, content], handBackFocus);

    /* Closed, or gone while open: what stood under the dialog waits again. */
    useLayoutEffect(() => {
        if (!open || layout === null) {
            return;
        }

        return () => layout.restart();
    }, [open, layout]);

    /* Radix focuses what the dialog says only as its content mounts: an opening as it fades out does so here. */
    useLayoutEffect(() => {
        if (reopened.current) {
            reopened.current = false;
            description.current?.focus();
        }
    }, [opening]);

    const openChange = (next: boolean) => {
        if (next) {
            const root = trigger.current?.getRootNode();

            setContainer(typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : undefined);
            reopened.current = content.current !== null;
            setOpening((count) => count + 1);
        }

        setOpen(next);
    };

    const failed = node.status === 'failed';
    const asks = node.status === 'needs-person';
    const name = nodeName(node);
    const reason = dataText(node.reason);
    const label = statusLabel(node.status);
    const act = (action: () => void) => {
        action();
        setOpen(false);
    };
    const answers = asks && onAnswer ? onAnswer : undefined;
    const retries = failed && onSteer ? onSteer : undefined;

    return (
        <Dialog open={open} onOpenChange={openChange}>
            <DialogTrigger asChild>
                <button
                    ref={trigger}
                    type="button"
                    tabIndex={tabIndex}
                    data-part="reason"
                    aria-label={asks ? `${label}: see what is asked` : `${label}: see why`}
                    className="cursor-pointer rounded-md outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                    <RunStatusBadge status={node.status} className="underline decoration-dotted underline-offset-2" />
                </button>
            </DialogTrigger>
            <DialogContent
                ref={modal.ref}
                container={container}
                onKeyDown={modal.onKeyDown}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    description.current?.focus();
                }}
                onCloseAutoFocus={(event) => {
                    if (!trigger.current?.isConnected) {
                        event.preventDefault();
                        handBackFocus?.();
                    }
                }}
            >
                <DialogHeader>
                    <DialogTitle aria-label={`${plainText(name)}: ${label}`}>
                        <Isolated>{name}</Isolated>: {label}
                    </DialogTitle>
                    <DialogDescription ref={description} tabIndex={-1} className={cn('rounded-sm whitespace-pre-wrap text-foreground', BUTTON_FOCUS)}>
                        {reason ? (
                            <Isolated>{reason}</Isolated>
                        ) : failed ? (
                            'It does not say why it failed.'
                        ) : (
                            'It does not say what it asks.'
                        )}
                    </DialogDescription>
                </DialogHeader>
                {answers || retries ? (
                    <SettleLayoutContext.Provider value={dialogLayout}>
                        <ReasonActions
                            key={opening}
                            node={node}
                            onAnswer={answers}
                            onSteer={retries}
                            place={place}
                            sentAnswer={sentAnswer}
                            retrying={retrying}
                            act={act}
                        />
                    </SettleLayoutContext.Provider>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}

/** The words on an answer's button, as it waits to be pressed and once it is being sent. */
export const ANSWER_BUTTONS: Record<RunAnswer, { text: string; sending: string }> = {
    approve: { text: 'Approve', sending: 'Approving…' },
    reject: { text: 'Reject', sending: 'Rejecting…' },
};

/**
 * Notes whether the last key pressed on a button was a repeated Enter or
 * Space, so its click can be ignored: a key held past the system's repeat
 * delay presses the button again, and an answer is not given twice that
 * way. Another key held, such as Tab, costs no click.
 */
function useRepeatedKey(): { onKeyDown: (event: KeyboardEvent<HTMLElement>) => void; repeated: () => boolean } {
    const repeat = useRef(false);

    return useMemo(
        () => ({
            onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
                repeat.current = event.repeat && (event.key === 'Enter' || event.key === ' ');
            },
            repeated: () => {
                const was = repeat.current;

                repeat.current = false;

                return was;
            },
        }),
        [],
    );
}

/**
 * Approve and Reject for a gate, for any run view: guarded by `settled`
 * (see `useSettledClick`), which the view measures from what holds them.
 * While an answer sent waits (`sending`), both say so, are
 * `aria-disabled`, and take no press. A click from a repeated key counts
 * for nothing. With `name`, each button's name says which gate it answers.
 * Reject's outline border has a style of its own, so it shows in a shadow
 * root.
 */
export function AnswerButtons({
    sending,
    settled,
    onAnswer,
    name,
    size,
}: {
    sending: RunAnswer | null;
    settled: SettledClick;
    onAnswer: (answer: RunAnswer) => void;
    name?: string;
    size?: 'sm';
}) {
    const keys = useRepeatedKey();

    return (['approve', 'reject'] as const).map((given) => {
        const words = ANSWER_BUTTONS[given];
        const sent = sending === given;
        const said = sent ? words.sending : words.text;

        return (
            <Button
                key={given}
                size={size}
                variant={given === 'approve' ? 'default' : 'outline'}
                className={cn(size === 'sm' && 'h-7 px-2 text-xs', given === 'reject' && 'border-solid', BUTTON_FOCUS, 'aria-disabled:cursor-progress aria-disabled:opacity-60')}
                aria-label={name === undefined ? undefined : sent ? `${words.sending.slice(0, -1)} ${plainText(name)}…` : `${words.text} ${plainText(name)}`}
                aria-disabled={sending !== null || undefined}
                onPointerDown={settled.onPointerDown}
                onKeyDown={keys.onKeyDown}
                onClick={(event) => {
                    if (!keys.repeated() && sending === null && settled.counts(event)) {
                        onAnswer(given);
                    }
                }}
            >
                {said}
            </Button>
        );
    });
}

/**
 * A reason dialog's Approve and Reject, or Retry. They mount afresh as each
 * opening starts, one as the dialog fades out too, so the second click of a
 * double click on the status, which lands where the first answer has just
 * appeared, does not answer: a pointer's click counts only once they have
 * stood half a second where they are (see `useSettledClick`), measured
 * again as the dialog's open animation ends.
 * A key press counts at once, but not a repeated one. While an answer sent
 * waits (`sentAnswer`), both answers say so and take no press, and so does
 * Retry while a retry waits.
 */
function ReasonActions({
    node,
    onAnswer,
    onSteer,
    place,
    sentAnswer,
    retrying,
    act,
}: {
    node: RunNode;
    place: unknown;
    sentAnswer: RunAnswer | null;
    retrying: boolean;
    act: (action: () => void) => void;
} & RunCallbacks) {
    const footer = useRef<HTMLDivElement>(null);
    const settled = useSettledClick(place, footer);
    const keys = useRepeatedKey();

    return (
        <DialogFooter ref={footer}>
            {onAnswer ? <AnswerButtons sending={sentAnswer} settled={settled} onAnswer={(given) => act(() => onAnswer(node, given))} /> : null}
            {onSteer ? (
                <Button
                    className={cn(BUTTON_FOCUS, 'aria-disabled:cursor-progress aria-disabled:opacity-60')}
                    aria-disabled={retrying || undefined}
                    onPointerDown={settled.onPointerDown}
                    onKeyDown={keys.onKeyDown}
                    onClick={(event) => {
                        if (!keys.repeated() && !retrying && settled.counts(event)) {
                            act(() => onSteer(node, { type: 'retry' }));
                        }
                    }}
                >
                    {retrying ? 'Retrying…' : 'Retry'}
                </Button>
            ) : null}
        </DialogFooter>
    );
}

/**
 * Why an answer, or a steer, was not taken: the host's message, beside the
 * card it was for or over the view, cut to `NOT_TAKEN_LENGTH` characters,
 * as an alert reads it all out. Its border has a style of its own, and its
 * icon's nudge down a translate written out, so both show in a shadow root.
 */
export function NotTaken({ title, text }: { title: string; text: string }) {
    return (
        <Alert variant="destructive" data-part="not-taken" className="mt-2 border-solid [&>svg]:[translate:0_calc(var(--spacing)*0.5)]">
            <CircleAlertIcon aria-hidden="true" />
            <AlertTitle>{title}</AlertTitle>
            <div data-part="message" className="col-start-2 text-foreground [overflow-wrap:anywhere]">
                <Isolated>{cutText(text, NOT_TAKEN_LENGTH)}</Isolated>
            </div>
        </Alert>
    );
}

/**
 * One steering button. Stop and Retry are each their own, so a Stop that
 * moves its card on goes, focus going back to `handBackFocus`, and a second
 * press of the same key does not retry what was just stopped. A pointer's
 * click counts only once the button has stood half a second where it is
 * (see `useSettledClick`), so the second click of a double click on Retry
 * does not stop what the first retried, and the second click of a double
 * click (`detail` 2 or more) never counts. After a press, Stop says
 * "Stopping…" and takes no other for `STOP_HOLD_MS`, then takes a press
 * again, whatever the host says. Retry says "Retrying…" and takes no
 * other until its card's status or attempt changes (its key does) or
 * `failures` moves on: the host said a steer was not taken. A view that
 * holds what was sent says so with `retrying`, so a Retry drawn again
 * while its retry waits says it too. Focused, it takes the outline the
 * card's other buttons take, 3:1 or more in both themes, as the shared
 * `Button`'s own ring is fainter than that on a card, and its border has
 * a style of its own, so both show in a shadow root.
 */
function SteerButton({
    node,
    steer,
    onSteer,
    handBackFocus,
    tabIndex,
    place,
    failures = 0,
    retrying = false,
}: {
    node: RunNode;
    steer: 'stop' | 'retry';
    onSteer: NonNullable<RunCallbacks['onSteer']>;
    handBackFocus?: () => void;
    tabIndex?: number;
    place?: unknown;
    failures?: number;
    retrying?: boolean;
}) {
    const button = useRef<HTMLButtonElement>(null);
    const settled = useSettledClick(place, button);
    const sent = useRef<number | null>(null);
    const [sentAt, setSentAt] = useState<number | null>(null);
    const [stopping, setStopping] = useState(false);
    const Icon = steer === 'stop' ? SquareIcon : RotateCcwIcon;
    const text = steer === 'stop' ? 'Stop' : 'Retry';
    const name = plainText(nodeName(node));
    const sending = steer === 'retry' ? retrying || (sentAt !== null && sentAt === failures) : stopping;
    const said = steer === 'stop' ? 'Stopping' : 'Retrying';

    useHandBackFocus([button], handBackFocus);

    useEffect(() => {
        if (!stopping) {
            return;
        }

        const timer = setTimeout(() => setStopping(false), STOP_HOLD_MS);

        return () => clearTimeout(timer);
    }, [stopping]);

    return (
        <Button
            ref={button}
            tabIndex={tabIndex}
            size="sm"
            variant="outline"
            aria-label={sending ? `${said} ${name}…` : `${text} ${name}`}
            aria-disabled={sending || undefined}
            className={cn('h-7 gap-1 border-solid px-2 text-xs', BUTTON_FOCUS, 'aria-disabled:cursor-progress aria-disabled:opacity-60')}
            onPointerDown={settled.onPointerDown}
            onClick={(event) => {
                if (event.detail > 1 || sending || (steer === 'retry' && sent.current === failures) || !settled.counts(event)) {
                    return;
                }

                if (steer === 'retry') {
                    sent.current = failures;
                    setSentAt(failures);
                } else {
                    setStopping(true);
                }

                onSteer(node, { type: steer });
            }}
        >
            <Icon aria-hidden="true" className="size-3" />
            {sending ? `${said}…` : text}
        </Button>
    );
}

/**
 * A card's steering, when the app passes `onSteer`: Stop while it is live,
 * Retry once it has failed or stopped. A card done or not started has none.
 * `place` says where the card stands in its list, for a view whose steps
 * move (the run timeline orders them by start): a move makes a pointer's
 * click wait half a second again. `failures` counts the times the host said
 * a steer was not taken: a pending Retry takes a press again when it moves
 * on. `retrying` says the view still holds a retry sent to this card.
 */
export function SteerButtons({
    node,
    onSteer,
    handBackFocus,
    tabIndex,
    place,
    failures,
    retrying,
}: {
    node: RunNode;
    /*
     | Written out, not as RunCallbacks['onSteer']: react-docgen, which
     | Storybook builds a props table with, gives an indexed type no
     | signature, and Storybook then fails to type the prop.
     */
    onSteer?: (node: RunNode, steer: RunSteer) => void;
    handBackFocus?: () => void;
    tabIndex?: number;
    place?: unknown;
    failures?: number;
    retrying?: boolean;
}) {
    if (!onSteer) {
        return null;
    }

    const live = isLive(node.status);
    const retry = isEnded(node.status) && node.status !== 'done';

    if (!live && !retry) {
        return null;
    }

    return (
        <div data-part="steer" className="mt-2 flex gap-1">
            {live ? (
                <SteerButton
                    key="stop"
                    node={node}
                    steer="stop"
                    onSteer={onSteer}
                    handBackFocus={handBackFocus}
                    tabIndex={tabIndex}
                    place={place}
                />
            ) : (
                <SteerButton
                    key={JSON.stringify(['retry', node.status, typeof node.attempt === 'number' ? node.attempt : 1])}
                    node={node}
                    steer="retry"
                    onSteer={onSteer}
                    handBackFocus={handBackFocus}
                    tabIndex={tabIndex}
                    place={place}
                    failures={failures}
                    retrying={retrying}
                />
            )}
        </div>
    );
}
