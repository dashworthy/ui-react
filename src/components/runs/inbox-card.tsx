import { ArrowUpRightIcon, ChevronDownIcon, ChevronRightIcon, CircleDotIcon } from 'lucide-react';
import { createContext, memo, useCallback, useContext, useId, useRef } from 'react';
import { formatClockRange, formatClockTime, formatDuration } from '../../lib/runs/format';
import { inboxSteps } from '../../lib/runs/inbox';
import type { InboxColumnId } from '../../lib/runs/inbox';
import { Isolated } from '../../lib/runs/isolated';
import { useSettledClick } from '../../lib/runs/settled-click';
import { RunStatusBadge, statusAccentClass, statusIcon, statusLabel } from '../../lib/runs/status';
import { dataText, nodeName, plainText } from '../../lib/runs/text';
import { spanMs, spanOf, toMs } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import type { RunAnswer, RunNode, RunSteer, RunStep } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Button } from '../button';
import { isMuted } from './run-tree-card';
import { AnswerButtons, BUTTON_FOCUS, NotTaken, SteerButtons, useHandBackFocus } from './run-tree-reason';

/*
 | A host may draw the inbox inside a shadow root, where Tailwind's
 | `@property` rules are not registered: a utility that reads a `--tw-*`
 | variable (a border with no style, `ring-2`, `shadow-xs`, a lone
 | `outline-2`) draws nothing there. Each is written out, as the other run
 | views write theirs (see inbox-css.test.ts).
 */

/** A card's shadow: Tailwind's shadow-xs written out, as the run tree's card has it. */
const CARD_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';

/**
 * A card's outline when focus is given back to it (after an answer or a
 * steer moves it to another column, or "Show more" draws it): the
 * foreground's colour, 3:1 or more against the page in both themes, 2 px
 * and solid, so it draws in a shadow root.
 */
const CARD_FOCUS = 'outline-none focus-visible:outline-solid focus-visible:[outline-width:2px] focus-visible:outline-offset-2 focus-visible:outline-foreground';

/**
 * Now, for a live run's time: null while there is none (see `useNow`).
 * Only a live run's time reads it, so a tick draws nothing else.
 */
export const InboxNowContext = createContext<number | null>(null);

/**
 * How the inbox writes a step's moment: its time of day, and its date too
 * when it is not today in the inbox's zone. It changes once a day, not on
 * each tick.
 */
export const InboxMomentContext = createContext<(ms: number) => string>((ms) => formatClockTime(ms));

/** A time's title: its start and end, dated when they fall on different days in `timeZone`, the end of a live time being now. */
function timeTitle(span: RunSpan, timeZone: string | undefined): string {
    if (span.end === null) {
        return `From ${formatClockTime(span.start, timeZone)}`;
    }

    const [start, end] = formatClockRange(span.start, span.end, timeZone);

    return span.live ? `From ${start}, still going` : `From ${start} to ${end}`;
}

/** A run's time: how long it ran, or has run so far, with its start and end in its title. */
function TimeText({ span, id, timeZone }: { span: RunSpan; id: string; timeZone?: string }) {
    const ms = spanMs(span);

    return ms === null ? null : (
        <span
            id={id}
            data-part="time"
            data-live={span.live || undefined}
            title={timeTitle(span, timeZone)}
            className="text-xs tabular-nums text-muted-foreground"
        >
            {formatDuration(ms)}
        </span>
    );
}

/** A live run's time, drawn again on each tick; nothing while there is no now. */
function LiveTime({ run, id, timeZone }: { run: RunNode; id: string; timeZone?: string }) {
    const now = useContext(InboxNowContext);
    const span = now === null ? null : spanOf(run, now);

    return span === null ? null : <TimeText span={span} id={id} timeZone={timeZone} />;
}

/** One of a run's last steps: what it was, its status when it has one, and when. */
function Step({ step }: { step: RunStep }) {
    const moment = useContext(InboxMomentContext);
    const label = dataText(step.label);
    const status = step.status ?? undefined;
    const Icon = status === undefined ? CircleDotIcon : statusIcon(status);
    const ms = toMs(step.at);

    return (
        <li data-part="step" data-status={status} className="flex min-w-0 items-start gap-2 py-1">
            <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <Isolated>{label}</Isolated>
                {status === undefined ? null : <span className="sr-only">, {statusLabel(status)}</span>}
            </span>
            {ms === null ? null : (
                <time data-part="at" dateTime={new Date(ms).toISOString()} className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {moment(ms)}
                </time>
            )}
        </li>
    );
}

