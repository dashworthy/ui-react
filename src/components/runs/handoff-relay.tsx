import { ArrowRightIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { formatCost as formatDollars, resolveTimeZone } from '../../lib/runs/format';
import { countRelay, placeHandoffs, relayHandoffKey, useRelayArrivals } from '../../lib/runs/relay';
import { RunStatusBadge } from '../../lib/runs/status';
import { cutText, plainText } from '../../lib/runs/text';
import { runsToNow } from '../../lib/runs/time';
import type { RunAnswer, RunHandoff, RunMoment, RunPart, RunRelay, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { FOCUS_OUTLINE, HandoffCard, handoffName, RelayStepCard } from './handoff-relay-cards';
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
     * the viewer's clock, each second while a step is live, and a live step
     * shows no time on a server or until the page has hydrated.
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
     * viewer's own by default, which is UTC on a server and until the page
     * has hydrated. A moment with no offset is read as UTC whatever this is.
     */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    className?: string;
};

const plural = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** The most arrivals a screen reader hears at once, each cut to `ANNOUNCED_LENGTH` characters; the rest are counted. */
const ANNOUNCED = 3;
const ANNOUNCED_LENGTH = 200;

/** Nothing to subscribe to: a value that changes only from server to browser. */
const subscribeToNothing = () => () => undefined;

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
                lit && 'text-info-line motion-safe:animate-lit-pulse',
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
 *
 * A server's clock and zone are not the viewer's: without `now`, a live
 * step shows no time, and without `timeZone` the times are written in UTC,
 * until the page has hydrated. Then the viewer's clock and zone take over.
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
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolved = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /** The zone times are written in: the one given, else UTC until the page has hydrated, then the viewer's. */
    const zone = resolved ?? (hydrated ? undefined : 'UTC');
    const scroller = useScrollEdges(relay);
    const region = useRef<HTMLDivElement | null>(null);
    const regionRef = useCallback(
        (element: HTMLDivElement | null) => {
            region.current = element;
            scroller.ref(element);
        },
        [scroller.ref],
    );
    const arrivals = useRelayArrivals(relay);
    const [ownSelected, setOwnSelected] = useState<string | null>(null);
    const gaps = placeHandoffs(relay);
    /** Each step's name by id, the first of any steps that share one, as `placeHandoffs` places them. */
    const names = new Map<string, string>();

    relay.steps.forEach((step) => {
        if (!names.has(step.id)) {
            names.set(step.id, step.name);
        }
    });

    const nameOf = (id: string | null | undefined) => (typeof id === 'string' ? (names.get(id) ?? null) : null);

    /**
     * Gives focus back to a step when an answer or a steer moves it on and
     * the button pressed goes: to its title when cards are selectable, else
     * to the relay's region.
     */
    const handBackFocus = (id: string) => () => {
        const item = [...(region.current?.querySelectorAll<HTMLElement>('[data-part="step"]') ?? [])].find(
            (element) => element.dataset.stepId === id,
        );

        (item?.querySelector<HTMLElement>('[data-relay-focus]') ?? region.current)?.focus();
    };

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

    /*
     | Who handed what to whom, for a screen reader: the first three that
     | arrived, each cut to 200 characters and without bidirectional
     | controls, and how many more.
     */
    const arrived = relay.handoffs
        .filter((handoff) => arrivals.includes(relayHandoffKey(handoff)))
        .map((handoff) =>
            cutText(
                plainText(`${handoffName(nameOf(handoff.from), nameOf(handoff.to))}${handoff.text ? `: ${handoff.text}` : ''}.`),
                ANNOUNCED_LENGTH,
            ),
        );
    const more = arrived.length - ANNOUNCED;
    const announcement = [...arrived.slice(0, ANNOUNCED), ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');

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
                                    timeZone={zone}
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
                    ref={regionRef}
                    role="region"
                    aria-label={label}
                    tabIndex={0}
                    className={cn('relative overflow-x-auto rounded-md pb-4', FOCUS_OUTLINE)}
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
                                    data-step-id={step.id}
                                    aria-current={selected ? 'true' : undefined}
                                    className="flex @2xl:w-60 @2xl:shrink-0"
                                >
                                    <RelayStepCard
                                        step={step}
                                        position={index + 1}
                                        count={relay.steps.length}
                                        now={now}
                                        timeZone={zone}
                                        formatCost={formatCost}
                                        select={selector(key, { type: 'step', step })}
                                        selected={selected}
                                        status={
                                            opensReason(step, { onAnswer, onSteer }) ? (
                                                /*
                                                 | Keyed by status, as the run tree's: a step that
                                                 | moves on takes its button and dialog with it,
                                                 | and focus goes back to the step.
                                                 */
                                                <ReasonStatus
                                                    key={step.status}
                                                    node={step}
                                                    onAnswer={onAnswer}
                                                    onSteer={onSteer}
                                                    handBackFocus={handBackFocus(step.id)}
                                                />
                                            ) : (
                                                <RunStatusBadge status={step.status} />
                                            )
                                        }
                                    >
                                        <SteerButtons node={step} onSteer={onSteer} handBackFocus={handBackFocus(step.id)} />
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
