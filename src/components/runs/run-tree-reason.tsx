import { CircleAlertIcon, RotateCcwIcon, SquareIcon } from 'lucide-react';
import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, RefObject } from 'react';
import { SettleLayoutContext, useSettledClick } from '../../lib/runs/settled-click';
import type { SettleLayout } from '../../lib/runs/settled-click';
import { isEnded, isLive, RunStatusBadge, statusLabel } from '../../lib/runs/status';
import { dataText, nodeName, plainText } from '../../lib/runs/text';
import type { RunAnswer, RunNode, RunSteer } from '../../lib/runs/types';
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

export type RunCallbacks = {
    onAnswer?: (node: RunNode, answer: RunAnswer) => void;
    onSteer?: (node: RunNode, steer: RunSteer) => void;
};

/**
 * Calls `handBack` when the component goes while focus is in one of
 * `parts`: an answer or a steer moves a card on, and the button pressed
 * goes with the status it belonged to, so focus goes back to the card
 * rather than to the page.
 */
export function useHandBackFocus(parts: RefObject<HTMLElement | null>[], handBack: (() => void) | undefined): void {
    const latest = useRef({ parts, handBack });

    latest.current = { parts, handBack };

    useLayoutEffect(
        () => () => {
            const active = document.activeElement;
            const { parts: current, handBack: give } = latest.current;

            if (active && current.some((part) => part.current?.contains(active))) {
                give?.();
            }
        },
        [],
    );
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
 * dialog takes focus to its first answer (to Close without one), closes on
 * Escape or once answered, and gives focus back to the status, or, when an
 * answer or retry has moved the card on and the status has gone, to
 * `handBackFocus`. Its answers and Retry take a pointer's click only once
 * they have stood half a second (see `ReasonActions`). `sentAnswer` is the
 * answer sent to this gate that still waits on the host, and `retrying`
 * says a retry sent waits: the buttons then say so and take no press.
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
    const trigger = useRef<HTMLButtonElement>(null);
    const content = useRef<HTMLDivElement>(null);
    /*
     | The dialog stands over the page, not in the view: its buttons are
     | measured from the viewport's corner, on the view's own checks.
     */
    const layout = useContext(SettleLayoutContext);
    const dialogLayout = useMemo<SettleLayout | null>(
        () => (layout === null ? null : { watch: layout.watch, origin: () => null }),
        [layout],
    );

    useHandBackFocus([trigger, content], handBackFocus);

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
        <Dialog open={open} onOpenChange={setOpen}>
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
                ref={content}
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
                    <DialogDescription className="whitespace-pre-wrap text-foreground">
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
const ANSWER_BUTTONS: Record<RunAnswer, { text: string; sending: string }> = {
    approve: { text: 'Approve', sending: 'Approving…' },
    reject: { text: 'Reject', sending: 'Rejecting…' },
};

/**
 * A reason dialog's Approve and Reject, or Retry. They mount as the dialog
 * opens, so the second click of a double click on the status, which lands
 * where the first answer has just appeared, does not answer: a pointer's
 * click counts only once they have stood half a second where they are (see
 * `useSettledClick`). A key press counts at once. While an answer sent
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
    const press = (held: boolean, action: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
        if (!held && settled.counts(event)) {
            act(action);
        }
    };

    return (
        <DialogFooter ref={footer}>
            {onAnswer
                ? (['approve', 'reject'] as const).map((given) => {
                      const words = ANSWER_BUTTONS[given];

                      return (
                          <Button
                              key={given}
                              variant={given === 'approve' ? 'default' : 'outline'}
                              className="aria-disabled:cursor-progress aria-disabled:opacity-60"
                              aria-disabled={sentAnswer !== null || undefined}
                              onPointerDown={settled.onPointerDown}
                              onClick={press(sentAnswer !== null, () => onAnswer(node, given))}
                          >
                              {sentAnswer === given ? words.sending : words.text}
                          </Button>
                      );
                  })
                : null}
            {onSteer ? (
                <Button
                    className="aria-disabled:cursor-progress aria-disabled:opacity-60"
                    aria-disabled={retrying || undefined}
                    onPointerDown={settled.onPointerDown}
                    onClick={press(retrying, () => onSteer(node, { type: 'retry' }))}
                >
                    {retrying ? 'Retrying…' : 'Retry'}
                </Button>
            ) : null}
        </DialogFooter>
    );
}

/** Why an answer, or a steer, was not taken: the host's message, beside the card it was for or over the view. */
export function NotTaken({ title, text }: { title: string; text: string }) {
    return (
        <Alert variant="destructive" data-part="not-taken" className="mt-2">
            <CircleAlertIcon aria-hidden="true" />
            <AlertTitle>{title}</AlertTitle>
            <div className="col-start-2 text-foreground [overflow-wrap:anywhere]">
                <Isolated>{text}</Isolated>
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
 * click (`detail` 2 or more) never counts. After a press, Retry says
 * "Retrying…" and takes no other until its card's status or attempt
 * changes (its key does) or `failures` moves on: the host said a steer was
 * not taken. Focused, it takes the outline the card's other buttons take,
 * 3:1 or more in both themes, as the shared `Button`'s own ring is fainter
 * than that on a card.
 */
function SteerButton({
    node,
    steer,
    onSteer,
    handBackFocus,
    tabIndex,
    place,
    failures = 0,
}: {
    node: RunNode;
    steer: 'stop' | 'retry';
    onSteer: NonNullable<RunCallbacks['onSteer']>;
    handBackFocus?: () => void;
    tabIndex?: number;
    place?: unknown;
    failures?: number;
}) {
    const button = useRef<HTMLButtonElement>(null);
    const settled = useSettledClick(place, button);
    const sent = useRef<number | null>(null);
    const [sentAt, setSentAt] = useState<number | null>(null);
    const Icon = steer === 'stop' ? SquareIcon : RotateCcwIcon;
    const text = steer === 'stop' ? 'Stop' : 'Retry';
    const name = plainText(nodeName(node));
    const sending = steer === 'retry' && sentAt !== null && sentAt === failures;

    useHandBackFocus([button], handBackFocus);

    return (
        <Button
            ref={button}
            tabIndex={tabIndex}
            size="sm"
            variant="outline"
            aria-label={sending ? `Retrying ${name}…` : `${text} ${name}`}
            aria-disabled={sending || undefined}
            className="h-7 gap-1 px-2 text-xs outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground aria-disabled:cursor-progress aria-disabled:opacity-60"
            onPointerDown={settled.onPointerDown}
            onClick={(event) => {
                if (event.detail > 1 || (steer === 'retry' && sent.current === failures) || !settled.counts(event)) {
                    return;
                }

                if (steer === 'retry') {
                    sent.current = failures;
                    setSentAt(failures);
                }

                onSteer(node, { type: steer });
            }}
        >
            <Icon aria-hidden="true" className="size-3" />
            {sending ? 'Retrying…' : text}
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
 * on.
 */
export function SteerButtons({
    node,
    onSteer,
    handBackFocus,
    tabIndex,
    place,
    failures,
}: {
    node: RunNode;
    onSteer?: RunCallbacks['onSteer'];
    handBackFocus?: () => void;
    tabIndex?: number;
    place?: unknown;
    failures?: number;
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
                />
            )}
        </div>
    );
}
