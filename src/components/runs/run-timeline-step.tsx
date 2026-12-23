import {
    BotIcon,
    ChevronRightIcon,
    CircleCheckIcon,
    CircleXIcon,
    CornerDownRightIcon,
    HandIcon,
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
    useRef,
    useState,
    useSyncExternalStore,
} from 'react';
import type { ComponentProps, MouseEvent } from 'react';
import { formatAgo, formatDuration, formatMoment } from '../../lib/runs/format';
import { attemptText, gateOf, orderSteps, passedSteps, stepSpan } from '../../lib/runs/run-timeline';
import type { ShownGate } from '../../lib/runs/run-timeline';
import { statusIcon, statusLabel } from '../../lib/runs/status';
import { spanMs } from '../../lib/runs/time';
import type {
    RunActor,
    RunAnswer,
    RunStatus,
    RunSteer,
    RunTimelineStep,
    SequenceParticipantKind,
} from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { SteerButtons, useHandBackFocus } from './run-tree-reason';

/**
 * The moment the timeline's times are written as of. Each time reads it
 * alone, so a tick draws again only the times whose text changes, not the
 * steps they are in.
 */
export type TimelineClock = {
    get: () => number;
    subscribe: (listener: () => void) => () => void;
};

export type TimelineContextValue = {
    clock: TimelineClock;
    timeZone?: string;
    /** Selects a step; undefined when the app passes no onSelect. */
    select?: (step: RunTimelineStep) => void;
    /** Opens or closes a step's sub-steps (by its id) or its earlier attempts (by `attemptsKey`). */
    toggle: (key: string) => void;
    answer?: (step: RunTimelineStep, answer: RunAnswer) => void;
    steer?: (step: RunTimelineStep, steer: RunSteer) => void;
    /** The name of a step anywhere in the run, by id, for the step that gave a handoff. */
    nameOf: (id: string) => string | null;
    /** True once the timeline has first drawn: a step drawn after that fades in, where motion is welcome. */
    settled: boolean;
};

export const TimelineContext = createContext<TimelineContextValue | null>(null);

function useTimeline(): TimelineContextValue {
    return useContext(TimelineContext)!;
}

/** The key a step's earlier attempts are opened by, apart from its sub-steps, which go by its id. */
export const attemptsKey = (id: string) => `attempts:${id}`;

const STILL = () => () => {};

