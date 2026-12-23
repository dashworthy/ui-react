import {
    BotIcon,
    ChevronRightIcon,
    ChevronsDownIcon,
    CircleCheckIcon,
    CircleXIcon,
    CornerDownRightIcon,
    HandIcon,
    MessageSquareIcon,
    TerminalIcon,
    UserIcon,
    WorkflowIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
    Children,
    createContext,
    isValidElement,
    memo,
    useCallback,
    useContext,
    useId,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react';
import type { ComponentProps, MouseEvent } from 'react';
import { formatAgo, formatClockTime, formatDuration, formatMoment } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { attemptNumber, attemptText, listKey, passedSteps, STEP_BUDGET } from '../../lib/runs/run-timeline';
import type { ShownGate, StepTexts, TimelineEntry } from '../../lib/runs/run-timeline';
import { useSettledClick } from '../../lib/runs/settled-click';
import { statusIcon, statusLabel } from '../../lib/runs/status';
import { isolate, plainText } from '../../lib/runs/text';
import { isMomentMs, spanMs } from '../../lib/runs/time';
import { FOLD_DEPTH, spanAt } from '../../lib/runs/tree';
import type { RunAnswer, RunStatus, RunSteer, RunTimelineStep, SequenceParticipantKind } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { NotTaken, SteerButtons, useHandBackFocus } from './run-tree-reason';

/**
 * The moment the timeline's times are written as of. Each time reads it
 * alone, so a tick draws again only the times whose text changes, not the
 * steps they are in. Null on a server, and while a page drawn there
 * hydrates, unless the app passes its clock (see `useNow`).
 */
export type TimelineClock = {
    get: () => number | null;
    subscribe: (listener: () => void) => () => void;
};

/** Which of a step's lists a key opens: its sub-steps, or its earlier attempts. Each has its own set of keys. */
export type OpenKind = 'steps' | 'attempts';

/**
 * The keys of the steps whose sub-steps, and whose earlier attempts, show,
 * and how many of each open list are drawn, by `listKey` (see `drawnCounts`).
 */
export type OpenSets = {
    readonly steps: ReadonlySet<string>;
    readonly attempts: ReadonlySet<string>;
    readonly drawn: ReadonlyMap<string, number>;
};

export const NOTHING_OPEN: OpenSets = { steps: new Set(), attempts: new Set(), drawn: new Map() };

export type TimelineContextValue = {
    clock: TimelineClock;
    timeZone?: string;
    /**
     * False on a server and while a page drawn there hydrates: times of day
     * are written in `timeZone`, or UTC without one, as the server's zone
     * is not the viewer's. Once hydrated, the viewer's zone without one.
     */
    hydrated: boolean;
    /** The id of the run drawn: a gate's and a guard's identity hold it, so another run's buttons are their own. */
    runId: string;
    /** Selects a step, by its entry's key; undefined when the app passes no onSelect. */
    select?: (step: RunTimelineStep, key: string) => void;
    /** Opens or closes a step's sub-steps or its earlier attempts, by its entry's key. */
    toggle: (kind: OpenKind, key: string) => void;
    /** Draws the timeline from a step, by its entry's key, with its lists open: for one too deep to open in place. */
    openFrom: (key: string) => void;
    /** Draws up to `STEP_BUDGET` more of a list, by its `listKey`. */
    more: (list: string) => void;
    /** The depth over the drawing's first level: 0 for the run, else one less than the step it is drawn from. */
    base: number;
    /** Sends a gate's answer, unless one sent to it waits still: `gate` is its identity (see `Gate`), `key` its step's entry's. */
    answer?: (gate: string, key: string, step: RunTimelineStep, answer: RunAnswer) => void;
    /** How many times a step answered has moved on since, by its entry's key, for its gate's identity (see `TimelineView.turns`). */
    turnOf: (key: string) => number;
    /** The answer sent to a gate that still waits on the host, or null (see `useActionLatch`). */
    sentAnswer: (gate: string) => RunAnswer | null;
    /** The host's message on the last answer sent, and the key of the step it was for; null for none. */
    answerError: { key: string; text: string } | null;
    /** Steers a step, by its entry's key. */
    steer?: (key: string, step: RunTimelineStep, steer: RunSteer) => void;
    /** How many `steerError`s have come: one set, or changed, after a press on Retry lets it take one again. */
    steerCount: number;
    /** The host's message on the last steer, and the key of the step it was for; null for none. */
    steerError: { key: string; text: string } | null;
    /** The name of a step anywhere in the run, by id, for the step that gave a handoff. */
    nameOf: (id: string) => string | null;
    /** True once the timeline has first drawn: a step drawn after that fades in, where motion is welcome. */
    settled: boolean;
};

export const TimelineContext = createContext<TimelineContextValue | null>(null);

/**
 * True under an earlier attempt, at any depth: what is drawn there is
 * history, so it offers no answer and no steering.
 */
export const HistoryContext = createContext(false);

function useTimeline(): TimelineContextValue {
    return useContext(TimelineContext)!;
}

const STILL = () => () => {};

/** A text written from the clock (null for no now yet), drawn again only when it changes, and only while `ticking`. */
function useClockText(write: (now: number | null) => string, ticking: boolean): string {
    const { clock } = useTimeline();
    const read = () => write(clock.get());

    return useSyncExternalStore(ticking ? clock.subscribe : STILL, read, read);
}

/*
 | A marker is filled in its status's colour, with its icon in the colour
 | drawn on it, at least 4.7:1 in light and dark. Where a fill is near the
 | page's own colour (amber on white, the dark fills on a dark page), a ring
 | in the icon's colour gives the marker an edge of at least 3:1. Not
 | started, waiting and stopped are outlined, dashed for the two the run
 | tree draws muted. Whole class names, so Tailwind finds them here. A
 | table with no prototype, read with Object.hasOwn: a status comes from a
 | host's data, and one the library does not know (`paused`, `__proto__`)
 | takes the neutral marker.
 */
const MARKERS: Readonly<Record<string, string>> = Object.freeze(
    Object.assign(Object.create(null) as Record<string, string>, {
        'not-started': 'border-[1.5px] border-dashed border-muted-foreground bg-background text-muted-foreground',
        running: 'bg-info text-info-foreground ring-1 ring-current',
        'needs-person': 'bg-warning text-warning-foreground ring-1 ring-current',
        waiting: 'border-[1.5px] border-muted-foreground bg-secondary text-secondary-foreground',
        done: 'bg-success text-success-foreground ring-1 ring-current',
        failed: 'bg-destructive text-white ring-1 ring-current',
        stopped: 'border-[1.5px] border-dashed border-muted-foreground bg-secondary text-secondary-foreground',
    }),
);

/** The marker of a status the library does not know: outlined in the muted colour, with the neutral icon. */
const NEUTRAL_MARKER = 'border-[1.5px] border-muted-foreground bg-background text-muted-foreground';

/** A step's status on the rail: its icon in a circle of its colour. Its name is in words beside it. */
export function Marker({ status, small = false }: { status: RunStatus; small?: boolean }) {
    const Icon = statusIcon(status);

    return (
        <span
            aria-hidden="true"
            data-part="marker"
            data-status={status}
            className={cn(
                'relative z-10 flex shrink-0 items-center justify-center rounded-full',
                small ? 'size-5 [&>svg]:size-3' : 'size-6 [&>svg]:size-3.5',
                Object.hasOwn(MARKERS, status) ? MARKERS[status] : NEUTRAL_MARKER,
            )}
        >
            <Icon className={cn(status === 'running' && 'motion-safe:animate-spin')} />
        </span>
    );
}

/** The rail from a step's marker down to the next: solid once the run has gone on from it, dashed until then. */
function Connector({ passed, small }: { passed: boolean; small: boolean }) {
    return (
        <span
            aria-hidden="true"
            data-part="connector"
            data-passed={passed ? 'true' : 'false'}
            className={cn(
                'absolute bottom-0.5 w-0 border-l-2 border-muted-foreground',
                passed ? 'border-solid' : 'border-dashed',
                small ? 'top-[1.375rem] left-[9px]' : 'top-[1.625rem] left-[11px]',
            )}
        />
    );
}

/** A dot between two parts of a line, for the eye only. */
function Dot() {
    return <span aria-hidden="true"> · </span>;
}

/**
 * A line of facts with a dot between each, that wraps between facts. Each
 * fact carries its dot in front of it, in a margin the line's box clips, so
 * a line never ends with a dot and a wrapped line never starts with one.
 */
export function Facts({ children, className, ...props }: ComponentProps<'div'>) {
    return (
        <div className={cn('min-w-0 overflow-hidden text-xs text-muted-foreground', className)} {...props}>
            <p className="-ml-4 flex flex-wrap items-center gap-y-0.5">
                {Children.toArray(children).map((fact, index) => (
                    <span key={isValidElement(fact) && fact.key !== null ? fact.key : index} className="inline-flex max-w-full min-w-0 items-center">
                        <span aria-hidden="true" className="w-4 shrink-0 text-center">
                            {' · '}
                        </span>
                        {fact}
                    </span>
                ))}
            </p>
        </div>
    );
}

/**
 * A moment as the timeline writes it: how long ago, then when, in the
 * zone (`12m ago · 1:47:07 PM`), moving on with the clock. With no now yet
 * (a page drawn on a server, until it hydrates), only its time of day, in
 * the zone given or UTC, so the server and the browser write the same. A
 * moment past what a Date holds never reaches here (every moment is read
 * by `toMs`); if one did, it would write nothing rather than throw.
 */
export function Moment({ at }: { at: number }) {
    const { timeZone, hydrated } = useTimeline();
    const zone = hydrated ? timeZone : (timeZone ?? 'UTC');
    const [ago, when] = useClockText(
        (now) => (now === null ? `\n${formatClockTime(at, zone)}` : `${formatAgo(now - at)}\n${formatMoment(at, now, zone)}`),
        true,
    ).split('\n');

    return (
        <span className="tabular-nums">
            {ago ? (
                <>
                    {ago}
                    <Dot />
                </>
            ) : null}
            <time dateTime={isMomentMs(at) ? new Date(at).toISOString() : undefined}>{when}</time>
        </span>
    );
}

/** When a step started; `visible` writes `started` for the eye as well as for a screen reader. */
export function Started({ at, visible = false }: { at: number; visible?: boolean }) {
    return (
        <span data-part="started">
            <span className={cn(!visible && 'sr-only')}>started </span>
            <Moment at={at} />
        </span>
    );
}

/**
 * How long a step took, or has taken so far, ticking while it is live: its
 * whole branch's time, read from the index in one step, never by a walk.
 * With no now yet, a live step's time is not written.
 */
export function Duration({ entry }: { entry: TimelineEntry }) {
    const parts = entry.span;
    const live = parts.live && parts.start !== null;
    const text = useClockText((now) => {
        if (live && now === null) {
            return '';
        }

        const ms = spanMs(spanAt(parts, now ?? 0));

        return ms === null ? '' : formatDuration(ms);
    }, live);

    if (text === '') {
        return null;
    }

    return (
        <span data-part="duration" data-live={live || undefined} className="shrink-0 text-xs tabular-nums text-muted-foreground">
            <span className="sr-only">{live ? ', for ' : ', took '}</span>
            {text}
        </span>
    );
}

/*
 | Who ran a step, by kind. A table with no prototype, read with
 | Object.hasOwn: a kind the library does not know draws no icon.
 */
const KINDS: Readonly<Record<string, { icon: LucideIcon; text: string }>> = Object.freeze(
    Object.assign(Object.create(null) as Record<SequenceParticipantKind, { icon: LucideIcon; text: string }>, {
        person: { icon: UserIcon, text: 'a person' },
        worker: { icon: BotIcon, text: 'a worker' },
        tool: { icon: TerminalIcon, text: 'a tool' },
        external: { icon: WorkflowIcon, text: 'another run' },
    }),
);

/** Who or what ran a step: its kind's icon, its name, and what it ran on. */
function By({ actor }: { actor: NonNullable<StepTexts['by']> }) {
    const kind = actor.kind && Object.hasOwn(KINDS, actor.kind) ? KINDS[actor.kind] : null;
    const Icon = kind?.icon;

    return (
        <span data-part="by" data-kind={actor.kind || undefined} className="inline-flex min-w-0 items-center gap-1">
            <span>by </span>
            {Icon ? <Icon aria-hidden="true" className="size-3 shrink-0" /> : null}
            <span className="truncate font-medium text-foreground">
                <Isolated>{actor.name}</Isolated>
            </span>
            {kind ? <span className="sr-only">, {kind.text}</span> : null}
            {actor.caption ? (
                <span className="truncate">
                    <span className="sr-only">, </span>
                    <Isolated>{actor.caption}</Isolated>
                </span>
            ) : null}
        </span>
    );
}

/**
 * Why a step failed, in full up to three lines. When it runs longer, a Show
 * all button opens the rest and closes it again; it shows only while the
 * text is clamped, or opened.
 */
function Failure({ text }: { text: string }) {
    const id = useId();
    const paragraph = useRef<HTMLParagraphElement>(null);
    const [open, setOpen] = useState(false);
    const [clamped, setClamped] = useState(false);

    useLayoutEffect(() => {
        const element = paragraph.current;

        if (element === null || open) {
            return;
        }

        const measure = () => setClamped(element.scrollHeight > element.clientHeight + 1);

        measure();

        if (typeof ResizeObserver === 'undefined') {
            return;
        }

        const observer = new ResizeObserver(measure);

        observer.observe(element);

        return () => observer.disconnect();
    }, [text, open]);

    return (
        <>
            <p
                id={id}
                ref={paragraph}
                data-part="failure"
                className={cn(
                    'mt-1 text-sm whitespace-pre-wrap text-destructive-foreground [overflow-wrap:anywhere]',
                    !open && 'line-clamp-3',
                )}
            >
                <Isolated>{text}</Isolated>
            </p>
            {clamped || open ? (
                <button
                    type="button"
                    data-part="show-all"
                    aria-expanded={open}
                    aria-controls={id}
                    onClick={() => setOpen((current) => !current)}
                    className="mt-0.5 cursor-pointer rounded-sm text-xs text-muted-foreground underline underline-offset-2 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                    Show all
                </button>
            ) : null}
        </>
    );
}

/**
 * What a step came to, on a line: why it failed, in full up to three lines,
 * for a failed step; for the rest the last thing it did, or why it was
 * stopped. A gate still waiting says it in its own box.
 */
function Outcome({ step, texts, gate }: { step: RunTimelineStep; texts: StepTexts; gate: ShownGate | null }) {
    if (step.status === 'failed') {
        const message = texts.reason || texts.activity;

        return message ? <Failure text={message} /> : null;
    }

    if (gate?.waiting) {
        return null;
    }

    const text = (step.status === 'stopped' && texts.reason) || texts.activity;

    return text ? (
        <p data-part="outcome" title={plainText(text)} className="mt-1 truncate text-sm">
            <Isolated>{text}</Isolated>
        </p>
    ) : null;
}

/**
 * The handoff a step was given, and the step that gave it when it is in the
 * run, each set apart: isolated where they show, and in the title, which
 * joins them with the view's own words (see `isolate`).
 */
function Handoff({ handoff }: { handoff: StepTexts['handoff'] }) {
    const { nameOf } = useTimeline();
    const giver = handoff?.from != null ? nameOf(handoff.from) : null;
    const text = handoff?.text ?? '';

    if (handoff === null || (!giver && !text)) {
        return null;
    }

    const title = `${giver ? `From ${isolate(plainText(giver))}` : 'Handed on'}${text ? `: ${isolate(plainText(text))}` : ''}`;

    return (
        <p data-part="handoff" title={title} className="mt-1 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <CornerDownRightIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">
                {giver ? (
                    <>
                        From <Isolated>{giver}</Isolated>
                    </>
                ) : (
                    'Handed on'
                )}
                {text ? (
                    <>
                        : <Isolated>{text}</Isolated>
                    </>
                ) : null}
            </span>
        </p>
    );
}

/**
 * A latch's target for what is sent to a step: the run, the step's key, what
 * was sent (`answer`, `stop` or `retry`), its attempt and visit, and its
 * turn (how many times it has moved on since it was first sent to), so the
 * same gate or step takes one, and one that moves on is another. It is JSON
 * of text and numbers only, never of the host's objects.
 */
export function sentTarget(runId: string | null, key: string, sent: string, step: RunTimelineStep, turn: number): string {
    const visit = typeof step.visit === 'number' && Number.isFinite(step.visit) ? step.visit : 1;

    return JSON.stringify([runId, key, sent, attemptNumber(step), visit, turn]);
}

/** The words on an answer's button, as it waits to be pressed and once it is being sent. */
const ANSWER_BUTTONS: Record<RunAnswer, { text: string; sending: string }> = {
    approve: { text: 'Approve', sending: 'Approving…' },
    reject: { text: 'Reject', sending: 'Rejecting…' },
};

/**
 * Approve and Reject on a waiting gate. The first press sends its answer,
 * and both buttons then say what is being sent and take no other, until
 * the app passes a new `answerError` or the gate moves on (another visit,
 * attempt or run, or its step's status changed since the press: `gate`,
 * its identity, changes). The timeline holds what
 * was sent, so these buttons drawn again for the same gate (its question or
 * its step's name changed) still wait. Its step keys it by all of these and
 * the run, so a new gate, another run's, or a renamed step's has buttons of
 * its own, and focus does not stay on them. A pointer's click counts only
 * once the buttons have stood half a second where they are (see
 * `useSettledClick`). Once the gate moves on, focus goes back to its step.
 */
function GateAnswers({
    step,
    stepName,
    entryKey,
    gate,
    place,
    handBack,
}: {
    step: RunTimelineStep;
    stepName: string;
    entryKey: string;
    gate: string;
    place: string;
    handBack: () => void;
}) {
    const { answer, sentAnswer } = useTimeline();
    const buttons = useRef<HTMLDivElement>(null);
    const settled = useSettledClick(place, buttons);
    const sending = sentAnswer(gate);
    const attempt = attemptNumber(step);
    const name = attempt > 1 ? `${stepName}, attempt ${attempt}` : stepName;

    useHandBackFocus([buttons], handBack);

    const press = (given: RunAnswer) => (event: MouseEvent<HTMLButtonElement>) => {
        if (settled.counts(event)) {
            answer?.(gate, entryKey, step, given);
        }
    };

    return (
        <>
            <div ref={buttons} data-part="answers" className="mt-2 flex gap-2">
                {(['approve', 'reject'] as const).map((given) => {
                    const words = ANSWER_BUTTONS[given];
                    const isSending = sending === given;

                    return (
                        <Button
                            key={given}
                            size="sm"
                            variant={given === 'approve' ? 'default' : 'outline'}
                            className="h-7 px-2 text-xs aria-disabled:cursor-progress aria-disabled:opacity-60"
                            aria-label={isSending ? `${words.sending.slice(0, -1)} ${name}…` : `${words.text} ${name}`}
                            aria-disabled={sending !== null || undefined}
                            onPointerDown={settled.onPointerDown}
                            onClick={press(given)}
                        >
                            {isSending ? words.sending : words.text}
                        </Button>
                    );
                })}
            </div>
        </>
    );
}

/** An answered gate's answer: Approved or Rejected in their colours, or a neutral Answered with the words given. */
function AnswerBadge({ gate }: { gate: ShownGate }) {
    if (gate.answer !== null) {
        const approved = gate.answer === 'approve';
        const AnswerIcon = approved ? CircleCheckIcon : CircleXIcon;

        return (
            <Badge variant={approved ? 'success' : 'destructive'}>
                <AnswerIcon aria-hidden="true" />
                {approved ? 'Approved' : 'Rejected'}
            </Badge>
        );
    }

    if (gate.otherAnswer !== null) {
        return (
            <span className="inline-flex flex-wrap items-center gap-x-1.5">
                <Badge variant="outline">
                    <MessageSquareIcon aria-hidden="true" />
                    Answered
                </Badge>
                <span className="text-foreground">
                    <Isolated>{gate.otherAnswer}</Isolated>
                </span>
            </span>
        );
    }

    return <span className="font-medium text-foreground">Not answered</span>;
}

/**
 * A step's gate. Waiting, it is marked in amber with a hand, says so in
 * words, asks its question, and offers Approve and Reject when the app
 * answers. Answered, it gives the answer, who gave it and when, the
 * question, and why. Not reached yet, it says what it will ask. Under an
 * earlier attempt it is history: its question and answer, as text.
 */
function Gate({
    step,
    stepName,
    entryKey,
    gate,
    place,
    handBack,
}: {
    step: RunTimelineStep;
    /** Its step's name, for a label (see `plainText`). */
    stepName: string;
    entryKey: string;
    gate: ShownGate;
    place: string;
    handBack: () => void;
}) {
    const { answer, runId, turnOf } = useTimeline();
    const history = useContext(HistoryContext);
    const question = gate.question ? (
        <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
            <span className="sr-only">It asks: </span>
            <Isolated>{gate.question}</Isolated>
        </p>
    ) : null;

    if (step.status === 'not-started' && gate.answer === null && gate.otherAnswer === null) {
        return gate.question ? (
            <p data-part="gate" className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                Will ask: <Isolated>{gate.question}</Isolated>
            </p>
        ) : null;
    }

    if (gate.waiting && !history) {
        return (
            <div data-part="gate" data-waiting="true" className="mt-2 rounded-md border border-l-4 border-l-warning bg-warning/10 p-3 text-sm">
                <p className="flex items-center gap-1.5 font-medium">
                    <HandIcon aria-hidden="true" className="size-4 shrink-0" />
                    Waiting for an answer
                </p>
                {question}
                {answer ? (
                    <GateAnswers
                        key={JSON.stringify([runId, entryKey, attemptNumber(step), step.visit ?? 1, gate.question, stepName])}
                        step={step}
                        stepName={stepName}
                        entryKey={entryKey}
                        gate={sentTarget(runId, entryKey, 'answer', step, turnOf(entryKey))}
                        place={place}
                        handBack={handBack}
                    />
                ) : null}
            </div>
        );
    }

    return (
        <div data-part="gate" className="mt-2 rounded-md border p-3 text-sm">
            <Facts className="[&>p]:gap-y-1">
                <span className="inline-flex flex-wrap items-center gap-x-1.5">
                    <AnswerBadge gate={gate} />
                    {gate.by ? (
                        <span>
                            by{' '}
                            <span className="font-medium text-foreground">
                                <Isolated>{gate.by}</Isolated>
                            </span>
                        </span>
                    ) : null}
                </span>
                {gate.at !== null ? <Moment at={gate.at} /> : null}
            </Facts>
            {question}
            {gate.reason ? (
                <blockquote className="mt-1.5 border-l-2 pl-2 text-muted-foreground italic [overflow-wrap:anywhere]">
                    <Isolated>{gate.reason}</Isolated>
                </blockquote>
            ) : null}
        </div>
    );
}

const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/**
 * A button that shows or hides a step's sub-steps or earlier attempts,
 * saying whether they show. Closed, it names the most urgent status under
 * it, in words and with its icon, as the run tree's fold does, so a gate or
 * a failure inside still shows.
 */
function Disclosure({
    open,
    controls,
    text,
    label,
    urgent = null,
    onToggle,
}: {
    open: boolean;
    controls: string;
    text: string;
    label: string;
    urgent?: RunStatus | null;
    onToggle: () => void;
}) {
    const shown = !open && urgent !== null && urgent !== 'done' ? urgent : null;
    const UrgentIcon = shown === null ? null : statusIcon(shown);

    return (
        <button
            type="button"
            data-part="disclosure"
            data-urgent={shown ?? undefined}
            aria-expanded={open}
            aria-controls={open ? controls : undefined}
            aria-label={shown === null ? label : `${label}, most urgent: ${statusLabel(shown)}`}
            onClick={onToggle}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
            <ChevronRightIcon
                aria-hidden="true"
                className={cn('size-3.5 motion-safe:transition-transform', open && 'rotate-90')}
            />
            {text}
            {UrgentIcon !== null ? (
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    <span aria-hidden="true">·</span>
                    <UrgentIcon aria-hidden="true" className="size-3.5" />
                    {statusLabel(shown!)}
                </span>
            ) : null}
        </button>
    );
}

/**
 * In place of a step's lists, `FOLD_DEPTH` levels or more under the step
 * the timeline is drawn from: draws the timeline from this step instead,
 * as the run tree's fold does, and says how many more are nested and the
 * most urgent status among them. Its title sets the name apart (see
 * `isolate`).
 */
function OpenFromHere({ entry, name, onOpen }: { entry: TimelineEntry; name: string; onOpen: () => void }) {
    const shown = entry.urgent !== null && entry.urgent !== 'done' ? entry.urgent : null;
    const UrgentIcon = shown === null ? null : statusIcon(shown);
    const most = shown === null ? '' : `, most urgent: ${statusLabel(shown)}`;
    const label = (named: string) => `Open from ${named}, ${entry.nested} more nested${most}`;

    return (
        <button
            type="button"
            data-part="open-from"
            data-opens-from={true}
            data-urgent={shown ?? undefined}
            aria-label={label(name)}
            title={label(isolate(name))}
            onClick={onOpen}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
            <ChevronsDownIcon aria-hidden="true" className="size-3.5" />
            Open from here · {entry.nested} more
            {UrgentIcon !== null ? (
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    <span aria-hidden="true">·</span>
                    <UrgentIcon aria-hidden="true" className="size-3.5" />
                    {statusLabel(shown!)}
                </span>
            ) : null}
        </button>
    );
}

/**
 * Under a list drawn in part (see `STEP_BUDGET`): how many more it holds,
 * and a button that draws up to `STEP_BUDGET` more. `what` names one and
 * many of what it holds; `label` names the list, for the button's name.
 */
export function MoreSteps({ rest, what, label, onMore }: { rest: number; what: [string, string]; label: string; onMore: () => void }) {
    const next = Math.min(rest, STEP_BUDGET);

    return (
        <p data-part="more-steps" className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{count(rest, `more ${what[0]}`, `more ${what[1]}`)} not drawn</span>
            <button
                type="button"
                aria-label={`Show ${next} more of ${label}`}
                onClick={onMore}
                className="cursor-pointer rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
                Show {next} more
            </button>
        </p>
    );
}

export type StepItemProps = {
    entry: TimelineEntry;
    /** Whether the run has gone on from it, for the connector under it; null to draw none. */
    passed: boolean | null;
    /** The keys opened in its branch; `NOTHING_OPEN` when none are. */
    open: OpenSets;
    /** The selected step's key, when it is in this step's branch; else null, so a selection elsewhere leaves it be. */
    selectedKey: string | null;
    /**
     * Where it stands: its place in its list, after its list's own. A step
     * that arrives with an earlier start moves the steps after it; their
     * buttons then take no pointer's click for half a second.
     */
    place: string;
};

/**
 * One step of the timeline, a list item: its marker and connector on the
 * rail; its name, what it is, its visit and attempt, and how long it took;
 * its status in words, who ran it and when it started; what it came to;
 * the handoff it was given; its gate; Stop or Retry; and its earlier
 * attempts and sub-steps behind buttons, each a list of steps drawn alike.
 * It reads all it shows of its branch from its index entry, so it draws
 * again only when its props change, and a tick redraws its times alone.
 * `FOLD_DEPTH` levels or more under the step the timeline is drawn from,
 * it opens neither list in place, and offers to draw the timeline from
 * itself instead. A list draws what the budget leaves it (see
 * `drawnCounts`): a part, with how many more, or, with none left, none,
 * its button folded with its count.
 */
export const StepItem = memo(function StepItem({ entry, passed, open, selectedKey, place }: StepItemProps) {
    const timeline = useTimeline();
    const history = useContext(HistoryContext);
    const idBase = useId();
    const item = useRef<HTMLLIElement>(null);
    const nameButton = useRef<HTMLButtonElement>(null);
    const [fadesIn] = useState(timeline.settled);
    const handBack = useCallback(() => (nameButton.current ?? item.current)?.focus(), []);
    const { step, depth, children, attempt, key, texts, gate } = entry;
    const level = depth - timeline.base;
    const small = level > 1;
    const deep = level >= FOLD_DEPTH;
    const earlier = attempt === null ? entry.attempts : [];
    const childrenList = listKey('steps', key);
    const attemptsList = listKey('attempts', key);
    /* Open as the reader or the run left it; drawn, in part or whole, when the budget leaves it some. */
    const childrenOpen = !deep && children.length > 0 && open.steps.has(key);
    const attemptsOpen = !deep && earlier.length > 0 && open.attempts.has(key);
    const childrenDrawn = childrenOpen ? (open.drawn.get(childrenList) ?? 0) : 0;
    const attemptsDrawn = attemptsOpen ? (open.drawn.get(attemptsList) ?? 0) : 0;
    const start = entry.span.start;
    const title = attempt !== null ? `Attempt ${attempt}` : texts.name;
    const titleText = plainText(title);
    const name = plainText(texts.name);
    const attemptBadge = attempt === null ? attemptText(step) : null;
    const selected = selectedKey === key;
    /* What the run has yet to reach reads quieter than what happened, in a muted colour still 4.5:1 or more. */
    const ahead = step.status === 'not-started';
    const { select, toggle, openFrom, more, steer, steerCount, answerError, steerError } = timeline;
    const steerHere = useCallback((node: RunTimelineStep, given: RunSteer) => steer?.(key, node, given), [steer, key]);
    /** A click on the step selects it; one on its buttons, or on a step under it, does not. */
    const onClick = select
        ? (event: MouseEvent<HTMLDivElement>) => {
              const target = event.target as Element;

              if (target.closest('[data-step-id]') === item.current && !target.closest('button, a, input, textarea, select')) {
                  select(step, key);
              }
          }
        : undefined;
    const childrenPassed = childrenDrawn > 0 ? passedSteps(children.map((child) => child.step), false) : [];
    const branches: [string, string] = step.parallel ? ['parallel branch', 'parallel branches'] : ['sub-step', 'sub-steps'];
    const childrenText = count(children.length, branches[0], branches[1]);
    const childrenName = `${step.parallel ? 'Parallel branches' : 'Sub-steps'} of ${name}`;
    const attemptsText = count(earlier.length, 'earlier attempt', 'earlier attempts');
    /* A list open but left none by the budget shows folded, and a press draws it. */
    const onChildren = childrenOpen && childrenDrawn === 0 ? () => more(childrenList) : () => toggle('steps', key);
    const onAttempts = attemptsOpen && attemptsDrawn === 0 ? () => more(attemptsList) : () => toggle('attempts', key);

    return (
        <li
            ref={item}
            tabIndex={-1}
            data-step-id={step.id}
            data-status={step.status}
            aria-current={selected ? 'true' : undefined}
            className={cn(
                'relative grid gap-x-3 rounded-md outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-0 focus-visible:outline-foreground',
                small ? 'grid-cols-[1.25rem_minmax(0,1fr)]' : 'grid-cols-[1.5rem_minmax(0,1fr)]',
                passed === null ? 'pb-0' : small ? 'pb-3' : 'pb-5',
                fadesIn && 'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1',
            )}
        >
            <Marker status={step.status} small={small} />
            {passed !== null ? <Connector passed={passed} small={small} /> : null}
            <div
                onClick={onClick}
                className={cn(
                    'min-w-0 rounded-sm',
                    select && 'cursor-pointer',
                    selected && 'ring-2 ring-primary ring-offset-4 ring-offset-background',
                )}
            >
                <div className="flex min-w-0 items-start gap-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        {select ? (
                            <button
                                ref={nameButton}
                                type="button"
                                data-timeline-focus=""
                                aria-pressed={selected}
                                title={titleText}
                                onClick={() => select(step, key)}
                                className={cn(
                                    'max-w-full cursor-pointer truncate rounded-sm text-left font-medium outline-none hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground',
                                    ahead && 'text-muted-foreground',
                                )}
                            >
                                <Isolated>{title}</Isolated>
                            </button>
                        ) : (
                            <span title={titleText} className={cn('max-w-full truncate font-medium', ahead && 'text-muted-foreground')}>
                                <Isolated>{title}</Isolated>
                            </span>
                        )}
                        {texts.caption ? (
                            <span className="text-xs text-muted-foreground">
                                <Isolated>{texts.caption}</Isolated>
                            </span>
                        ) : null}
                        {(step.visit ?? 1) > 1 ? (
                            <Badge variant="outline" data-part="visit">
                                Visit {step.visit}
                            </Badge>
                        ) : null}
                        {attemptBadge !== null ? (
                            <Badge variant="outline" data-part="attempt">
                                {attemptBadge}
                            </Badge>
                        ) : null}
                    </div>
                    <Duration entry={entry} />
                </div>

                <Facts className="mt-0.5">
                    <span data-part="status" className={cn('font-medium', !ahead && 'text-foreground')}>
                        <Isolated>{statusLabel(step.status)}</Isolated>
                    </span>
                    {texts.by ? <By actor={texts.by} /> : null}
                    {start !== null ? <Started at={start} /> : null}
                </Facts>

                <Outcome step={step} texts={texts} gate={gate} />
                <Handoff handoff={texts.handoff} />
                {gate ? <Gate step={step} stepName={name} entryKey={key} gate={gate} place={place} handBack={handBack} /> : null}
                {steer && !history ? (
                    <SteerButtons node={step} onSteer={steerHere} handBackFocus={handBack} place={place} failures={steerCount} />
                ) : null}
                {answerError !== null && answerError.key === key && !history ? (
                    <NotTaken title="The answer was not taken" text={answerError.text} />
                ) : null}
                {steerError !== null && steerError.key === key && !history ? (
                    <NotTaken title="The step was not steered" text={steerError.text} />
                ) : null}

                {earlier.length > 0 || children.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                        {deep ? (
                            <OpenFromHere entry={entry} name={name} onOpen={() => openFrom(key)} />
                        ) : (
                            <>
                                {earlier.length > 0 ? (
                                    <Disclosure
                                        open={attemptsDrawn > 0}
                                        controls={`${idBase}-attempts`}
                                        text={attemptsText}
                                        label={`${attemptsText} of ${name}`}
                                        onToggle={onAttempts}
                                    />
                                ) : null}
                                {children.length > 0 ? (
                                    <Disclosure
                                        open={childrenDrawn > 0}
                                        controls={`${idBase}-steps`}
                                        text={childrenText}
                                        label={`${childrenText} of ${name}`}
                                        urgent={entry.urgent}
                                        onToggle={onChildren}
                                    />
                                ) : null}
                            </>
                        )}
                    </div>
                ) : null}

                {attemptsDrawn > 0 ? (
                    <HistoryContext.Provider value={true}>
                        <ol
                            id={`${idBase}-attempts`}
                            role="list"
                            aria-label={`Earlier attempts of ${name}`}
                            className="mt-2 flex flex-col rounded-md border border-dashed p-3"
                        >
                            {earlier.slice(0, attemptsDrawn).map((each, index) => (
                                <StepItem
                                    key={each.key}
                                    entry={each}
                                    passed={index < earlier.length - 1 ? true : null}
                                    open={open}
                                    selectedKey={selectedKey}
                                    place={`${place}#${index}`}
                                />
                            ))}
                        </ol>
                        {attemptsDrawn < earlier.length ? (
                            <MoreSteps
                                rest={earlier.length - attemptsDrawn}
                                what={['earlier attempt', 'earlier attempts']}
                                label={`the earlier attempts of ${name}`}
                                onMore={() => more(attemptsList)}
                            />
                        ) : null}
                    </HistoryContext.Provider>
                ) : null}

                {childrenDrawn > 0 ? (
                    <>
                        <ol id={`${idBase}-steps`} role="list" aria-label={childrenName} className="mt-3 flex flex-col">
                            {children.slice(0, childrenDrawn).map((child, index) => (
                                <StepItem
                                    key={child.key}
                                    entry={child}
                                    passed={index < children.length - 1 ? childrenPassed[index] : null}
                                    open={open}
                                    selectedKey={selectedKey}
                                    place={`${place}/${index}`}
                                />
                            ))}
                        </ol>
                        {childrenDrawn < children.length ? (
                            <MoreSteps
                                rest={children.length - childrenDrawn}
                                what={branches}
                                label={`the ${childrenName.charAt(0).toLowerCase()}${childrenName.slice(1)}`}
                                onMore={() => more(childrenList)}
                            />
                        ) : null}
                    </>
                ) : null}
            </div>
        </li>
    );
});
