import { RotateCcwIcon, SquareIcon } from 'lucide-react';
import { useState } from 'react';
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
 * Escape or once answered, and gives focus back to the status.
 */
export function ReasonStatus({ node, onAnswer, onSteer }: { node: RunNode } & RunCallbacks) {
    const [open, setOpen] = useState(false);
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
                    type="button"
                    data-part="reason"
                    aria-label={failed ? `${label}: see why` : `${label}: see what is asked`}
                    className="cursor-pointer rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                    <RunStatusBadge status={node.status} className="underline decoration-dotted underline-offset-2" />
                </button>
            </DialogTrigger>
            <DialogContent>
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
 * A card's steering, when the app passes `onSteer`: Stop while it is live,
 * Retry once it has failed or stopped. A card done or not started has none.
 */
export function SteerButtons({ node, onSteer }: { node: RunNode; onSteer?: RunCallbacks['onSteer'] }) {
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
                <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Stop ${node.name}`}
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => onSteer(node, { type: 'stop' })}
                >
                    <SquareIcon aria-hidden="true" className="size-3" />
                    Stop
                </Button>
            ) : (
                <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Retry ${node.name}`}
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => onSteer(node, { type: 'retry' })}
                >
                    <RotateCcwIcon aria-hidden="true" className="size-3" />
                    Retry
                </Button>
            )}
        </div>
    );
}