/** The question of a run that waits on a person, and Approve and Reject when the app answers. */
function Question({
    run,
    name,
    id,
    place,
    sentAnswer,
    onAnswer,
}: {
    run: RunNode;
    name: string;
    id: string;
    place: string;
    sentAnswer: RunAnswer | null;
    onAnswer?: (answer: RunAnswer) => void;
}) {
    const box = useRef<HTMLDivElement>(null);
    const settled = useSettledClick(place, box);
    const reason = dataText(run.reason);

    return (
        <div
            ref={box}
            data-part="question"
            className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-solid border-warning-foreground/70 bg-warning/10 px-2 py-1.5 text-xs dark:border-warning"
        >
            <p id={id} className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
                Asks: {plainText(reason) ? <Isolated>{reason}</Isolated> : 'It does not say what it asks.'}
            </p>
            {onAnswer ? (
                <span className="flex gap-1">
                    <AnswerButtons sending={sentAnswer} settled={settled} onAnswer={onAnswer} name={name} size="sm" />
                </span>
            ) : null}
        </div>
    );
}

/** Folds or unfolds a run's last steps, saying how many there are. Gone with its steps, it gives focus back to the card. */
function StepsToggle({
    name,
    count,
    open,
    controls,
    onToggle,
    handBack,
}: {
    name: string;
    count: number;
    open: boolean;
    controls: string;
    onToggle: () => void;
    handBack: () => void;
}) {
    const button = useRef<HTMLButtonElement>(null);
    const Icon = open ? ChevronDownIcon : ChevronRightIcon;
    const shown = count === 1 ? 'Last step' : `Last ${count} steps`;

    useHandBackFocus([button], handBack);

    return (
        <button
            ref={button}
            type="button"
            data-part="steps-toggle"
            aria-expanded={open}
            aria-controls={open ? controls : undefined}
            aria-label={`${shown} of ${plainText(name)}`}
            onClick={onToggle}
            className={cn('inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground', BUTTON_FOCUS)}
        >
            <Icon aria-hidden="true" className="size-3.5" />
            {shown}
        </button>
    );
}

export type InboxCardProps = {
    run: RunNode;
    /** Its id as text: what the inbox knows it by. */
    runKey: string;
    column: InboxColumnId;
    /** Where it stands: its column and its place there. A change makes a pointer's click wait again. */
    place: string;
    /** Its last steps are unfolded. */
    unfolded: boolean;
    /** False while there is no now (see `useNow`), when a live time is not shown. */
    hasNow: boolean;
    /** The zone a time's title is written in; the viewer's own when undefined. */
    timeZone?: string;
    /** The answer sent to this run that still waits on the host, if any. */
    sentAnswer: RunAnswer | null;
    /** A Retry sent to this run still waits on the host. */
    retrying: boolean;
    /** How often the host has said a steer was not taken. */
    failures: number;
    /** Why the host did not take the answer, or the steer, sent to this run; null for none. */
    answerNotTaken: string | null;
    steerNotTaken: string | null;
    onAnswer?: (run: RunNode, key: string, answer: RunAnswer) => void;
    onSteer?: (run: RunNode, key: string, steer: RunSteer) => void;
    onOpen?: (run: RunNode) => void;
    onToggleSteps: (key: string) => void;
    /** Gives focus back to the card, wherever it is drawn next, when what had focus in it goes. */
    handBack: (key: string) => void;
    register: (key: string, element: HTMLElement | null) => (() => void) | undefined;
};

/**
 * One run of the inbox: its name and caption, its status and time (ticking
 * while live, and not shown while there is no now), its activity, what it
 * asks a person or why it ended, and its buttons: Approve and Reject while
 * it waits on a person, when the app answers; Stop or Retry, when the app
 * steers; its last steps, folded; and Open, when the app opens runs. Its
 * name (its id without one), caption, activity, reason and steps are the
 * host's text, read through the run views' guard (`dataText`, `nodeName`),
 * each isolated where it is shown and left out of labels without
 * bidirectional controls. Memoised: a tick draws only a live run's time.
 */
