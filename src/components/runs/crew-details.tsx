import { MessageSquareIcon, SendIcon } from 'lucide-react';
import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { crewContext, crewTools } from '../../lib/runs/crew';
import type { CrewSent } from '../../lib/runs/crew';
import { formatClockRange, formatClockTime, formatDuration, formatTokens } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { SettleLayoutContext, useSettledClick } from '../../lib/runs/settled-click';
import type { SettleLayout } from '../../lib/runs/settled-click';
import { statusLabel } from '../../lib/runs/status';
import { dataText, nodeName, plainText } from '../../lib/runs/text';
import { spanOf, spanMs, toMs } from '../../lib/runs/time';
import type { RunIndexEntry } from '../../lib/runs/tree';
import type { RunAnswer, RunNode, RunSteer } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Button } from '../button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../dialog';
import { contextWords, visitText } from './crew-card';
import { AnswerButtons, BUTTON_FOCUS, NotTaken, SteerButtons, useShadowModal } from './run-tree-reason';

/**
 * Now, for the time in a member's details: its own context, so a tick draws
 * again that time alone, and no card. Null on a server, and while the page
 * hydrates, without the app's clock.
 */
export const CrewNowContext = createContext<number | null>(null);

/** The title of the alert that says a steer was not taken, by what was sent. */
export function steerNotTaken(sent: CrewSent): string {
    return sent === 'message' ? 'The message was not sent' : sent === 'stop' ? 'Stop was not taken' : 'Retry was not taken';
}

/** The most tools a member's details name; the rest are counted. */
export const TOOLS_LISTED = 50;

/** What a member's reason is, by its status: why it failed or stopped, what it asks a person, or what it waits on. */
function reasonLead(node: RunNode): string {
    switch (node.status) {
        case 'failed':
            return 'Why it failed';
        case 'stopped':
            return 'Why it stopped';
        case 'needs-person':
            return 'What it asks';
        case 'waiting':
            return 'What it waits on';
        default:
            return 'Note';
    }
}

/** A member's own time, as of now: how long, and from when to when; nothing before it starts, or while there is no now and it is live. */
function TimeRow({ node, timeZone }: { node: RunNode; timeZone?: string }) {
    const now = useContext(CrewNowContext);
    const span = spanOf(node, now ?? 0);

    if (span === null) {
        return null;
    }

    if (span.live && now === null) {
        return <Row term="Time">Since {formatClockTime(span.start, timeZone)}</Row>;
    }

    const ms = spanMs(span);

    if (ms === null) {
        return <Row term="Time">From {formatClockTime(span.start, timeZone)}</Row>;
    }

    const [start, end] = formatClockRange(span.start, span.end!, timeZone);

    return (
        <Row term="Time">
            <span data-part="time" data-live={span.live || undefined} className="tabular-nums">
                {span.live ? `${formatDuration(ms)} so far, since ${start}` : `${formatDuration(ms)}, from ${start} to ${end}`}
            </span>
        </Row>
    );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
    return (
        <div className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
        </div>
    );
}

export type CrewDetailsProps = {
    entry: RunIndexEntry;
    /** The name of the member that gave this one its last handoff, when it is in the crew. */
    giverName: string | null;
    /** Where the dialog is drawn: the shadow root the crew is in, or the page's body. */
    container?: ShadowRoot;
    /** Closes the details. */
    onClose: () => void;
    /** Gives focus back to the member's card, or to the crew when the card has gone. */
    handBack: () => void;
    /** Answers the member's gate: given only when the app answers and the member needs a person. */
    onAnswer?: (node: RunNode, answer: RunAnswer) => void;
    /** Steers the member: given only when the app steers. */
    onSteer?: (node: RunNode, steer: RunSteer) => void;
    /** The answer sent to this gate that still waits on the host, or null. */
    sentAnswer: RunAnswer | null;
    /** A retry sent to this member still waits on the host. */
    retrying: boolean;
    /** How many times the host has said a steer was not taken: a Retry pressed before takes a press again. */
    failures: number;
    /** Where the guards stand: another run's buttons wait again. */
    place: unknown;
    /** The host's message on the last answer, when it was for this member. */
    answerError: string | null;
    /** The host's message on the last steer, when it was for this member, and what that steer was. */
    steerError: { text: string; sent: CrewSent } | null;
    /** The text the message field opens with: a message the host did not take. */
    draft: string;
    formatCost: (amount: number) => string;
    timeZone?: string;
};

