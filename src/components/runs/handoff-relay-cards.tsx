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
import { useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { formatClockRange, formatClockTime, formatDuration, formatTokens } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { groupHandoffItems } from '../../lib/runs/relay';
import type { HandoffItemGroup } from '../../lib/runs/relay';
import { statusAccentClass } from '../../lib/runs/status';
import { plainText } from '../../lib/runs/text';
import { runsToNow, spanMs, spanOf, toMs } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import type { RunHandoff, RunPart } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';

/** Items of one kind shown before a "Show more" button. */
const ITEMS_SHOWN = 5;

/**
 * A focused title or button's outline, as the run tree draws its own: the
 * foreground's colour, 3:1 or more in both themes, and an outline, not a
 * ring, so it stands apart from a selected card's ring. Tailwind's
 * `outline-none` sets no style, so the focused one sets its own.
 */
export const FOCUS_OUTLINE =
    'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-foreground';

const KINDS: Record<HandoffItemGroup['kind'], { icon: LucideIcon; one: string; many: string }> = {
    file: { icon: FileTextIcon, one: 'file', many: 'files' },
    source: { icon: LinkIcon, one: 'source', many: 'sources' },
    fact: { icon: InfoIcon, one: 'fact', many: 'facts' },
    decision: { icon: GavelIcon, one: 'decision', many: 'decisions' },
    note: { icon: StickyNoteIcon, one: 'note', many: 'notes' },
    other: { icon: CircleDotIcon, one: 'other item', many: 'other items' },
};

const count = (amount: number, kind: HandoffItemGroup['kind']) =>
    `${amount} ${amount === 1 ? KINDS[kind].one : KINDS[kind].many}`;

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
 * without bidirectional controls, names the button in place of its text.
 */
function Title({
    select,
    selected,
    label,
    className,
    children,
}: {
    select?: () => void;
    selected: boolean;
    label?: string;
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
            aria-pressed={selected}
            onClick={select}
            className={cn('cursor-pointer rounded-sm text-left hover:underline', FOCUS_OUTLINE, className)}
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

/** A time's title: its start and end, dated when they fall on different days in `timeZone`. */
function timeTitle(span: RunSpan, timeZone: string | undefined): string {
    if (span.end === null) {
        return `From ${formatClockTime(span.start, timeZone)}`;
    }

    const [start, end] = formatClockRange(span.start, span.end, timeZone);

    return span.live ? `From ${start}, still going` : `From ${start} to ${end}`;
}

const finite = (value: number | null | undefined): value is number =>
    typeof value === 'number' && Number.isFinite(value);

export type RelayStepCardProps = {
    step: RunPart;
    /** Its place in the relay, from 1, and how many steps there are. */
    position: number;
    count: number;
    /** Now, or null while there is none (see `useNow`), when a live step shows no time. */
    now: number | null;
    timeZone?: string;
    formatCost: (amount: number) => string;
    /** Selects the step; undefined when the relay is not selectable. */
    select?: () => void;
    selected: boolean;
    /** The status, drawn by the relay: a badge, or a button opening the reason. */
    status: ReactNode;
    children?: ReactNode;
};

/**
 * One step of a relay, its column's head: its number, name and caption, a
 * visit or attempt badge, its status and time, ticking while live (and not
 * shown while there is no now), and its activity, cost and tokens when it
 * has them. Its name, caption and activity are the host's text, each
 * isolated, so a bidirectional control in one does not reorder the words
 * after it, and left out of its titles.
 */
export function RelayStepCard({
    step,
    position,
    count: steps,
    now,
    timeZone,
    formatCost,
    select,
    selected,
    status,
    children,
}: RelayStepCardProps) {
    const span = now === null && runsToNow(step) ? null : spanOf(step, now ?? 0);
    const ms = spanMs(span);
    const visit = visitText(step);
    const usage = [
        finite(step.cost) ? formatCost(step.cost) : null,
        finite(step.tokens) ? `${formatTokens(step.tokens)} tokens` : null,
    ].filter((part): part is string => part !== null);
    const muted = step.status === 'not-started' || step.status === 'stopped';

    return (
        <div
            data-slot="handoff-relay-step"
            data-status={step.status}
            data-selected={selected || undefined}
            onClick={selectOnClick(select)}
            className={cn(
                'relative w-full rounded-lg border border-l-4 bg-card p-3 text-left text-sm text-card-foreground shadow-xs',
                statusAccentClass(step.status),
                muted && 'border-dashed bg-muted/40 shadow-none',
                select && 'cursor-pointer',
                selected && 'ring-2 ring-primary',
            )}
        >
            <p className="text-xs text-muted-foreground">
                Step {position} of {steps}
            </p>
            <div className="mt-0.5 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    <Title select={select} selected={selected} label={plainText(step.name)} className="block max-w-full">
                        <span data-part="name" className="block truncate font-medium" title={plainText(step.name)}>
                            <Isolated>{step.name}</Isolated>
                        </span>
                    </Title>
                    {step.caption ? (
                        <p data-part="caption" className="truncate text-xs text-muted-foreground">
                            <Isolated>{step.caption}</Isolated>
                        </p>
                    ) : null}
                </div>
                {visit !== null ? (
                    <Badge data-part="visit" variant="outline">
                        {visit}
                    </Badge>
                ) : null}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
                {status}
                {span !== null && ms !== null ? (
                    <span
                        data-part="time"
                        data-live={span.live || undefined}
                        title={timeTitle(span, timeZone)}
                        className="text-xs tabular-nums text-muted-foreground"
                    >
                        {formatDuration(ms)}
                    </span>
                ) : null}
            </div>

            {step.activity ? (
                <p
                    data-part="activity"
                    title={plainText(step.activity)}
                    className="mt-2 truncate text-xs text-muted-foreground"
                >
                    <Isolated>{step.activity}</Isolated>
                </p>
            ) : null}

            {usage.length > 0 ? (
                <p data-part="usage" className="mt-2 text-xs tabular-nums text-muted-foreground">
                    {usage.join(' · ')}
                </p>
            ) : null}

            {children}
        </div>
    );
}

/**
 * A handoff's items of one kind: the first few, and the rest on request. A
 * lost item is struck through, and says so. Each label and reason is
 * isolated.
 */
function ItemGroup({ group }: { group: HandoffItemGroup }) {
    const [open, setOpen] = useState(false);
    const shown = open ? group.items : group.items.slice(0, ITEMS_SHOWN);
    const more = group.items.length - shown.length;
    const Icon = KINDS[group.kind].icon;

    return (
        <div data-part="items" data-kind={group.kind} className="mt-2">
            <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <Icon aria-hidden="true" className="size-3 shrink-0" />
                {count(group.items.length, group.kind)}
            </p>
            <ul className="mt-1 flex flex-col gap-0.5 pl-4">
                {shown.map((item, index) => (
                    <li
                        key={`${item.label}-${index}`}
                        data-label={item.label}
                        data-lost={item.lost ? 'true' : undefined}
                        className="text-xs"
                    >
                        <span
                            data-part="label"
                            className={cn('[overflow-wrap:anywhere]', item.lost && 'text-muted-foreground line-through')}
                        >
                            <Isolated>{item.label}</Isolated>
                        </span>
                        {item.lost ? (
                            <span data-part="lost-reason" className="block text-destructive [overflow-wrap:anywhere]">
                                Lost
                                {item.reason ? (
                                    <>
                                        : <Isolated>{item.reason}</Isolated>
                                    </>
                                ) : null}
                            </span>
                        ) : null}
                    </li>
                ))}
            </ul>
            {more > 0 ? (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className={cn(
                        'mt-1 ml-4 cursor-pointer rounded-sm text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground',
                        FOCUS_OUTLINE,
                    )}
                >
                    Show {count(more, group.kind).replace(/^(\d+) /, '$1 more ')}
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
    handoff: RunHandoff;
    /** The names of the steps it came from and went to, when they are in the relay. */
    fromName: string | null;
    toName: string | null;
    timeZone?: string;
    select?: () => void;
    selected: boolean;
    /** Lit for a while when it has just arrived. */
    lit: boolean;
};

/**
 * A handoff between two steps: where it came from and went to, when, what it
 * said, and what it passed on by kind, a lost item struck through with its
 * reason. A handoff just arrived shows an inset ring, so a selected one
 * keeps its own ring outside it. The steps' names and what it said are the
 * host's text, each isolated.
 */
export function HandoffCard({ handoff, fromName, toName, timeZone, select, selected, lit }: HandoffCardProps) {
    const groups = groupHandoffItems(handoff.items);
    const lost = (handoff.items ?? []).filter((item) => item.lost).length;
    const at = toMs(handoff.at);

    return (
        <div
            data-slot="handoff-card"
            data-lit={lit || undefined}
            data-selected={selected || undefined}
            onClick={selectOnClick(select)}
            className={cn(
                'w-full rounded-lg border bg-card p-3 text-left text-sm text-card-foreground shadow-xs transition-[box-shadow]',
                select && 'cursor-pointer',
                selected && 'ring-2 ring-primary',
                lit && 'inset-ring-2 inset-ring-info-line',
            )}
        >
            <div className="flex items-start justify-between gap-2">
                <Title select={select} selected={selected} className="min-w-0 flex-1">
                    <span
                        aria-hidden="true"
                        title={fromName || toName ? plainText([fromName, toName].filter(Boolean).join(' → ')) : undefined}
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
                    <Badge data-part="lost" variant="destructive">
                        {lost} lost
                    </Badge>
                ) : null}
            </div>
            {at !== null ? (
                <p data-part="at" className="text-xs tabular-nums text-muted-foreground">
                    {formatClockTime(at, timeZone)}
                </p>
            ) : null}
            {handoff.text ? (
                <p data-part="text" className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                    <Isolated>{handoff.text}</Isolated>
                </p>
            ) : null}
            {groups.map((group) => (
                <ItemGroup key={group.kind} group={group} />
            ))}
        </div>
    );
}