export const InboxCard = memo(function InboxCard({
    run,
    runKey,
    column,
    place,
    unfolded,
    hasNow,
    timeZone,
    sentAnswer,
    retrying,
    failures,
    answerNotTaken,
    steerNotTaken,
    onAnswer,
    onSteer,
    onOpen,
    onToggleSteps,
    handBack,
    register,
}: InboxCardProps) {
    const idBase = useId();
    const card = useRef<HTMLLIElement | null>(null);
    const ref = useCallback(
        (element: HTMLLIElement | null) => {
            card.current = element;

            return register(runKey, element);
        },
        [register, runKey],
    );
    const giveBack = useCallback(() => handBack(runKey), [handBack, runKey]);
    const name = nodeName(run);
    const caption = dataText(run.caption);
    const activity = dataText(run.activity);
    const reason = dataText(run.reason);
    const asks = run.status === 'needs-person';
    const { steps, earlier } = inboxSteps(run);
    const span = spanOf(run, Number.NEGATIVE_INFINITY);
    const live = span?.live === true;
    const showsTime = span !== null && (live ? hasNow : span.end !== null);
    const id = (part: string) => `${idBase}-${part}`;
    const describedBy = [
        'status',
        showsTime ? 'time' : null,
        caption ? 'caption' : null,
        activity ? 'activity' : null,
        asks || reason ? 'reason' : null,
    ]
        .filter((part): part is string => part !== null)
        .map(id)
        .join(' ');

    /* Moved to another column, the card is drawn anew there: focus in it follows. */
    useHandBackFocus([card], giveBack);

    return (
        <li
            ref={ref}
            tabIndex={-1}
            data-slot="run-inbox-card"
            data-run-key={runKey}
            data-status={run.status}
            data-column={column}
            aria-labelledby={id('name')}
            aria-describedby={describedBy}
            className={cn(
                'min-w-0 rounded-lg border border-l-4 border-solid bg-card p-3 text-sm text-card-foreground',
                statusAccentClass(run.status),
                isMuted(run) ? 'border-dashed bg-muted/40' : CARD_SHADOW,
                CARD_FOCUS,
            )}
        >
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1 basis-40">
                    <p id={id('name')} data-part="name" className="truncate font-medium" title={plainText(name)}>
                        <Isolated>{name}</Isolated>
                    </p>
                    {caption ? (
                        <p id={id('caption')} data-part="caption" className="truncate text-xs text-muted-foreground" title={plainText(caption)}>
                            <Isolated>{caption}</Isolated>
                        </p>
                    ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <span id={id('status')}>
                        <RunStatusBadge status={run.status} />
                    </span>
                    {live ? (
                        <LiveTime run={run} id={id('time')} timeZone={timeZone} />
                    ) : span !== null ? (
                        <TimeText span={span} id={id('time')} timeZone={timeZone} />
                    ) : null}
                </div>
            </div>

            {activity ? (
                <p id={id('activity')} data-part="activity" className="mt-2 truncate text-xs text-muted-foreground" title={plainText(activity)}>
                    <Isolated>{activity}</Isolated>
                </p>
            ) : null}

            {asks ? (
                <Question
                    run={run}
                    name={name}
                    id={id('reason')}
                    place={place}
                    sentAnswer={sentAnswer}
                    onAnswer={onAnswer ? (answer) => onAnswer(run, runKey, answer) : undefined}
                />
            ) : reason ? (
                <p id={id('reason')} data-part="reason" className="mt-2 text-xs [overflow-wrap:anywhere]">
                    <Isolated>{reason}</Isolated>
                </p>
            ) : null}

            <SteerButtons
                node={run}
                onSteer={onSteer ? (node, steer) => onSteer(node, runKey, steer) : undefined}
                handBackFocus={giveBack}
                place={place}
                failures={failures}
                retrying={retrying}
            />

            {steps.length > 0 || onOpen ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    {steps.length > 0 ? (
                        <StepsToggle
                            name={name}
                            count={steps.length}
                            open={unfolded}
                            controls={id('steps')}
                            onToggle={() => onToggleSteps(runKey)}
                            handBack={giveBack}
                        />
                    ) : null}
                    {onOpen ? (
                        <Button
                            size="sm"
                            variant="ghost"
                            data-part="open"
                            aria-label={`Open ${plainText(name)}`}
                            onClick={() => onOpen(run)}
                            className={cn('ml-auto h-7 gap-1 px-2 text-xs', BUTTON_FOCUS)}
                        >
                            Open
                            <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
                        </Button>
                    ) : null}
                </div>
            ) : null}

            {unfolded && steps.length > 0 ? (
                <div id={id('steps')} data-part="steps" className="mt-1 border-t border-solid border-border pt-1">
                    {earlier > 0 ? (
                        <p className="py-1 text-xs text-muted-foreground">
                            {earlier.toLocaleString('en-US')} earlier {earlier === 1 ? 'step' : 'steps'} not shown.
                        </p>
                    ) : null}
                    <ol aria-label={`Last steps of ${plainText(name)}`} className="text-xs">
                        {steps.map((step, index) => (
                            <Step key={index} step={step} />
                        ))}
                    </ol>
                </div>
            ) : null}

            {answerNotTaken !== null ? <NotTaken title="The answer was not taken" text={answerNotTaken} /> : null}
            {steerNotTaken !== null ? <NotTaken title="The run was not steered" text={steerNotTaken} /> : null}
        </li>
    );
});