/**
 * A member's details, in a dialog the crew opens from its card: its status
 * and time, its activity and reason, its context, cost and tokens (and its
 * members' with them), every tool by name, and the last handoff it was
 * given, with when. With `onAnswer`, Approve and Reject for a member that
 * needs a person; with `onSteer`, Stop while it is live, Retry once it has
 * failed or stopped, and Message, which opens a field for a short
 * instruction: Enter or Send sends it, Escape closes the field and then the
 * dialog. The dialog opens with focus on what it says, so a held key does
 * not press a button before it is read, and in a shadow root it opens
 * inside that root. Its buttons take a pointer's click only once they have
 * stood half a second where they are (see `useSettledClick`), measured
 * again as the dialog's open animation ends; when it closes, every guard in
 * the crew waits again, as a click aimed at the dialog lands on what stood
 * under it.
 */
export function CrewDetails({
    entry,
    giverName,
    container,
    onClose,
    handBack,
    onAnswer,
    onSteer,
    sentAnswer,
    retrying,
    failures,
    place,
    answerError,
    steerError,
    draft,
    formatCost,
    timeZone,
}: CrewDetailsProps) {
    const { node, totals } = entry;
    const content = useRef<HTMLDivElement>(null);
    /* Modal in a shadow root too: Tab stays in the details, and the crew behind them is hidden. */
    const modal = useShadowModal(container, content);
    const description = useRef<HTMLParagraphElement>(null);
    const footer = useRef<HTMLDivElement>(null);
    const field = useRef<HTMLInputElement>(null);
    const fieldId = useId();
    /* The card that opened the details, to give focus back to as they close: Radix's own, unless it has gone. */
    const opener = useRef<Element | null>(null);
    const [messaging, setMessaging] = useState(draft !== '');
    const [text, setText] = useState(draft);
    const messageButton = useRef<HTMLButtonElement>(null);
    /* Set as the field closes: Message takes focus back, as the field's own buttons have gone. */
    const refocus = useRef(false);
    const layout = useContext(SettleLayoutContext);
    /*
     | The crew's checks, and one more as the dialog's open animation ends:
     | its zoom moves the buttons once they have mounted.
     */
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

    /* Closed, or gone while open: what stood under the dialog waits again. */
    useLayoutEffect(() => {
        if (layout === null) {
            return;
        }

        return () => layout.restart();
    }, [layout]);

    const name = nodeName(node);
    const label = statusLabel(node.status);
    const caption = dataText(node.caption);
    const activity = dataText(node.activity);
    const reason = dataText(node.reason);
    const visit = visitText(node);
    const context = crewContext(node.context);
    const tools = crewTools(node.tools);
    const handoff = typeof node.handoff === 'object' && node.handoff !== null ? node.handoff : null;
    const handoffText = handoff === null ? '' : dataText(handoff.text);
    const handoffAt = handoff === null ? null : toMs(handoff.at);
    const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
    const own = [finite(node.cost) ? formatCost(node.cost) : null, finite(node.tokens) ? `${formatTokens(node.tokens)} tokens` : null].filter(
        (part): part is string => part !== null,
    );
    const whole =
        entry.children.length > 0
            ? [totals.cost !== null ? formatCost(totals.cost) : null, totals.tokens !== null ? `${formatTokens(totals.tokens)} tokens` : null].filter(
                  (part): part is string => part !== null,
              )
            : [];
    const answers = node.status === 'needs-person' && onAnswer ? onAnswer : undefined;
    const message = text.trim();

    const closeMessage = () => {
        refocus.current = true;
        setMessaging(false);
        setText('');
    };

    useLayoutEffect(() => {
        if (!messaging && refocus.current) {
            refocus.current = false;
            messageButton.current?.focus();
        }
    }, [messaging]);
    const send = () => {
        if (onSteer && message !== '') {
            onSteer(node, { type: 'message', text: message });
        }
    };

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open) {
                    onClose();
                }
            }}
        >
            <DialogContent
                ref={modal.ref}
                container={container}
                onKeyDown={modal.onKeyDown}
                data-part="crew-details"
                className="border-solid sm:max-w-md"
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    opener.current = (container ?? document).activeElement;
                    description.current?.focus();
                }}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();

                    if (opener.current instanceof HTMLElement && opener.current.isConnected) {
                        opener.current.focus();
                    } else {
                        handBack();
                    }
                }}
                onEscapeKeyDown={(event) => {
                    if (messaging) {
                        event.preventDefault();
                        closeMessage();
                    }
                }}
            >
                <DialogHeader>
                    <DialogTitle aria-label={`${plainText(name)}: ${label}`} className="pr-6 [overflow-wrap:anywhere]">
                        <Isolated>{name}</Isolated>: {label}
                    </DialogTitle>
                    {caption ? (
                        <p data-part="caption" className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                            <Isolated>{caption}</Isolated>
                        </p>
                    ) : null}
                    <DialogDescription
                        ref={description}
                        tabIndex={-1}
                        className={cn('rounded-sm whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]', BUTTON_FOCUS)}
                    >
                        {reason ? (
                            <>
                                {reasonLead(node)}: <Isolated>{reason}</Isolated>
                            </>
                        ) : activity ? (
                            <Isolated>{activity}</Isolated>
                        ) : (
                            'Nothing to tell yet.'
                        )}
                    </DialogDescription>
                </DialogHeader>

                <dl data-part="facts" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                    {visit !== null ? <Row term="Visit">{visit}</Row> : null}
                    <TimeRow node={node} timeZone={timeZone} />
                    {reason && activity ? (
                        <Row term="Activity">
                            <Isolated>{activity}</Isolated>
                        </Row>
                    ) : null}
                    {context !== null ? (
                        <Row term="Context">
                            {contextWords(context).long} ({Math.round((Math.min(context.used, context.limit) / context.limit) * 100)}%)
                        </Row>
                    ) : null}
                    {own.length > 0 ? <Row term="Usage">{own.join(' · ')}</Row> : null}
                    {whole.length > 0 ? <Row term="With its members">{whole.join(' · ')}</Row> : null}
                    {tools.length > 0 ? (
                        <Row term="Tools">
                            <ul aria-label="Tools" className="flex flex-wrap gap-1">
                                {tools.slice(0, TOOLS_LISTED).map((tool, index) => (
                                    <li
                                        // By place: two tools may share a name, and a key is never built from the host's text.
                                        key={index}
                                        className="max-w-full rounded-sm border border-solid border-border bg-muted px-1.5 text-xs leading-5 text-foreground [overflow-wrap:anywhere]"
                                    >
                                        <Isolated>{tool}</Isolated>
                                    </li>
                                ))}
                                {tools.length > TOOLS_LISTED ? <li className="text-xs leading-5">and {(tools.length - TOOLS_LISTED).toLocaleString('en-US')} more</li> : null}
                            </ul>
                        </Row>
                    ) : null}
                    {handoff !== null && (handoffText !== '' || giverName !== null) ? (
                        <Row term="Last handoff">
                            {giverName !== null ? (
                                <>
                                    From <Isolated>{giverName}</Isolated>
                                </>
                            ) : null}
                            {handoffAt !== null ? `${giverName !== null ? ', at' : 'At'} ${formatClockTime(handoffAt, timeZone)}` : null}
                            {(giverName !== null || handoffAt !== null) && handoffText ? ': ' : null}
                            {handoffText ? <Isolated>{handoffText}</Isolated> : null}
                        </Row>
                    ) : null}
                </dl>

                {answerError !== null ? <NotTaken title="The answer was not taken" text={answerError} /> : null}
                {steerError !== null ? (
                    <NotTaken title={steerNotTaken(steerError.sent)} text={steerError.text} />
                ) : null}

                {answers || onSteer ? (
                    <SettleLayoutContext.Provider value={dialogLayout}>
                        <DetailsActions
                            node={node}
                            footer={footer}
                            place={place}
                            onAnswer={answers}
                            sentAnswer={sentAnswer}
                            onSteer={onSteer}
                            retrying={retrying}
                            failures={failures}
                            handBack={handBack}
                            messaging={messaging}
                            openMessage={() => setMessaging(true)}
                            messageButton={messageButton}
                        />
                        {onSteer && messaging ? (
                            <MessageField
                                id={fieldId}
                                field={field}
                                name={name}
                                text={text}
                                setText={setText}
                                send={send}
                                close={closeMessage}
                                place={place}
                            />
                        ) : null}
                    </SettleLayoutContext.Provider>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}

/** The details' buttons: Approve and Reject, Stop or Retry, and Message, each only when the app can act on it. */
function DetailsActions({
    node,
    footer,
    place,
    onAnswer,
    sentAnswer,
    onSteer,
    retrying,
    failures,
    handBack,
    messaging,
    openMessage,
    messageButton,
}: {
    node: RunNode;
    footer: RefObject<HTMLDivElement | null>;
    messageButton: RefObject<HTMLButtonElement | null>;
    place: unknown;
    onAnswer?: (node: RunNode, answer: RunAnswer) => void;
    sentAnswer: RunAnswer | null;
    onSteer?: (node: RunNode, steer: RunSteer) => void;
    retrying: boolean;
    failures: number;
    handBack: () => void;
    messaging: boolean;
    openMessage: () => void;
}) {
    const settled = useSettledClick(place, footer);

    return (
        <div ref={footer} data-part="actions" className="flex flex-wrap items-center gap-2 [&>[data-part=steer]]:mt-0">
            {onAnswer ? <AnswerButtons sending={sentAnswer} settled={settled} onAnswer={(given) => onAnswer(node, given)} /> : null}
            {onSteer ? (
                <>
                    <SteerButtons node={node} onSteer={onSteer} handBackFocus={handBack} place={place} failures={failures} retrying={retrying} />
                    {messaging ? null : (
                        <Button
                            ref={messageButton}
                            type="button"
                            size="sm"
                            variant="outline"
                            data-part="message-open"
                            className={cn('h-7 gap-1 border-solid px-2 text-xs', BUTTON_FOCUS)}
                            onClick={openMessage}
                        >
                            <MessageSquareIcon aria-hidden="true" className="size-3" />
                            Message
                        </Button>
                    )}
                </>
            ) : null}
        </div>
    );
}

/**
 * The field for a message to a member: a short instruction, sent on Enter or
 * Send, trimmed, and never empty. Send takes a pointer's click only once it
 * has stood half a second where it is; Enter sends at once, but not a held
 * Enter, which repeats.
 */
function MessageField({
    id,
    field,
    name,
    text,
    setText,
    send,
    close,
    place,
}: {
    id: string;
    field: RefObject<HTMLInputElement | null>;
    name: string;
    text: string;
    setText: (text: string) => void;
    send: () => void;
    close: () => void;
    place: unknown;
}) {
    const box = useRef<HTMLDivElement>(null);
    const settled = useSettledClick(place, box);
    const empty = text.trim() === '';

    useLayoutEffect(() => {
        field.current?.focus();
    }, [field]);

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();

            if (!event.repeat) {
                send();
            }
        }
    };

    return (
        <div ref={box} data-part="message" className="flex flex-col gap-2">
            <label htmlFor={id} className="text-sm font-medium">
                Message to <Isolated>{name}</Isolated>
            </label>
            <input
                ref={field}
                id={id}
                type="text"
                autoComplete="off"
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={onKeyDown}
                className="h-9 w-full min-w-0 rounded-md border border-solid border-muted-foreground bg-transparent px-3 text-sm text-foreground outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground"
            />
            <div className="flex gap-2">
                <Button
                    type="button"
                    size="sm"
                    data-part="message-send"
                    aria-disabled={empty || undefined}
                    className={cn('h-7 gap-1 px-2 text-xs aria-disabled:opacity-60', BUTTON_FOCUS)}
                    onPointerDown={settled.onPointerDown}
                    onClick={(event) => {
                        if (event.detail <= 1 && !empty && settled.counts(event)) {
                            send();
                        }
                    }}
                >
                    <SendIcon aria-hidden="true" className="size-3" />
                    Send
                </Button>
                <Button type="button" size="sm" variant="outline" className={cn('h-7 border-solid px-2 text-xs', BUTTON_FOCUS)} onClick={close}>
                    Cancel
                </Button>
            </div>
        </div>
    );
}
