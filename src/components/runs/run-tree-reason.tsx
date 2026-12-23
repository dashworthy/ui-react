import { RotateCcwIcon, SquareIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { isEnded, isLive, RunStatusBadge, statusLabel } from '../../lib/runs/status';
import type { RunAnswer, RunNode, RunSteer } from '../../lib/runs/types';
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
 * A failed card opens why it failed, and a card that needs a person opens
 * what it asks, when it carries a reason, or when the app can act on it
 * (answer the one, retry the other). With neither there is nothing to open.
 */
export function opensReason(node: RunNode, { onAnswer, onSteer }: RunCallbacks): boolean {
    if (node.status === 'failed') {
        return Boolean(node.reason) || onSteer !== undefined;
    }

    if (node.status === 'needs-person') {
        return Boolean(node.reason) || onAnswer !== undefined;
    }

    return false;
}

/**
 * A card's status as a button that opens its reason in a dialog, with
 * Approve and Reject for a card that needs a person when the app passes
 * `onAnswer`, and Retry for a failed one when it passes `onSteer`. The
 * dialog takes focus to its first answer (to Close without one), closes on
 * Escape or once answered, and gives focus back to the status, or, when an
 * answer or retry has moved the card on and the status has gone, to
 * `handBackFocus`.
 */
export function ReasonStatus({
    node,
    onAnswer,
    onSteer,
    handBackFocus,
    tabIndex,
}: { node: RunNode; handBackFocus?: () => void; tabIndex?: number } & RunCallbacks) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const content = useRef<HTMLDivElement>(null);

    useHandBackFocus([trigger, content], handBackFocus);

    const failed = node.status === 'failed';
    const label = statusLabel(node.status);
    const act = (action: () => void) => {
        action();
        setOpen(false);
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <button
                    ref={trigger}
                    type="button"
                    tabIndex={tabIndex}
                    data-part="reason"
                    aria-label={failed ? `${label}: see why` : `${label}: see what is asked`}
                    className="cursor-pointer rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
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
                    <DialogTitle>
                        {node.name}: {label}
                    </DialogTitle>
                    <DialogDescription className="whitespace-pre-wrap text-foreground">
                        {node.reason || (failed ? 'It does not say why it failed.' : 'It does not say what it asks.')}
                    </DialogDescription>
                </DialogHeader>
                {(!failed && onAnswer) || (failed && onSteer) ? (
                    <DialogFooter>
                        {!failed && onAnswer ? (
                            <>
                                <Button onClick={() => act(() => onAnswer(node, 'approve'))}>Approve</Button>
                                <Button variant="outline" onClick={() => act(() => onAnswer(node, 'reject'))}>
                                    Reject
                                </Button>
                            </>
                        ) : null}
                        {failed && onSteer ? (
                            <Button onClick={() => act(() => onSteer(node, { type: 'retry' }))}>Retry</Button>
                        ) : null}
                    </DialogFooter>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}

/**
 * One steering button. Stop and Retry are each their own, so a Stop that
 * moves its card on goes, focus going back to `handBackFocus`, and a second
 * press of the same key does not retry what was just stopped.
 */
function SteerButton({
    node,
    steer,
    onSteer,
    handBackFocus,
    tabIndex,
}: {
    node: RunNode;
    steer: 'stop' | 'retry';
    onSteer: NonNullable<RunCallbacks['onSteer']>;
    handBackFocus?: () => void;
    tabIndex?: number;
}) {
    const button = useRef<HTMLButtonElement>(null);
    const Icon = steer === 'stop' ? SquareIcon : RotateCcwIcon;
    const text = steer === 'stop' ? 'Stop' : 'Retry';

    useHandBackFocus([button], handBackFocus);

    return (
        <Button
            ref={button}
            tabIndex={tabIndex}
            size="sm"
            variant="outline"
            aria-label={`${text} ${node.name}`}
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => onSteer(node, { type: steer })}
        >
            <Icon aria-hidden="true" className="size-3" />
            {text}
        </Button>
    );
}

/**
 * A card's steering, when the app passes `onSteer`: Stop while it is live,
 * Retry once it has failed or stopped. A card done or not started has none.
 */
export function SteerButtons({
    node,
    onSteer,
    handBackFocus,
    tabIndex,
}: {
    node: RunNode;
    onSteer?: RunCallbacks['onSteer'];
    handBackFocus?: () => void;
    tabIndex?: number;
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
                />
            ) : (
                <SteerButton
                    key="retry"
                    node={node}
                    steer="retry"
                    onSteer={onSteer}
                    handBackFocus={handBackFocus}
                    tabIndex={tabIndex}
                />
            )}
        </div>
    );
}
