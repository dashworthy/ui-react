import {
    ArrowRightIcon,
    CircleDotIcon,
    FileTextIcon,
    GavelIcon,
    InfoIcon,
    LinkIcon,
    StickyNoteIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { createContext, memo, useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { formatClockRange, formatClockTime, formatDuration, formatTokens } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import type { HandoffItemGroup, RelayHandoff } from '../../lib/runs/relay';
import { RunStatusBadge, statusAccentClass } from '../../lib/runs/status';
import { dataText, isolate, nodeName, plainText } from '../../lib/runs/text';
import { runsToNow, spanMs, spanOf, toMs } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import type { RunAnswer, RunPart, RunSteer } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { BUTTON_FOCUS, NotTaken, opensReason, ReasonStatus, SteerButtons } from './run-tree-reason';

/** Items of one kind shown before a "Show more" button. */
const ITEMS_SHOWN = 5;

/** How many more items of one kind each press of "Show more" shows: a bounded step, well within the relay's 2,000 budget. */
export const ITEMS_STEP = 200;

/*
 | A host may draw the relay inside a shadow root, where Tailwind's
 | `@property` rules are not registered: a utility that reads a `--tw-*`
 | variable (a border with no style, `ring-2`, `shadow-xs`, `inset-ring-2`)
 | draws nothing there. Each is written out, as #26's cards write theirs.
 */

/** A card's shadow: Tailwind's shadow-xs written out, as #26's card has it. */
const CARD_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';

/** A selected card's mark: a 2 px outline in the primary colour, apart from the focus outline its list item draws. */
const SELECTED = 'outline-solid [outline-width:2px] outline-primary';

/** A handoff just arrived: an inset ring in the line colour, written out. */
const LIT_RING = '[box-shadow:inset_0_0_0_2px_var(--color-info-line)]';

/**
 * Now, for a live step's time: null while there is none (see `useNow`).
 * Only a live step's time reads it, so a tick draws nothing else.
 */
export const RelayNowContext = createContext<number | null>(null);

/**
 * How the relay writes a moment: its time of day, and its date too when it
 * is not today in the relay's zone. Only its time of day while there is no
 * now. It changes once a day, not on each tick.
 */
export const RelayMomentContext = createContext<(ms: number) => string>((ms) => formatClockTime(ms));

const KINDS: Record<HandoffItemGroup['kind'], { icon: LucideIcon; one: string; many: string }> = {
    file: { icon: FileTextIcon, one: 'file', many: 'files' },
    source: { icon: LinkIcon, one: 'source', many: 'sources' },
    fact: { icon: InfoIcon, one: 'fact', many: 'facts' },
    decision: { icon: GavelIcon, one: 'decision', many: 'decisions' },
    note: { icon: StickyNoteIcon, one: 'note', many: 'notes' },
    other: { icon: CircleDotIcon, one: 'other item', many: 'other items' },
};

const noun = (amount: number, kind: HandoffItemGroup['kind']) => (amount === 1 ? KINDS[kind].one : KINDS[kind].many);

const count = (amount: number, kind: HandoffItemGroup['kind']) => `${amount.toLocaleString('en-US')} ${noun(amount, kind)}`;

/** A click on a card selects it; one on its own buttons, or in a dialog it opened, does not. */
export function selectOnClick(select: (() => void) | undefined) {
    return select
        ? (event: MouseEvent<HTMLDivElement>) => {
              const target = event.target as Element;

              if (event.currentTarget.contains(target) && !target.closest('button, a, input, textarea, select')) {
                  select();
              }
          }
        : undefined;
}

/**
 * A card's title: a button that selects the card when the relay is
 * selectable, marked pressed while it is selected, else plain text. The
 * arrow keys move between the buttons (see `data-relay-focus`). `label`,
 * without bidirectional controls, names the button in place of its text,
 * and `describedBy` names what describes it.
 */
function Title({
    select,
    selected,
    label,
    describedBy,
    className,
    children,
}: {
    select?: () => void;
    selected: boolean;
    label?: string;
    describedBy?: string;
    className?: string;
    children: ReactNode;
}) {
    if (!select) {
        return (
            <div data-part="heading" className={className}>
                {children}
            </div>
        );
    }

    return (
        <button
            type="button"
            data-part="heading"
            data-relay-focus=""
            aria-label={label}
            aria-describedby={describedBy}
            aria-pressed={selected}
            onClick={select}
            className={cn('cursor-pointer rounded-sm text-left hover:underline', BUTTON_FOCUS, className)}
        >
            {children}
        </button>
    );
}

/** What a step's visit and attempt badge says, or null on a first visit and attempt. */
function visitText(step: RunPart): string | null {
    const parts = [
        (step.visit ?? 1) > 1 ? `Visit ${step.visit}` : null,
        (step.attempt ?? 1) > 1 ? `Attempt ${step.attempt}` : null,
    ].filter((part): part is string => part !== null);

    return parts.length > 0 ? parts.join(' · ') : null;
}

/** A step's title button's name: its name (or its id), and its visit and attempt, so two visits never read the same. */
function stepLabel(step: RunPart): string {
    const visit = [
        (step.visit ?? 1) > 1 ? `visit ${step.visit}` : null,
        (step.attempt ?? 1) > 1 ? `attempt ${step.attempt}` : null,
    ].filter((part): part is string => part !== null);

    return [plainText(nodeName(step)), ...visit].join(', ');
}

/** A time's title: its start and end, dated when they fall on different days in `timeZone`. */
function timeTitle(span: RunSpan, timeZone: string | undefined): string {
    if (span.end === null) {
        return `From ${formatClockTime(span.start, timeZone)}`;
    }

    const [start, end] = formatClockRange(span.start, span.end, timeZone);

    return span.live ? `From ${start}, still going` : `From ${start} to ${end}`;
}

/** A step's start and end as its card shows them, each in the relay's own writing (see `RelayMomentContext`). */
function spanText(span: RunSpan, moment: (ms: number) => string): string {
    if (span.live) {
        return `Since ${moment(span.start)}`;
    }

    return span.end === null ? `From ${moment(span.start)}` : `${moment(span.start)} to ${moment(span.end)}`;
}

const finite = (value: number | null | undefined): value is number =>
    typeof value === 'number' && Number.isFinite(value);

/** A time's length, with its moments in its title. */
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

/** A live step's time, drawn again on each tick; nothing while there is no now. */
function LiveTime({ step, id, timeZone }: { step: RunPart; id: string; timeZone?: string }) {
    const now = useContext(RelayNowContext);
    const span = now === null ? null : spanOf(step, now);

    return span === null ? null : <TimeText span={span} id={id} timeZone={timeZone} />;
}

export type RelayStepCardProps = {
    step: RunPart;
    /** Its id as text: what the relay gives focus back to. */
    stepId: string;
    /** Its place in the relay, from 1, and how many steps there are. */
    position: number;
    count: number;
    timeZone?: string;
    formatCost: (amount: number) => string;
    /** What the relay selects it by, and the call that selects it; no call when the relay is not selectable. */
    selectKey: string;
    onSelectKey?: (key: string) => void;
    selected: boolean;
    onAnswer?: (step: RunPart, answer: RunAnswer) => void;
    onSteer?: (step: RunPart, steer: RunSteer) => void;
    /** Gives focus back to the step when an answer or a steer moves it on. */
    onHandBack: (stepId: string) => void;
    /** The run the relay draws: its buttons start afresh in another. */
    runKey: string;
    /** Where the step stands: the run and its place among the cards. A change makes a pointer's click wait again. */
    place: string;
    /** The answer sent to this step that still waits on the host, if any (#26's latch). */
    sentAnswer: RunAnswer | null;
    /** A Retry sent to this step still waits on the host. */
    retrying: boolean;
    /** How often the host has said a steer was not taken. */
    failures: number;
    /** Why the host did not take the answer, or the steer, sent to this step; null for none. */
    answerNotTaken: string | null;
    steerNotTaken: string | null;
};

/**
 * One step of a relay, its column's head: its number, name and caption, a
 * visit or attempt badge, its status and time, ticking while live (and not
 * shown while there is no now), when it started and ended, and its
 * activity, cost and tokens when it has them. Its name (its id without
 * one), caption and activity are the host's text, read through #26's guard
 * (`dataText`, `nodeName`), so a null or an object draws nothing rather
 * than throw. Each is isolated, so a bidirectional control in one does not
 * reorder the words after it, and left out of its titles.
 * Memoised: a tick draws only a live step's time (see `RelayNowContext`).
 */
export const RelayStepCard = memo(function RelayStepCard({
    step,
    stepId,
    position,
    count: steps,
    timeZone,
    formatCost,
    selectKey,
    onSelectKey,
    selected,
    onAnswer,
    onSteer,
    onHandBack,
    runKey,
    place,
    sentAnswer,
    retrying,
    failures,
    answerNotTaken,
    steerNotTaken,
}: RelayStepCardProps) {
    const idBase = useId();
    const moment = useContext(RelayMomentContext);
    const name = nodeName(step);
    const caption = dataText(step.caption);
    const activity = dataText(step.activity);
    const live = runsToNow(step);
    const span = spanOf(step, Number.NEGATIVE_INFINITY);
    const visit = visitText(step);
    const usage = [
        finite(step.cost) ? formatCost(step.cost) : null,
        finite(step.tokens) ? `${formatTokens(step.tokens)} tokens` : null,
    ].filter((part): part is string => part !== null);
    const muted = step.status === 'not-started' || step.status === 'stopped';
    const select = onSelectKey ? () => onSelectKey(selectKey) : undefined;
    const handBackFocus = () => onHandBack(stepId);
    const callbacks = { onAnswer, onSteer };

    return (
        <div
            data-slot="handoff-relay-step"
            data-status={step.status}
            data-selected={selected || undefined}
            onClick={selectOnClick(select)}
            className={cn(
                'relative w-full rounded-lg border border-l-4 bg-card p-3 text-left text-sm text-card-foreground',
                statusAccentClass(step.status),
                muted ? 'border-dashed bg-muted/40' : ['border-solid', CARD_SHADOW],
                select && 'cursor-pointer',
                selected && SELECTED,
            )}
        >
            <p className="text-xs text-muted-foreground">
                Step {position} of {steps}
            </p>
            <div className="mt-0.5 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    <Title
                        select={select}
                        selected={selected}
                        label={stepLabel(step)}
                        describedBy={span !== null ? `${idBase}-span ${idBase}-time` : undefined}
                        className="block max-w-full"
                    >
                        <span data-part="name" className="block truncate font-medium" title={plainText(name)}>
                            <Isolated>{name}</Isolated>
                        </span>
                    </Title>
                    {caption ? (
                        <p data-part="caption" className="truncate text-xs text-muted-foreground">
                            <Isolated>{caption}</Isolated>
                        </p>
                    ) : null}
                </div>
                {visit !== null ? (
                    <Badge data-part="visit" variant="outline" className="border-solid">
                        {visit}
                    </Badge>
                ) : null}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
                {opensReason(step, callbacks) ? (
                    /*
                     | Keyed by status, as the run tree's: a step that moves on
                     | takes its button and dialog with it, and focus goes back
                     | to the step.
                     */
                    <ReasonStatus
                        key={JSON.stringify([runKey, dataText(step.status)])}
                        node={step}
                        onAnswer={onAnswer}
                        onSteer={onSteer}
                        handBackFocus={handBackFocus}
                        place={place}
                        sentAnswer={sentAnswer}
                        retrying={retrying}
                    />
                ) : (
                    <RunStatusBadge status={step.status} />
                )}
                {live ? (
                    <LiveTime step={step} id={`${idBase}-time`} timeZone={timeZone} />
                ) : span !== null ? (
                    <TimeText span={span} id={`${idBase}-time`} timeZone={timeZone} />
                ) : null}
            </div>

            {span !== null ? (
                <p id={`${idBase}-span`} data-part="span" className="mt-1 text-xs tabular-nums text-muted-foreground">
                    {spanText(span, moment)}
                </p>
            ) : null}

            {activity ? (
                <p data-part="activity" title={plainText(activity)} className="mt-2 truncate text-xs text-muted-foreground">
                    <Isolated>{activity}</Isolated>
                </p>
            ) : null}

            {usage.length > 0 ? (
                <p data-part="usage" className="mt-2 text-xs tabular-nums text-muted-foreground">
                    {usage.join(' · ')}
                </p>
            ) : null}

            <SteerButtons
                key={runKey}
                node={step}
                onSteer={onSteer}
                handBackFocus={handBackFocus}
                place={place}
                failures={failures}
            />
            {answerNotTaken ? <NotTaken title="The answer was not taken" text={answerNotTaken} /> : null}
            {steerNotTaken ? <NotTaken title="The step was not steered" text={steerNotTaken} /> : null}
        </div>
    );
});

/**
 * A handoff's items of one kind: the first few, and up to `ITEMS_STEP`
 * more on each press of "Show more", which stays while more remain, focus
 * going to the first item each press shows. A lost item is struck
 * through, and says so. Each label and reason is read through #26's guard
 * (`dataText`), and isolated.
 */
function ItemGroup({ group }: { group: HandoffItemGroup }) {
    /* How many items show, and the first a press showed, which takes focus once. */
    const [view, setView] = useState<{ shown: number; firstNew: number | null }>({ shown: ITEMS_SHOWN, firstNew: null });
    const firstShown = useRef<HTMLLIElement>(null);
    const pressed = useRef(false);
    const shown = group.items.slice(0, view.shown);
    const more = group.items.length - shown.length;
    const step = Math.min(ITEMS_STEP, more);
    const Icon = KINDS[group.kind].icon;

    useLayoutEffect(() => {
        if (pressed.current) {
            pressed.current = false;
            firstShown.current?.focus();
        }
    }, [view]);

    return (
        <div data-part="items" data-kind={group.kind} className="mt-2">
            <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <Icon aria-hidden="true" className="size-3 shrink-0" />
                {count(group.items.length, group.kind)}
            </p>
            <ul className="mt-1 flex flex-col gap-0.5 pl-4">
                {shown.map((item, index) => {
                    const label = dataText(item.label);
                    const reason = dataText(item.reason);

                    return (
                    <li
                        key={index}
                        ref={index === view.firstNew ? firstShown : undefined}
                        tabIndex={index === view.firstNew ? -1 : undefined}
                        data-part="item"
                        data-lost={item.lost ? 'true' : undefined}
                        className={cn('text-xs', index === view.firstNew && BUTTON_FOCUS)}
                    >
                        <span
                            data-part="label"
                            className={cn('[overflow-wrap:anywhere]', item.lost && 'text-muted-foreground line-through')}
                        >
                            <Isolated>{label}</Isolated>
                        </span>
                        {item.lost ? (
                            <span
                                data-part="lost-reason"
                                className="block text-destructive-foreground [overflow-wrap:anywhere]"
                            >
                                Lost
                                {reason ? (
                                    <>
                                        : <Isolated>{reason}</Isolated>
                                    </>
                                ) : null}
                            </span>
                        ) : null}
                    </li>
                    );
                })}
            </ul>
            {more > 0 ? (
                <button
                    type="button"
                    onClick={() => {
                        pressed.current = true;
                        setView((current) => ({ shown: current.shown + step, firstNew: current.shown }));
                    }}
                    className={cn(
                        'mt-1 ml-4 cursor-pointer rounded-sm text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground',
                        BUTTON_FOCUS,
                    )}
                >
                    {more <= ITEMS_STEP
                        ? `Show ${more} more ${noun(more, group.kind)}`
                        : `Show ${ITEMS_STEP} more of ${more.toLocaleString('en-US')} ${noun(more, group.kind)}`}
                </button>
            ) : null}
        </div>
    );
}

/**
 * How a handoff is named in words: from its giver to its taker, as far as
 * the relay knows them, without bidirectional controls, as a label is.
 */
export function handoffName(fromName: string | null, toName: string | null): string {
    return plainText(
        ['Handoff', fromName ? `from ${fromName}` : null, toName ? `to ${toName}` : null]
            .filter((part): part is string => part !== null)
            .join(' '),
    );
}

export type HandoffCardProps = {
    entry: RelayHandoff;
    /** The names of the steps it came from and went to, when they are in the relay. */
    fromName: string | null;
    toName: string | null;
    /** What the relay selects it by, and the call that selects it; no call when the relay is not selectable. */
    selectKey: string;
    onSelectKey?: (key: string) => void;
    selected: boolean;
    /** Lit for a while when it has just arrived. */
    lit: boolean;
};

/**
 * A handoff between two steps: where it came from and went to, when, what it
 * said, and what it passed on by kind, a lost item struck through with its
 * reason. A handoff just arrived shows an inset ring, so a selected one
 * keeps its own ring outside it. The steps' names and what it said are the
 * host's text, read through #26's guard and each isolated; its title, which
 * joins the names with an arrow, isolates each (FSI…PDI), as #26's titles
 * do. Memoised: it draws again only when its own data, names, selection or
 * light change.
 */
export const HandoffCard = memo(function HandoffCard({
    entry,
    fromName,
    toName,
    selectKey,
    onSelectKey,
    selected,
    lit,
}: HandoffCardProps) {
    const { handoff, groups, lost } = entry;
    const moment = useContext(RelayMomentContext);
    const text = dataText(handoff.text);
    const at = toMs(handoff.at);
    const select = onSelectKey ? () => onSelectKey(selectKey) : undefined;

    return (
        <div
            data-slot="handoff-card"
            data-lit={lit || undefined}
            data-selected={selected || undefined}
            onClick={selectOnClick(select)}
            className={cn(
                'w-full rounded-lg border border-solid bg-card p-3 text-left text-sm text-card-foreground transition-[box-shadow]',
                lit ? LIT_RING : CARD_SHADOW,
                select && 'cursor-pointer',
                selected && SELECTED,
            )}
        >
            <div className="flex items-start justify-between gap-2">
                <Title select={select} selected={selected} className="min-w-0 flex-1">
                    <span
                        aria-hidden="true"
                        title={
                            fromName || toName
                                ? [fromName, toName]
                                      .filter((name): name is string => Boolean(name))
                                      .map((name) => isolate(plainText(name)))
                                      .join(' → ')
                                : undefined
                        }
                        className="flex min-w-0 items-center gap-1 font-medium"
                    >
                        {fromName || toName ? (
                            <>
                                {fromName ? (
                                    <span data-part="end" className="min-w-0 truncate">
                                        <Isolated>{fromName}</Isolated>
                                    </span>
                                ) : null}
                                <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                {toName ? (
                                    <span data-part="end" className="min-w-0 truncate">
                                        <Isolated>{toName}</Isolated>
                                    </span>
                                ) : null}
                            </>
                        ) : (
                            'Handoff'
                        )}
                    </span>
                    <span className="sr-only">{handoffName(fromName, toName)}</span>
                </Title>
                {lost > 0 ? (
                    <Badge data-part="lost" variant="destructive" className="border-solid">
                        {lost} lost
                    </Badge>
                ) : null}
            </div>
            {at !== null ? (
                <p data-part="at" className="text-xs tabular-nums text-muted-foreground">
                    {moment(at)}
                </p>
            ) : null}
            {text ? (
                <p data-part="text" className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                    <Isolated>{text}</Isolated>
                </p>
            ) : null}
            {groups.map((group) => (
                <ItemGroup key={group.kind} group={group} />
            ))}
        </div>
    );
});
