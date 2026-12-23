import { ArrowRightIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { formatCost as formatDollars } from '../../lib/runs/format';
import { countRelay, placeHandoffs, relayHandoffKey, useRelayArrivals } from '../../lib/runs/relay';
import { RunStatusBadge } from '../../lib/runs/status';
import { runsToNow } from '../../lib/runs/time';
import type { RunAnswer, RunHandoff, RunMoment, RunPart, RunRelay, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { HandoffCard, handoffName, RelayStepCard } from './handoff-relay-cards';
import { opensReason, ReasonStatus, SteerButtons } from './run-tree-reason';

/** What the person selected: a step, or a handoff between two. */
export type HandoffRelaySelection = { type: 'step'; step: RunPart } | { type: 'handoff'; handoff: RunHandoff };

export type HandoffRelayProps = {
    /** The relay: its steps in order, and the handoffs between them. */
    relay: RunRelay;
    /**
     * Called with a step or a handoff when the person selects its card, by a
     * click or with Enter or Space on its title. Without it, cards are not
     * selectable.
     */
    onSelect?: (selection: HandoffRelaySelection) => void;
    /**
     * The id of the selected step or handoff, for an app that holds the
     * selection (null for none), marked with or without `onSelect`. Without
     * it, the relay remembers the last card selected.
     */
    selectedId?: string | null;
    /** The relay's accessible name; `Handoffs` by default. */
    label?: string;
    /**
     * Now, for live times: the app's clock. Without one the relay ticks on
     * the viewer's clock, each second while a step is live.
     */
    now?: RunMoment | null;
    /** Answers a step that needs a person. Approve and Reject show in its dialog only when this is given. */
    onAnswer?: (step: RunPart, answer: RunAnswer) => void;
    /**
     * Steers a step: Stop on a live step, Retry on a failed or stopped one.
     * The buttons show only when this is given.
     */
    onSteer?: (step: RunPart, steer: RunSteer) => void;
    /**
     * The IANA zone the times of handoffs and steps are shown in; the
     * viewer's own by default. A moment with no offset is read as UTC
     * whatever this is.
     */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    className?: string;
};

const plural = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** The bar over the relay: how many steps and handoffs, how many items passed on, and how many were lost. */
function Summary({ relay }: { relay: RunRelay }) {
    const counts = countRelay(relay);
    const parts = [
        plural(counts.steps, 'step', 'steps'),
        plural(counts.handoffs, 'handoff', 'handoffs'),
        counts.items > 0 ? `${plural(counts.items, 'item', 'items')} passed on` : null,
    ].filter((part): part is string => part !== null);

    return (
        <p data-slot="handoff-relay-summary" className="text-sm">
            {parts.join(' · ')}
            {counts.lost > 0 ? (
                <>
                    {' · '}
                    <span className="font-medium text-destructive">{counts.lost} lost</span>
                </>
            ) : null}
        </p>
    );
}

/** The sides of a scrolling box there is more on, out of view. */
type Edges = { left: boolean; right: boolean };

/**
 * Which sides of `box` there is more on: measured when it mounts, when it
 * scrolls, when it or its content changes size, and whenever `content`
 * changes. A pixel of slack keeps a rounding error from showing a fade.
 */
function useScrollEdges(content: unknown): { ref: (element: HTMLDivElement | null) => void; edges: Edges } {
    const [box, setBox] = useState<HTMLDivElement | null>(null);
    const [edges, setEdges] = useState<Edges>({ left: false, right: false });
    const measure = useCallback(() => {
        if (!box) {
            return;
        }

        const left = box.scrollLeft > 1;
        const right = box.scrollWidth - box.clientWidth - box.scrollLeft > 1;

        setEdges((current) => (current.left === left && current.right === right ? current : { left, right }));
    }, [box]);

    useLayoutEffect(measure, [measure, content]);

    useEffect(() => {
        if (!box) {
            return;
        }

        const observer = new ResizeObserver(measure);

        observer.observe(box);
        [...box.children].forEach((child) => observer.observe(child));
        box.addEventListener('scroll', measure, { passive: true });

        return () => {
            observer.disconnect();
            box.removeEventListener('scroll', measure);
        };
    }, [box, measure]);

    return { ref: setBox, edges };
}

/** A fade at one side of the relay's region, where there is more to scroll to. */
function MoreFade({ side }: { side: 'left' | 'right' }) {
    return (
        <span
            aria-hidden="true"
            data-part="more"
            data-side={side}
            className={cn(
                'pointer-events-none absolute inset-y-0 w-10 from-background to-transparent',
                side === 'left' ? 'left-0 bg-gradient-to-r' : 'right-0 bg-gradient-to-l',
            )}
        />
    );
}

/** The arrow from one step to the next, through the gap that holds the handoffs between them. */
function Arrow({ lit }: { lit: boolean }) {
    return (
        <span
            data-part="arrow"
            data-lit={lit || undefined}
            className={cn(
                'flex h-6 shrink-0 items-center text-muted-foreground/60',
                lit && 'text-info motion-safe:animate-pulse',
            )}
        >
            <ArrowRightIcon aria-hidden="true" className="size-4 rotate-90 @2xl:rotate-0" />
        </span>
    );
}

/**
 * A run as a relay: a column for each step, in order, and between two steps
 * a card for each handoff the first gave, naming where it came from and went
 * to and listing what it passed on as files, sources, facts, decisions and
 * notes, any item lost struck through with its reason. A handoff that
 * arrives lights up for a moment. In a narrow box the steps stack, each
 * above its handoffs; in a wide one they sit side by side and the relay
 * scrolls sideways in its own region.
 */
export function HandoffRelay({
    relay,
    onSelect,
    selectedId,
    label = 'Handoffs',
    now: clock,
    onAnswer,
    onSteer,
    timeZone,
    formatCost = formatDollars,
    className,
}: HandoffRelayProps) {
    const now = useNow(relay.steps.some(runsToNow), clock);
    const scroller = useScrollEdges(relay);
    const arrivals = useRelayArrivals(relay);
    const [ownSelected, setOwnSelected] = useState<string | null>(null);
    const gaps = placeHandoffs(relay);
    const names = new Map(relay.steps.map((step) => [step.id, step.name] as const));
    const nameOf = (id: string | null | undefined) => (id ? (names.get(id) ?? null) : null);

    /** A step or handoff the app names by id; one with no id (none, or null) is never the app's. */
    const isSelected = (key: string, id: string | null | undefined) =>
        selectedId !== undefined ? typeof id === 'string' && id === selectedId : ownSelected === key;
    const selector = (key: string, selection: HandoffRelaySelection) =>
        onSelect
            ? () => {
                  setOwnSelected(key);
                  onSelect(selection);
              }
            : undefined;

    const announcement = relay.handoffs
        .filter((handoff) => arrivals.includes(relayHandoffKey(handoff)))
        .map((handoff) => `${handoffName(nameOf(handoff.from), nameOf(handoff.to))}${handoff.text ? `: ${handoff.text}` : ''}.`)
        .join(' ');

    /** The arrow keys move between the cards' titles, in reading order; Home and End go to the ends. */
    const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
        const target = event.target as HTMLElement;

        if (!target.hasAttribute('data-relay-focus')) {
            return;
        }

        const titles = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-relay-focus]')];
        const index = titles.indexOf(target);
        const next = {
            ArrowRight: index + 1,
            ArrowDown: index + 1,
            ArrowLeft: index - 1,
            ArrowUp: index - 1,
            Home: 0,
            End: titles.length - 1,
        }[event.key];

        if (next === undefined) {
            return;
        }

        event.preventDefault();
        titles[Math.min(Math.max(next, 0), titles.length - 1)].focus();
    };

    const gap = (handoffs: readonly RunHandoff[], position: number): ReactNode => {
        if (handoffs.length === 0) {
            // Between two steps an empty gap is the arrow alone; before the first or after the last, nothing.
            return position > 0 && position < relay.steps.length ? (
                <li key={`gap-${position}`} data-part="gap" aria-hidden="true" className="flex justify-center px-2 py-1 @2xl:pt-9">
                    <Arrow lit={false} />
                </li>
            ) : null;
        }

        const keys = handoffs.map(relayHandoffKey);

        return (
            <li
                key={`gap-${position}`}
                data-part="gap"
                className="flex flex-col items-center gap-2 px-2 pt-1 pb-3 @2xl:w-64 @2xl:shrink-0 @2xl:pt-9 @2xl:pb-0"
            >
                <Arrow lit={keys.some((key) => arrivals.includes(key))} />
                <ul className="flex w-full flex-col gap-2">
                    {handoffs.map((handoff, index) => {
                        const key = keys[index];
                        const selected = isSelected(`handoff:${key}`, handoff.id);

                        return (
                            <li key={`${key}#${index}`} aria-current={selected ? 'true' : undefined}>
                                <HandoffCard
                                    handoff={handoff}
                                    fromName={nameOf(handoff.from)}
                                    toName={nameOf(handoff.to)}
                                    timeZone={timeZone}
                                    select={selector(`handoff:${key}`, { type: 'handoff', handoff })}
                                    selected={selected}
                                    lit={arrivals.includes(key)}
                                />
                            </li>
                        );
                    })}
                </ul>
            </li>
        );
    };

    return (
        <div data-slot="handoff-relay" className={cn('@container flex min-w-0 flex-col gap-3', className)}>
            {relay.steps.length > 0 ? <Summary relay={relay} /> : null}
            <div className="relative min-w-0">
                <div
                    ref={scroller.ref}
                    role="region"
                    aria-label={label}
                    tabIndex={0}
                    className="relative overflow-x-auto rounded-md pb-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                    <ol
                        aria-label={label}
                        onKeyDown={onKeyDown}
                        className="flex flex-col items-stretch p-1 @2xl:w-max @2xl:min-w-full @2xl:flex-row @2xl:items-start"
                    >
                        {gap(gaps[0], 0)}
                        {relay.steps.map((step, index) => {
                            const key = `step:${step.id}`;
                            const selected = isSelected(key, step.id);

                            return [
                                <li
                                    key={key}
                                    data-part="step"
                                    aria-current={selected ? 'true' : undefined}
                                    className="flex @2xl:w-60 @2xl:shrink-0"
                                >
                                    <RelayStepCard
                                        step={step}
                                        position={index + 1}
                                        count={relay.steps.length}
                                        now={now}
                                        timeZone={timeZone}
                                        formatCost={formatCost}
                                        select={selector(key, { type: 'step', step })}
                                        selected={selected}
                                        status={
                                            opensReason(step, { onAnswer, onSteer }) ? (
                                                <ReasonStatus node={step} onAnswer={onAnswer} onSteer={onSteer} />
                                            ) : (
                                                <RunStatusBadge status={step.status} />
                                            )
                                        }
                                    >
                                        <SteerButtons node={step} onSteer={onSteer} />
                                    </RelayStepCard>
                                </li>,
                                gap(gaps[index + 1], index + 1),
                            ];
                        })}
                    </ol>
                    {relay.steps.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No steps yet.</p> : null}
                </div>
                {scroller.edges.left ? <MoreFade side="left" /> : null}
                {scroller.edges.right ? <MoreFade side="right" /> : null}
            </div>
            <p data-slot="handoff-relay-announcer" aria-live="polite" className="sr-only">
                {announcement}
            </p>
        </div>
    );
}