/** A text written from the clock, drawn again only when it changes, and only while `ticking`. */
function useClockText(write: (now: number) => string, ticking: boolean): string {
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
 | tree draws muted. Whole class names, so Tailwind finds them here.
 */
const MARKERS: Record<RunStatus, string> = {
    'not-started': 'border-[1.5px] border-dashed border-muted-foreground bg-background text-muted-foreground',
    running: 'bg-info text-info-foreground ring-1 ring-current',
    'needs-person': 'bg-warning text-warning-foreground ring-1 ring-current',
    waiting: 'border-[1.5px] border-muted-foreground bg-secondary text-secondary-foreground',
    done: 'bg-success text-success-foreground ring-1 ring-current',
    failed: 'bg-destructive text-white ring-1 ring-current',
    stopped: 'border-[1.5px] border-dashed border-muted-foreground bg-secondary text-secondary-foreground',
};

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
                MARKERS[status],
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
 * zone (`12m ago · 1:47:07 PM`), moving on with the clock.
 */
export function Moment({ at }: { at: number }) {
    const { timeZone } = useTimeline();
    const [ago, when] = useClockText(
        (now) => `${formatAgo(now - at)}\n${formatMoment(at, now, timeZone)}`,
        true,
    ).split('\n');

    return (
        <span className="tabular-nums">
            {ago}
            <Dot />
            <time dateTime={new Date(at).toISOString()}>{when}</time>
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

/** How long a step took, or has taken so far, ticking while it is live. */
export function Duration({ step }: { step: RunTimelineStep }) {
    const live = stepSpan(step, 0)?.live ?? false;
    const text = useClockText((now) => {
        const ms = spanMs(stepSpan(step, now));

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

const KINDS: Record<SequenceParticipantKind, { icon: LucideIcon; text: string }> = {
    person: { icon: UserIcon, text: 'a person' },
    worker: { icon: BotIcon, text: 'a worker' },
    tool: { icon: TerminalIcon, text: 'a tool' },
    external: { icon: WorkflowIcon, text: 'another run' },
};

/** Who or what ran a step: its kind's icon, its name, and what it ran on. */
function By({ actor }: { actor: RunActor }) {
    const kind = actor.kind ? KINDS[actor.kind] : null;
    const Icon = kind?.icon;

    return (
        <span data-part="by" data-kind={actor.kind ?? undefined} className="inline-flex min-w-0 items-center gap-1">
            <span>by </span>
            {Icon ? <Icon aria-hidden="true" className="size-3 shrink-0" /> : null}
            <span className="truncate font-medium text-foreground">{actor.name}</span>
            {kind ? <span className="sr-only">, {kind.text}</span> : null}
            {actor.caption ? (
                <span className="truncate">
                    <span className="sr-only">, </span>
                    {actor.caption}
                </span>
            ) : null}
        </span>
    );
}

/**
 * What a step came to, on a line: why it failed, in full up to three lines,
 * for a failed step; for the rest the last thing it did, or why it was
 * stopped. A gate still waiting says it in its own box.
 */
function Outcome({ step, gate }: { step: RunTimelineStep; gate: ShownGate | null }) {
    if (step.status === 'failed') {
        const message = step.reason || step.activity;

        return message ? (
            <p
                data-part="failure"
                className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap text-destructive-foreground [overflow-wrap:anywhere]"
            >
                {message}
            </p>
        ) : null;
    }

    if (gate?.waiting) {
        return null;
    }

    const text = (step.status === 'stopped' && step.reason) || step.activity;

    return text ? (
        <p data-part="outcome" title={text} className="mt-1 truncate text-sm">
            {text}
        </p>
    ) : null;
}

/** The handoff a step was given, and the step that gave it when it is in the run. */
function Handoff({ step }: { step: RunTimelineStep }) {
    const { nameOf } = useTimeline();
    const handoff = step.handoff;
    const giver = handoff?.from ? nameOf(handoff.from) : null;
    const text = handoff?.text ?? null;

    if (!handoff || (!giver && !text)) {
        return null;
    }

    const line = `${giver ? `From ${giver}` : 'Handed on'}${text ? `: ${text}` : ''}`;

    return (
        <p data-part="handoff" title={line} className="mt-1 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <CornerDownRightIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{line}</span>
        </p>
    );
}

/** Approve and Reject on a waiting gate; once an answer moves it on, focus goes back to its step. */
function GateAnswers({
    step,
    answer,
    handBack,
}: {
    step: RunTimelineStep;
    answer: NonNullable<TimelineContextValue['answer']>;
    handBack: () => void;
}) {
    const buttons = useRef<HTMLDivElement>(null);

    useHandBackFocus([buttons], handBack);

    return (
        <div ref={buttons} className="mt-2 flex gap-2">
            <Button size="sm" className="h-7 px-2 text-xs" aria-label={`Approve ${step.name}`} onClick={() => answer(step, 'approve')}>
                Approve
            </Button>
            <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                aria-label={`Reject ${step.name}`}
                onClick={() => answer(step, 'reject')}
            >
                Reject
            </Button>
        </div>
    );
}

/**
 * A step's gate. Waiting, it is marked in amber with a hand, says so in
 * words, asks its question, and offers Approve and Reject when the app
 * answers. Answered, it gives the answer, who gave it and when, the
 * question, and why. Not reached yet, it says what it will ask.
 */
function Gate({ step, gate, handBack }: { step: RunTimelineStep; gate: ShownGate; handBack: () => void }) {
    const { answer } = useTimeline();
    const question = gate.question ? (
        <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
            <span className="sr-only">It asks: </span>
            {gate.question}
        </p>
    ) : null;

    if (step.status === 'not-started' && gate.answer === null) {
        return gate.question ? (
            <p data-part="gate" className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                Will ask: {gate.question}
            </p>
        ) : null;
    }

    if (gate.waiting) {
        return (
            <div data-part="gate" data-waiting="true" className="mt-2 rounded-md border border-l-4 border-l-warning bg-warning/10 p-3 text-sm">
                <p className="flex items-center gap-1.5 font-medium">
                    <HandIcon aria-hidden="true" className="size-4 shrink-0" />
                    Waiting for an answer
                </p>
                {question}
                {answer ? <GateAnswers step={step} answer={answer} handBack={handBack} /> : null}
            </div>
        );
    }

    const approved = gate.answer === 'approve';
    const AnswerIcon = approved ? CircleCheckIcon : CircleXIcon;

    return (
        <div data-part="gate" className="mt-2 rounded-md border p-3 text-sm">
            <Facts className="[&>p]:gap-y-1">
                <span className="inline-flex flex-wrap items-center gap-x-1.5">
                    {gate.answer !== null ? (
                        <Badge variant={approved ? 'success' : 'destructive'}>
                            <AnswerIcon aria-hidden="true" />
                            {approved ? 'Approved' : 'Rejected'}
                        </Badge>
                    ) : (
                        <span className="font-medium text-foreground">Not answered</span>
                    )}
                    {gate.by ? (
                        <span>
                            by <span className="font-medium text-foreground">{gate.by}</span>
                        </span>
                    ) : null}
                </span>
                {gate.at !== null ? <Moment at={gate.at} /> : null}
            </Facts>
            {question}
            {gate.reason ? (
                <blockquote className="mt-1.5 border-l-2 pl-2 text-muted-foreground italic [overflow-wrap:anywhere]">
                    {gate.reason}
                </blockquote>
            ) : null}
        </div>
    );
}

const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** A button that shows or hides a step's sub-steps or earlier attempts, saying whether they show. */
function Disclosure({
    open,
    controls,
    text,
    label,
    onToggle,
}: {
    open: boolean;
    controls: string;
    text: string;
    label: string;
    onToggle: () => void;
}) {
    return (
        <button
            type="button"
            data-part="disclosure"
            aria-expanded={open}
            aria-controls={open ? controls : undefined}
            aria-label={label}
            onClick={onToggle}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
            <ChevronRightIcon
                aria-hidden="true"
                className={cn('size-3.5 motion-safe:transition-transform', open && 'rotate-90')}
            />
            {text}
        </button>
    );
}

export type StepItemProps = {
    step: RunTimelineStep;
    /** 1 for the run's own steps, more for the steps and attempts under them. */
    depth: number;
    /** Whether the run has gone on from it, for the connector under it; null to draw none. */
    passed: boolean | null;
    /** The keys opened in its branch (see `TimelineContextValue.toggle`); an empty set when none are. */
    expanded: ReadonlySet<string>;
    /** The selected id, when it is in this step's branch; else null, so a selection elsewhere leaves it be. */
    selectedId: string | null;
    /** For an earlier attempt listed under its step: which attempt it was. */
    attempt?: number;
};

/**
 * One step of the timeline, a list item: its marker and connector on the
 * rail; its name, what it is, its visit and attempt, and how long it took;
 * its status in words, who ran it and when it started; what it came to;
 * the handoff it was given; its gate; Stop or Retry; and its earlier
 * attempts and sub-steps behind buttons, each a list of steps drawn alike.
 * It draws again only when its props change: a tick redraws its times
 * alone.
 */
export const StepItem = memo(function StepItem({ step, depth, passed, expanded, selectedId, attempt }: StepItemProps) {
    const timeline = useTimeline();
    const idBase = useId();
    const item = useRef<HTMLLIElement>(null);
    const [fadesIn] = useState(timeline.settled);
    const handBack = useCallback(() => item.current?.focus(), []);
    const small = depth > 1;
    const children = step.children ?? [];
    const earlier = attempt === undefined ? (step.earlierAttempts ?? []) : [];
    const childrenOpen = children.length > 0 && expanded.has(step.id);
    const attemptsOpen = earlier.length > 0 && expanded.has(attemptsKey(step.id));
    const gate = gateOf(step);
    const start = stepSpan(step, 0)?.start ?? null;
    const title = attempt !== undefined ? `Attempt ${attempt}` : step.name;
    const attemptBadge = attempt === undefined ? attemptText(step) : null;
    const selected = selectedId !== null && selectedId === step.id;
    /* What the run has yet to reach reads quieter than what happened, in a muted colour still 4.5:1 or more. */
    const ahead = step.status === 'not-started';
    const { select, toggle, steer } = timeline;
    /** A click on the step selects it; one on its buttons, or on a step under it, does not. */
    const onClick = select
        ? (event: MouseEvent<HTMLDivElement>) => {
              const target = event.target as Element;

              if (target.closest('[data-step-id]') === item.current && !target.closest('button, a, input, textarea, select')) {
                  select(step);
              }
          }
        : undefined;
    const ordered = childrenOpen ? orderSteps(children) : [];
    const childrenPassed = passedSteps(ordered, false);
    const branches = step.parallel ? ['parallel branch', 'parallel branches'] : ['sub-step', 'sub-steps'];
    const childrenText = count(children.length, branches[0], branches[1]);
    const attemptsText = count(earlier.length, 'earlier attempt', 'earlier attempts');

    return (
        <li
            ref={item}
            tabIndex={-1}
            data-step-id={step.id}
            data-status={step.status}
            aria-current={selected ? 'true' : undefined}
            className={cn(
                'relative grid gap-x-3 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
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
                                type="button"
                                data-timeline-focus=""
                                aria-pressed={selected}
                                onClick={() => select(step)}
                                className={cn(
                                    'max-w-full cursor-pointer truncate rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50',
                                    ahead && 'text-muted-foreground',
                                )}
                            >
                                {title}
                            </button>
                        ) : (
                            <span className={cn('max-w-full truncate font-medium', ahead && 'text-muted-foreground')}>{title}</span>
                        )}
                        {step.caption ? <span className="text-xs text-muted-foreground">{step.caption}</span> : null}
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
                    <Duration step={step} />
                </div>

                <Facts className="mt-0.5">
                    <span data-part="status" className={cn('font-medium', !ahead && 'text-foreground')}>
                        {statusLabel(step.status)}
                    </span>
                    {step.by ? <By actor={step.by} /> : null}
                    {start !== null ? <Started at={start} /> : null}
                </Facts>

                <Outcome step={step} gate={gate} />
                <Handoff step={step} />
                {gate ? <Gate step={step} gate={gate} handBack={handBack} /> : null}
                {steer && attempt === undefined ? <SteerButtons node={step} onSteer={steer} handBackFocus={handBack} /> : null}

                {earlier.length > 0 || children.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                        {earlier.length > 0 ? (
                            <Disclosure
                                open={attemptsOpen}
                                controls={`${idBase}-attempts`}
                                text={attemptsText}
                                label={`${attemptsText} of ${step.name}`}
                                onToggle={() => toggle(attemptsKey(step.id))}
                            />
                        ) : null}
                        {children.length > 0 ? (
                            <Disclosure
                                open={childrenOpen}
                                controls={`${idBase}-steps`}
                                text={childrenText}
                                label={`${childrenText} of ${step.name}`}
                                onToggle={() => toggle(step.id)}
                            />
                        ) : null}
                    </div>
                ) : null}

                {attemptsOpen ? (
                    <ol
                        id={`${idBase}-attempts`}
                        role="list"
                        aria-label={`Earlier attempts of ${step.name}`}
                        className="mt-2 flex flex-col rounded-md border border-dashed p-3"
                    >
                        {earlier.map((each, index) => (
                            <StepItem
                                key={each.id}
                                step={each}
                                depth={depth + 1}
                                passed={index < earlier.length - 1 ? true : null}
                                expanded={expanded}
                                selectedId={selectedId}
                                attempt={each.attempt ?? index + 1}
                            />
                        ))}
                    </ol>
                ) : null}

                {childrenOpen ? (
                    <ol
                        id={`${idBase}-steps`}
                        role="list"
                        aria-label={`${step.parallel ? 'Parallel branches' : 'Sub-steps'} of ${step.name}`}
                        className="mt-3 flex flex-col"
                    >
                        {ordered.map((child, index) => (
                            <StepItem
                                key={child.id}
                                step={child}
                                depth={depth + 1}
                                passed={index < ordered.length - 1 ? childrenPassed[index] : null}
                                expanded={expanded}
                                selectedId={selectedId}
                            />
                        ))}
                    </ol>
                ) : null}
            </div>
        </li>
    );
});
