import { ChevronsDownIcon } from 'lucide-react';
import {
    createContext,
    memo,
    useCallback,
    useContext,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react';
import type { FocusEvent, KeyboardEvent, MouseEvent } from 'react';
import { useActionLatch } from '../../lib/runs/action-latch';
import type { ActionLatch } from '../../lib/runs/action-latch';
import { crewCounts, crewDrawn, crewTarget, targetParts } from '../../lib/runs/crew';
import type { CrewCounts, CrewDrawn, CrewSent } from '../../lib/runs/crew';
import { formatCost as formatDollars, formatTokens, resolveTimeZone } from '../../lib/runs/format';
import { lightHandoffs, useHandoffArrivals } from '../../lib/runs/handoffs';
import type { BusPoint, BusSpan, ConnectorLights } from '../../lib/runs/handoffs';
import { SettleLayoutContext, useSettleLayout } from '../../lib/runs/settled-click';
import { statusBadgeVariant, statusIcon, statusLabel } from '../../lib/runs/status';
import { cutText, dataText, nodeName, plainText } from '../../lib/runs/text';
import { indexRun } from '../../lib/runs/tree';
import type { RunIndex } from '../../lib/runs/tree';
import type { RunAnswer, RunMoment, RunNode, RunStatus, RunSteer } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { isDevelopment, nameIds } from '../../lib/runs/warnings';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { CrewCard, crewCardDescription, isMutedMember } from './crew-card';
import { CrewDetails, CrewNowContext, steerNotTaken } from './crew-details';
import { BUTTON_FOCUS, NotTaken } from './run-tree-reason';
import { CARD_BUDGET, useTurns } from './run-tree';

export type RunCrewProps = {
    /** The crew: its lead at the root, with the members it leads under it, and theirs under them. Null, as JSON while it loads, draws no members. */
    run: RunNode;
    /**
     * Called with a member when the person opens its card, by a click or
     * with Enter or Space, as its details open. Without it, cards are not
     * selectable, and still open their details.
     */
    onSelect?: (node: RunNode) => void;
    /**
     * The selected member's id, for an app that holds the selection (null
     * for none), marked with or without `onSelect`. Without it, the crew
     * remembers the last card opened.
     */
    selectedId?: string | null;
    /**
     * Answers a member that needs a person: Approve and Reject show in its
     * details only when this is given. A gate takes one answer: after a
     * press its buttons say what is being sent, and take no other until the
     * app passes a new `answerError`, or the gate moves on (its status
     * changes, it asks another question, or it comes to another visit or
     * attempt), or another run comes.
     */
    onAnswer?: (node: RunNode, answer: RunAnswer) => void;
    /**
     * Why the last answer sent was not taken: the host's message. Pass null
     * as you send an answer, and the message when the send fails. It is
     * taken to be for the gate answered last: it shows under that card
     * (over the crew when the card is not drawn, or nothing was sent in this
     * run), cut to 280 characters, and lets that gate take an answer again.
     * A value that is not text, such as an `Error`, is no message.
     */
    answerError?: string | null;
    /**
     * Steers a member: Stop while it is live, Retry once it has failed or
     * stopped, and a message (`{ type: 'message', text }`) at any time. The
     * buttons show in its details only when this is given. Retry says
     * "Retrying…" and sends nothing more until the app passes a new
     * `steerError` for it, or the member moves on, or another run comes;
     * Stop and a message are not held.
     */
    onSteer?: (node: RunNode, steer: RunSteer) => void;
    /**
     * Why the last Stop, Retry or message was not taken: the host's message,
     * passed as `answerError` is. It shows under the card steered last (over
     * the crew when that card is not drawn), lets its Retry take a press
     * again, and, for a message, puts the message back in the field its
     * details open with, to send again.
     */
    steerError?: string | null;
    /**
     * Now, for a member's time in its details: the app's clock (its
     * server's time, or a fixed moment). Without one the details tick on
     * the viewer's clock, each second while anything in the crew is live.
     */
    now?: RunMoment | null;
    /**
     * The IANA zone the times in a member's details are written in; the
     * viewer's own by default. A moment with no offset is read as UTC
     * whatever this is.
     */
    timeZone?: string;
    /** How a cost is written; US dollars to the cent by default. */
    formatCost?: (amount: number) => string;
    /** The crew's accessible name; the lead's name by default. */
    label?: string;
    className?: string;
};

/**
 * What changes as a person moves about the crew: what is selected, which
 * card is the Tab stop, and what is lit. Each card reads only its own part
 * of it (see `useMemberFlags`), so a move draws again the cards it changes,
 * not every card.
 */
type CrewState = {
    /** The lead's id, for the run it is for: a card of another run reads none of it. */
    runId: unknown;
    /** The selected member's id; null for none, or when the crew shows no selection. */
    selectedId: unknown;
    /** The card that is the crew's one Tab stop. */
    tabStop: unknown;
    /** The lines and cards lit for the handoffs that just arrived. */
    lights: ConnectorLights;
};

type CrewStore = {
    get: () => CrewState;
    set: (state: CrewState) => void;
    subscribe: (listener: () => void) => () => void;
};

function createCrewStore(initial: CrewState): CrewStore {
    let state = initial;
    const listeners = new Set<() => void>();

    return {
        get: () => state,
        set: (next) => {
            if (next !== state) {
                state = next;
                listeners.forEach((listener) => listener());
            }
        },
        subscribe: (listener) => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
    };
}

const TAB_STOP = 1;
const SELECTED = 2;
const LIT_CARD = 4;
const LIT_DROP = 8;
const LIT_STUB = 16;

/** A card's part of the crew's state, as bits, so it draws again only when its own part changes. */
function useMemberFlags(store: CrewStore, id: string, runId: unknown): number {
    const read = () => {
        const state = store.get();

        if (!Object.is(state.runId, runId)) {
            return 0;
        }

        const { tabStop, selectedId, lights } = state;

        return (
            (Object.is(tabStop, id) ? TAB_STOP : 0) |
            (Object.is(selectedId, id) ? SELECTED : 0) |
            (lights.cards.has(id) ? LIT_CARD : 0) |
            (lights.drops.has(id) ? LIT_DROP : 0) |
            (lights.stubs.has(id) ? LIT_STUB : 0)
        );
    };

    return useSyncExternalStore(store.subscribe, read, read);
}

/** The lit stretch of a member's own members' line, when one is lit. */
function useLitBus(store: CrewStore, id: string, runId: unknown): BusSpan | undefined {
    const read = () => {
        const state = store.get();

        return Object.is(state.runId, runId) ? state.lights.buses.get(id) : undefined;
    };

    return useSyncExternalStore(store.subscribe, read, read);
}

/** What does not change as a person moves about the crew: the run, what is drawn, and how to act on it. */
type CrewContextValue = {
    index: RunIndex;
    runId: unknown;
    store: CrewStore;
    drawn: CrewDrawn;
    /** True when the crew shows a selection: the app takes one, or names one. */
    selectable: boolean;
    /** Opens a member's details, selecting it. */
    open: (node: RunNode) => void;
    register: (id: string, element: HTMLElement | null) => (() => void) | undefined;
    takeTabStop: (id: string) => void;
};

const RunCrewContext = createContext<CrewContextValue | null>(null);

function useCrew(): CrewContextValue {
    return useContext(RunCrewContext)!;
}

/** The host's messages on what was sent, by the id of the member they are taken to be for. */
type CrewErrors = {
    answer: { id: unknown; text: string } | null;
    steer: { id: unknown; text: string; sent: CrewSent } | null;
};

const CrewErrorsContext = createContext<CrewErrors>({ answer: null, steer: null });

/**
 * A line's colour: muted-foreground, 3:1 or more against the page in both
 * themes. Each line gives its border a style in its own class list
 * (`border-solid`, and `@max-2xl:border-solid` beside a narrow layout's
 * border), so it draws in a shadow root too (crew-css.test.ts).
 */
const LINE = 'border-muted-foreground';

/** A lit line: the colour lit lines take, pulsing where motion is welcome, and 3:1 or more at the faintest of its pulse. */
const LIT_LINE = 'border-solid border-info-line motion-safe:animate-lit-pulse';

/**
 * The focused card's outline, outside it: 3:1 or more in both themes, solid
 * (so it draws in a shadow root too), and 4px from the card's edge, where a
 * selected card's own outline is; while a selected card has focus, this
 * stands round it.
 */
const FOCUS_OUTLINE =
    '[&:focus-visible>[data-slot=crew-card]]:outline-solid [&:focus-visible>[data-slot=crew-card]]:[outline-width:2px] [&:focus-visible>[data-slot=crew-card]]:outline-offset-4 [&:focus-visible>[data-slot=crew-card]]:outline-foreground';

/*
 | The layout. Wide, the lead stands over its members, who stand side by
 | side under it, each over its own: a line drops from each card to a bar
 | its members hang from. Narrow (the crew's box under 42rem, a container
 | query, so a crew in a side panel lays out as on a phone), every level is
 | indented under the one above, cards fill the width, and the line runs
 | down the left of a member's members, with a branch to each. The same
 | elements draw both: `@max-2xl:` turns one into the other.
 */

/**
 * The lines into a member: the bar on each side it has a member beside it,
 * and the drop to its card. Narrow, the drop is the branch from the line on
 * the left, and the bar after it carries that line on to the next.
 */
function Connectors({ first, last, muted, lit }: { first: boolean; last: boolean; muted: boolean; lit: boolean }) {
    return (
        <>
            {first ? null : <span aria-hidden="true" data-part="bus-left" className={cn('absolute top-0 left-0 w-1/2 border-t border-solid', LINE, '@max-2xl:hidden')} />}
            {last ? null : (
                <span
                    aria-hidden="true"
                    data-part="bus-right"
                    className={cn(
                        'absolute top-0 right-0 left-1/2 border-t border-solid',
                        LINE,
                        '@max-2xl:top-[1.9rem] @max-2xl:right-auto @max-2xl:bottom-0 @max-2xl:left-0 @max-2xl:border-t-0 @max-2xl:border-l @max-2xl:border-solid',
                    )}
                />
            )}
            <span
                aria-hidden="true"
                data-part="drop"
                data-lit={lit || undefined}
                className={cn(
                    'absolute top-0 left-1/2 h-6 border-l border-solid',
                    LINE,
                    '@max-2xl:left-0 @max-2xl:h-[1.9rem] @max-2xl:w-5 @max-2xl:rounded-bl-md @max-2xl:border-b @max-2xl:border-solid',
                    muted && 'border-dashed @max-2xl:border-dashed',
                    lit && LIT_LINE,
                )}
            />
        </>
    );
}

type LitBox = { column: boolean; start: number; length: number; cross: number };

/**
 * The lit stretch of a member's members' bar, measured from where their
 * drops meet it, and from where the member's own line meets it (`center`):
 * across the bar when wide, down the line on the left when narrow. It sits
 * beside the members' list, not in it, and measures again whenever the list
 * or a card in it changes size, as the layout turns from one to the other.
 */
function LitBus({ span }: { span: BusSpan }) {
    const self = useRef<HTMLSpanElement>(null);
    const [box, setBox] = useState<LitBox | null>(null);

    useLayoutEffect(() => {
        const list = self.current?.parentElement?.querySelector<HTMLElement>(':scope > [role="group"]');

        if (!list) {
            return;
        }

        const measure = () => {
            const column = getComputedStyle(list).flexDirection === 'column';
            const items = [...list.children].filter((child): child is HTMLElement => child.getAttribute('role') === 'treeitem');
            const at = (point: BusPoint): number | null => {
                if (point === 'center') {
                    return column ? 0 : list.offsetWidth / 2;
                }

                const child = items.find((item) => item.getAttribute('aria-posinset') === String(point + 1));
                const drop = child?.querySelector<HTMLElement>(':scope > [data-part="drop"]');

                if (!child) {
                    return null;
                }

                return column ? child.offsetTop + (drop ? drop.offsetTop + drop.offsetHeight : 0) : child.offsetLeft + (drop?.offsetLeft ?? 0);
            };
            const [from, to] = [at(span.from), at(span.to)];
            const next = from === null || to === null ? null : { column, start: Math.min(from, to), length: Math.abs(from - to), cross: column ? (items[0]?.offsetLeft ?? 0) : 0 };

            setBox((current) =>
                current !== null && next !== null && current.column === next.column && current.start === next.start && current.length === next.length && current.cross === next.cross
                    ? current
                    : next,
            );
        };
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);

        measure();
        observer?.observe(list);
        [...list.children].forEach((child) => observer?.observe(child));

        return () => observer?.disconnect();
    }, [span.from, span.to]);

    return (
        <span
            ref={self}
            aria-hidden="true"
            data-part="bus-lit"
            data-from={span.from}
            data-to={span.to}
            className={cn('pointer-events-none absolute border-solid', box?.column ? 'border-l-2' : 'top-0 border-t-2', LIT_LINE, box === null && 'hidden')}
            style={
                box === null
                    ? undefined
                    : box.column
                      ? { top: box.start, height: box.length, left: box.cross, marginLeft: -0.5 }
                      : { left: box.start, width: box.length, marginTop: -0.5 }
            }
        />
    );
}

type MemberProps = {
    id: string;
    level: number;
    first: boolean;
    last: boolean;
};

/**
 * A member's card and its own members under it. Memoised: it draws again
 * when the run or what is drawn changes, or when its own part of the
 * crew's state does, never on a tick, as no card shows a time. The function
 * has a name of its own, so the `Member` drawn for each of its members is
 * the memoised one.
 */
const Member = memo(function CrewMember({ id, level, first, last }: MemberProps) {
    const crew = useCrew();
    const errors = useContext(CrewErrorsContext);
    const { register, store, open, drawn, index } = crew;
    const flags = useMemberFlags(store, id, crew.runId);
    const bus = useLitBus(store, id, crew.runId);
    const idBase = useId();
    const ref = useCallback((element: HTMLElement | null) => register(id, element), [register, id]);
    const entry = index.nodes.get(id);
    const node = entry?.node;
    /** A click on the card opens it; one on a button or field in it does not. The same function while the member is, so its card is not drawn again for it. */
    const onClick = useCallback(
        (event: MouseEvent<HTMLDivElement>) => {
            if (node !== undefined && !(event.target as Element).closest('button, a, input, textarea, select')) {
                open(node);
            }
        },
        [open, node],
    );

    if (entry === undefined || node === undefined) {
        return null;
    }

    const shown = entry.children.filter((child) => drawn.drawn.has(child.id));
    const giverId = typeof node.handoff === 'object' && node.handoff !== null ? node.handoff.from : undefined;
    const giverEntry = typeof giverId === 'string' || typeof giverId === 'number' ? index.nodes.get(giverId as string) : undefined;
    const giverName = giverEntry === undefined ? null : nodeName(giverEntry.node);
    const selected = crew.selectable && (flags & SELECTED) !== 0;
    const parent = entry.parent === null ? undefined : index.nodes.get(entry.parent);
    /** The card, or a button of its own, taking focus makes it the Tab stop; a card under it does not. */
    const onFocus = (event: FocusEvent<HTMLLIElement>) => {
        if ((event.target as Element).closest('[role="treeitem"]') === event.currentTarget) {
            crew.takeTabStop(id);
        }
    };

    return (
        <li
            ref={ref}
            role="treeitem"
            tabIndex={flags & TAB_STOP ? 0 : -1}
            onFocus={onFocus}
            data-node-id={String(id)}
            aria-selected={crew.selectable ? selected : undefined}
            aria-level={level}
            aria-posinset={entry.position + 1}
            aria-setsize={parent === undefined ? 1 : parent.children.length}
            aria-expanded={shown.length > 0 ? true : undefined}
            aria-haspopup="dialog"
            aria-label={`${plainText(nodeName(node))}, ${statusLabel(node.status)}`}
            aria-describedby={crewCardDescription(node, giverName, idBase)}
            className={cn(
                'relative flex flex-col items-center outline-none @max-2xl:items-stretch',
                level > 1 && 'px-2 pt-6 @max-2xl:px-0 @max-2xl:pt-2 @max-2xl:pl-5',
                FOCUS_OUTLINE,
            )}
        >
            {level > 1 ? <Connectors first={first} last={last} muted={isMutedMember(node)} lit={(flags & LIT_DROP) !== 0} /> : null}
            <CrewCard
                node={node}
                giverName={giverName}
                idBase={idBase}
                lit={(flags & LIT_CARD) !== 0}
                selected={selected}
                over={drawn.over.get(id) ?? 0}
                nested={drawn.nested.get(id) ?? 0}
                onClick={onClick}
            />
            {errors.answer !== null && Object.is(errors.answer.id, id) ? (
                <div className="w-60 @max-2xl:w-full">
                    <NotTaken title="The answer was not taken" text={errors.answer.text} />
                </div>
            ) : null}
            {errors.steer !== null && Object.is(errors.steer.id, id) ? (
                <div className="w-60 @max-2xl:w-full">
                    <NotTaken title={steerNotTaken(errors.steer.sent)} text={errors.steer.text} />
                </div>
            ) : null}
            {shown.length > 0 ? (
                <>
                    <span
                        aria-hidden="true"
                        data-part="stub"
                        data-lit={flags & LIT_STUB ? true : undefined}
                        className={cn('h-6 border-l border-solid', LINE, '@max-2xl:ml-3 @max-2xl:h-2 @max-2xl:self-start', flags & LIT_STUB && LIT_LINE)}
                    />
                    <div data-part="branches" className="relative @max-2xl:ml-3">
                        {bus ? <LitBus span={bus} /> : null}
                        <ul role="group" className="flex items-start @max-2xl:flex-col @max-2xl:items-stretch">
                            {shown.map((child, place) => (
                                <Member key={child.id} id={child.id} level={level + 1} first={place === 0} last={place === shown.length - 1} />
                            ))}
                        </ul>
                    </div>
                </>
            ) : null}
        </li>
    );
});

const COUNTED: { status: RunStatus; text: (count: number) => string }[] = [
    { status: 'running', text: (count) => `${count} running` },
    { status: 'needs-person', text: (count) => `${count} ${count === 1 ? 'needs' : 'need'} you` },
    { status: 'failed', text: (count) => `${count} failed` },
];

/** The counts a screen reader hears when they change: those the bar shows by status. */
function countsSaid(counts: CrewCounts): string {
    return `Now ${COUNTED.map(({ status, text }) => text(counts[status])).join(', ')}.`;
}

/**
 * The bar over the crew: how many members it has, the lead among them, and
 * how many are running, need a person and have failed, then the crew's cost
 * and tokens when it has them. Not a live region: the crew's announcer says
 * what changed, gathered for a second, and nothing of the data it starts
 * with (see `useAnnouncer`).
 */
const Summary = memo(function CrewSummary({ counts, cost, tokens, formatCost }: { counts: CrewCounts; cost: number | null; tokens: number | null; formatCost: (amount: number) => string }) {
    const usage = [cost !== null ? formatCost(cost) : null, tokens !== null ? `${formatTokens(tokens)} tokens` : null].filter((part): part is string => part !== null);

    return (
        <div data-slot="run-crew-summary" className="flex flex-wrap items-center gap-2 text-sm">
            <span data-count="total" className="mr-1 font-medium">
                {counts.total} in the crew
            </span>
            {COUNTED.map(({ status, text }) => {
                const count = counts[status];
                const Icon = statusIcon(status);

                return (
                    <Badge
                        key={status}
                        data-count={status}
                        variant={count > 0 ? statusBadgeVariant(status) : 'outline'}
                        className={cn('border-solid', count === 0 && 'text-muted-foreground')}
                    >
                        <Icon aria-hidden="true" />
                        {text(count)}
                    </Badge>
                );
            })}
            {usage.length > 0 ? (
                <span data-count="usage" className="ml-auto text-xs tabular-nums text-muted-foreground">
                    {usage.join(' · ')}
                </span>
            ) : null}
        </div>
    );
});

/** How long the crew gathers what to tell a screen reader before it tells it, as ./lanes and ./run-timeline do. */
export const TELL_MS = 1_000;

/** How many handoffs a screen reader hears at once, and how long each may be; the rest are counted. */
const ANNOUNCED = 3;
const ANNOUNCED_LENGTH = 200;

/** What a screen reader hears of the handoffs just given to `ids`: who handed what to whom, the first three, then how many more. */
function handoffsSaid(index: RunIndex, ids: readonly string[]): string[] {
    const said = ids.flatMap((id) => {
        const node = index.nodes.get(id)?.node;

        if (node === undefined) {
            return [];
        }

        const handoff = typeof node.handoff === 'object' && node.handoff !== null ? node.handoff : null;
        const from = handoff?.from;
        const giver = typeof from === 'string' || typeof from === 'number' ? index.nodes.get(from as string) : undefined;
        const text = dataText(handoff?.text);

        return [cutText(plainText(`Handoff ${giver ? `from ${nodeName(giver.node)} ` : ''}to ${nodeName(node)}${text ? `: ${text}` : ''}.`), ANNOUNCED_LENGTH)];
    });
    const more = said.length - ANNOUNCED;

    return [...said.slice(0, ANNOUNCED), ...(more > 0 ? [`And ${more} more.`] : [])];
}

/**
 * The crew's live region, polite: what arrived, what the person sent, and
 * how the counts moved, gathered for `TELL_MS` and told together, so an
 * update that brings many at once is one announcement. The first data of a
 * run that holds anything (a member under the lead) is told nothing of: a
 * crew drawn empty while it loads is not news when it fills, nor is
 * another run. A count is told only when it changes after that, and a
 * crew drawn with no members for a while, as it reloads, is no change. The
 * same words told again are heard again.
 */
function useAnnouncer(index: RunIndex, runId: unknown, arrivals: readonly string[], counts: CrewCounts): { told: string; say: (sentence: string) => void } {
    const [told, setTold] = useState('');
    const pending = useRef<{ runId: unknown; arrivals: string[]; said: string[]; counts: string | null; timer?: ReturnType<typeof setTimeout> }>({
        runId,
        arrivals: [],
        said: [],
        counts: null,
    });
    const seen = useRef<{ runId: unknown; key: string; held: boolean } | null>(null);
    const latest = useRef(index);

    useLayoutEffect(() => {
        latest.current = index;
    });

    const flush = useCallback(() => {
        const gathered = pending.current;
        const text = [...handoffsSaid(latest.current, gathered.arrivals), ...gathered.said, ...(gathered.counts === null ? [] : [gathered.counts])].join(' ');

        pending.current = { runId: gathered.runId, arrivals: [], said: [], counts: null };

        /* The same words again change the region by a no-break space, so a screen reader hears them again. */
        if (text !== '') {
            setTold((was) => (was === text ? `${text}\u00a0` : text));
        }
    }, []);
    const queue = useCallback(() => {
        if (pending.current.timer === undefined) {
            pending.current.timer = setTimeout(flush, TELL_MS);
        }
    }, [flush]);

    /* Another run: nothing gathered for the last is told. */
    useLayoutEffect(() => {
        if (!Object.is(pending.current.runId, runId)) {
            clearTimeout(pending.current.timer);
            pending.current = { runId, arrivals: [], said: [], counts: null };
            setTold('');
        }
    }, [runId]);

    useEffect(() => {
        if (arrivals.length === 0) {
            return;
        }

        const gathered = pending.current;

        gathered.arrivals = [...gathered.arrivals.filter((id) => !arrivals.includes(id)), ...arrivals];
        queue();
    }, [arrivals, queue]);

    useEffect(() => {
        const key = COUNTED.map(({ status }) => counts[status]).join(',');
        const held = index.nodes.size > 1;
        const before = seen.current;

        /* Drawn with no members again, as it reloads: the same members back are no news, and a count changed across it is. */
        if (!held && before !== null && Object.is(before.runId, runId) && before.held) {
            return;
        }

        seen.current = { runId, key, held: held || (before !== null && Object.is(before.runId, runId) && before.held) };

        if (before === null || !Object.is(before.runId, runId) || !before.held || before.key === key) {
            return;
        }

        pending.current.counts = countsSaid(counts);
        queue();
    }, [index, runId, counts, queue]);

    useEffect(() => () => clearTimeout(pending.current.timer), []);

    const say = useCallback(
        (sentence: string) => {
            pending.current.said.push(sentence);
            queue();
        },
        [queue],
    );

    return { told, say };
}

/** The members drawn, in reading order: depth first from the lead. */
function readingOrder(index: RunIndex, drawn: CrewDrawn, root: string): string[] {
    const order: string[] = [];
    const stack = [root];

    while (stack.length > 0) {
        const id = stack.pop()!;

        order.push(id);

        const { children } = index.nodes.get(id)!;

        for (let i = children.length - 1; i >= 0; i -= 1) {
            if (drawn.drawn.has(children[i].id)) {
                stack.push(children[i].id);
            }
        }
    }

    return order;
}

/** What the crew remembers of the run it draws, afresh for a run with another lead. */
type View = {
    runId: unknown;
    /** How many cards it draws at most: `CARD_BUDGET`, and as many more for each "Show more". */
    limit: number;
    /** The card last opened, when the app does not hold the selection. */
    ownSelectedId: unknown;
    /** The card last focused. */
    focusedId: unknown;
    /** The member whose details are open, or null. */
    detailsId: unknown;
};

const freshView = (runId: unknown): View => ({ runId, limit: CARD_BUDGET, ownSelectedId: null, focusedId: null, detailsId: null });

const subscribeToNothing = () => () => undefined;

/** What a crew draws for a run that is not there: no lead, so no members. One object, so nothing indexes again. */
const NO_RUN = {} as RunNode;

/** What an answer's turn follows (see `useTurns`): the question a member asks, while it asks one. */
const askGroup = (node: RunNode): string | null => (node.status === 'needs-person' ? JSON.stringify(['asks', dataText(node.reason)]) : null);

/** The host's message on a latch, by the id of the member it is taken to be for, and what was sent there. */
function failureOf(latch: Pick<ActionLatch<unknown>, 'failure'>): { id: unknown; text: string; sent: CrewSent } | null {
    if (latch.failure === null) {
        return null;
    }

    const { id, sent } = targetParts(latch.failure.target);

    return { id, sent, text: latch.failure.text };
}

/** What the live region says of a send. */
const SENT: Record<Exclude<CrewSent, 'answer'> | RunAnswer, string> = {
    approve: 'Approve',
    reject: 'Reject',
    stop: 'Stop',
    retry: 'Retry',
    message: 'Message',
};

/**
 * A crew: its lead at the top, the members it leads side by side under it,
 * each over its own, joined by lines. Each card shows a member's name, its
 * caption (a model, a role), its status, what it is doing now, how full its
 * context is, and on a tray under it, its tools and the last handoff it was
 * given. When a member is handed work, the lines from the member that gave
 * it light up to its card. A bar over the crew counts it, and what is
 * running, needs a person and has failed. Opening a card (a click, Enter or
 * Space) opens its details: its time, reason, usage, every tool and its
 * last handoff, with Approve and Reject, Stop, Retry and Message when the
 * app passes `onAnswer` and `onSteer`. In a box under 42rem wide, each
 * level is indented under the one above, and cards fill the width.
 *
 * Ids are meant to be unique: each id is its first member's, depth first,
 * and a later member with the same id is left out, with those under it, and
 * named in a warning in development. A run with another lead (another root
 * id) is another run, drawn afresh.
 */
export function RunCrew({
    run: given,
    onSelect,
    selectedId,
    onAnswer,
    answerError,
    onSteer,
    steerError,
    now: clock,
    timeZone,
    formatCost = formatDollars,
    label,
    className,
}: RunCrewProps) {
    /* A run passed as null or undefined (JSON while it loads) is a crew with no members. */
    const run = given ?? NO_RUN;
    const index = useMemo(() => indexRun(run), [run]);
    const rootEntry = index.nodes.get(run.id);
    const runId: unknown = rootEntry?.node.id ?? null;
    const now = useNow(rootEntry !== undefined && rootEntry.span.start !== null && rootEntry.span.live, clock);
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const zone = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    const arrivals = useHandoffArrivals(run);
    const lights = useMemo(() => lightHandoffs(index, arrivals), [index, arrivals]);
    const counts = useMemo(() => crewCounts(index), [index]);
    const { told, say } = useAnnouncer(index, runId, arrivals, counts);
    const [stored, setView] = useState(() => freshView(runId));
    let view = stored;

    if (!Object.is(view.runId, runId)) {
        view = freshView(runId);
        setView(view);
    }

    const drawn = useMemo(() => crewDrawn(index, view.limit), [index, view.limit]);
    const warned = useRef('');

    /*
     | A development warning, once for each set of ids given twice: it names
     | the first 20, its controls written as escapes, and counts the rest. A
     | production build does none of this work.
     */
    useEffect(() => {
        if (index.duplicates.length === 0 || !isDevelopment()) {
            return;
        }

        const ids = [...new Set(index.duplicates)];
        const key = JSON.stringify(ids);

        if (key === warned.current) {
            return;
        }

        warned.current = key;
        console.warn(
            `RunCrew: ${nameIds(ids)} ${ids.length === 1 ? 'is an id' : 'are ids'} of more than one member. Each id keeps its first member, depth first; the later ones are left out, with those under them.`,
        );
    }, [index]);

    /* The cards by id, and each card's id by its element, for the keyboard. */
    const items = useRef(new Map<unknown, HTMLElement>());
    const ids = useRef(new WeakMap<Element, string>());
    const register = useCallback((id: string, element: HTMLElement | null) => {
        if (element === null) {
            return undefined;
        }

        items.current.set(id, element);
        ids.current.set(element, id);

        return () => {
            if (items.current.get(id) === element) {
                items.current.delete(id);
            }
        };
    }, []);
    const focus = useCallback((id: unknown) => {
        if (id !== undefined && id !== null) {
            items.current.get(id)?.focus();
        }
    }, []);

    const latest = useRef({ onSelect, onAnswer, onSteer });

    useLayoutEffect(() => {
        latest.current = { onSelect, onAnswer, onSteer };
    });

    const frame = useRef<HTMLDivElement>(null);
    const settle = useSettleLayout(frame);
    const [container, setContainer] = useState<ShadowRoot | undefined>(undefined);
    const open = useCallback((node: RunNode) => {
        const root = frame.current?.getRootNode();

        setContainer(typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : undefined);
        setView((current) => ({ ...current, ownSelectedId: node.id, focusedId: node.id, detailsId: node.id }));
        latest.current.onSelect?.(node);
    }, []);
    const close = useCallback(() => setView((current) => ({ ...current, detailsId: null })), []);
    const takeTabStop = useCallback((id: string) => setView((current) => (Object.is(current.focusedId, id) ? current : { ...current, focusedId: id })), []);

    /*
     | What was sent, held here by target (see `crewTarget`), not in the
     | buttons, so the buttons of details opened again still wait on what
     | they sent, until the host passes a new error, the member moves on, or
     | another run comes. A host's message is text: anything else, such as
     | an `Error`, is no message.
     */
    const answerSaid = dataText(answerError) || null;
    const steerSaid = dataText(steerError) || null;
    const answers = useActionLatch<RunAnswer>(answerSaid, runId);
    const steers = useActionLatch<CrewSent>(steerSaid, runId);
    const { turnOf, note } = useTurns(index, runId);
    /* An answer's turns: a gate answered that runs and asks again, or asks another question, takes an answer again. */
    const { turnOf: askTurnOf, note: noteAsk } = useTurns(index, runId, { groupOf: askGroup });
    /* Each Stop and each message is a target of its own, as neither is held: the latch only says which member a message is for. */
    const presses = useRef(0);
    /* The text of each message sent, by its target, to put back in the field when the host did not take it. */
    const messages = useRef(new Map<string, string>());

    useEffect(() => {
        messages.current.clear();
        presses.current = 0;
    }, [runId]);

    const answer = useCallback(
        (node: RunNode, given: RunAnswer) => {
            if (answers.send(crewTarget(node, 'answer', noteAsk(node)), given, () => latest.current.onAnswer?.(node, given))) {
                setView((current) => ({ ...current, detailsId: null }));
                say(`${SENT[given]} sent to ${plainText(nodeName(node))}.`);
            }
        },
        [answers, noteAsk, say],
    );
    const steer = useCallback(
        (node: RunNode, given: RunSteer) => {
            const sent = given.type;
            const turn = sent === 'retry' ? note(node) : (presses.current += 1);
            const target = crewTarget(node, sent, turn);

            if (sent === 'message') {
                messages.current.set(target, given.text);
            }

            if (steers.send(target, sent, () => latest.current.onSteer?.(node, given))) {
                setView((current) => ({ ...current, detailsId: null }));
                say(`${SENT[sent]} sent to ${plainText(nodeName(node))}.`);
            }
        },
        [steers, note, say],
    );

    /* The same objects while the latches' failures are, so a send or an error draws the cards again, and nothing else does. */
    const answerFailure = useMemo(() => failureOf({ failure: answers.failure }), [answers.failure]);
    const steerFailure = useMemo(() => failureOf({ failure: steers.failure }), [steers.failure]);
    const errors = useMemo<CrewErrors>(() => ({ answer: answerFailure, steer: steerFailure }), [answerFailure, steerFailure]);

    /* "Show more": the next budget's cards, focus going to the first of them once drawn. */
    const focusOnceDrawn = useRef<number | null>(null);
    const showMore = () => {
        const more = Math.min(CARD_BUDGET, drawn.more);

        focusOnceDrawn.current = drawn.order.length;
        setView((current) => ({ ...current, limit: current.limit + CARD_BUDGET }));
        say(`${more.toLocaleString('en-US')} more drawn.`);
    };

    useLayoutEffect(() => {
        const at = focusOnceDrawn.current;

        if (at !== null && at < drawn.order.length) {
            focusOnceDrawn.current = null;
            focus(drawn.order[at]);
        }
    });

    const selectable = onSelect !== undefined || selectedId !== undefined;
    const appSelectedId = selectedId !== undefined ? selectedId : view.ownSelectedId;
    const wanted = view.focusedId ?? appSelectedId ?? runId;
    const tabStop = drawn.drawn.has(wanted as string) ? wanted : runId;
    const state = useMemo<CrewState>(
        () => ({ runId, selectedId: selectable ? appSelectedId : null, tabStop, lights }),
        [runId, selectable, appSelectedId, tabStop, lights],
    );
    const [store] = useState(() => createCrewStore(state));

    useLayoutEffect(() => store.set(state), [store, state]);

    const context = useMemo<CrewContextValue>(
        () => ({ index, runId, store, drawn, selectable, open, register, takeTabStop }),
        [index, runId, store, drawn, selectable, open, register, takeTabStop],
    );

    /** The crew's keys, on a card only: a key pressed on anything in it is that thing's. */
    const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
        const target = event.target as HTMLElement;
        const id = target.getAttribute('role') === 'treeitem' ? ids.current.get(target) : undefined;
        const entry = id === undefined ? undefined : index.nodes.get(id);

        if (id === undefined || entry === undefined || rootEntry === undefined) {
            return;
        }

        const order = () => readingOrder(index, drawn, rootEntry.node.id);

        switch (event.key) {
            case 'ArrowDown': {
                const shown = order();

                focus(shown[shown.indexOf(id) + 1]);
                break;
            }
            case 'ArrowUp': {
                const shown = order();

                focus(shown[shown.indexOf(id) - 1]);
                break;
            }
            case 'ArrowRight':
                focus(entry.children.find((child) => drawn.drawn.has(child.id))?.id);
                break;
            case 'ArrowLeft':
                focus(entry.parent ?? undefined);
                break;
            case 'Home':
                focus(rootEntry.node.id);
                break;
            case 'End': {
                const shown = order();

                focus(shown[shown.length - 1]);
                break;
            }
            case 'Enter':
            case ' ':
                /* A key held down repeats: it opens the details once, not again as they close. */
                if (!event.repeat) {
                    open(entry.node);
                }
                break;
            default:
                return;
        }

        event.preventDefault();
    };

    const details = view.detailsId === null ? undefined : index.nodes.get(view.detailsId as string);
    const detailsGiver = (() => {
        const from = details && typeof details.node.handoff === 'object' && details.node.handoff !== null ? details.node.handoff.from : undefined;
        const giver = typeof from === 'string' || typeof from === 'number' ? index.nodes.get(from as string) : undefined;

        return giver === undefined ? null : nodeName(giver.node);
    })();
    const handBack = useCallback(() => {
        const id = view.detailsId;

        focus(id !== null && drawn.drawn.has(id as string) ? id : tabStop);
    }, [view.detailsId, drawn, tabStop, focus]);
    /* A message the host did not take, back in the field of the member it was for. */
    const draftFor = (node: RunNode): string => {
        if (steerFailure === null || steerFailure.sent !== 'message' || !Object.is(steerFailure.id, node.id)) {
            return '';
        }

        return messages.current.get(steers.failure!.target) ?? '';
    };

    /* A message on nothing sent in this run, or on a card not drawn, shows over the crew. */
    const unplaced = (text: string | null, placed: { id: unknown } | null) => (text && (placed === null || !drawn.drawn.has(placed.id as string)) ? text : null);
    const answerUnplaced = unplaced(answerSaid, answerFailure);
    const steerUnplaced = unplaced(steerSaid, steerFailure);
    const totals = rootEntry?.totals ?? { cost: null, tokens: null };
    const titleZone = zone ?? (hydrated ? undefined : 'UTC');

    return (
        <RunCrewContext.Provider value={context}>
            <CrewErrorsContext.Provider value={errors}>
                <SettleLayoutContext.Provider value={settle.layout}>
                    <CrewNowContext.Provider value={now}>
                        <div
                            ref={frame}
                            data-slot="run-crew"
                            className={cn('@container flex min-w-0 flex-col gap-3', className)}
                            onPointerEnter={settle.onPointerEnter}
                            onPointerLeave={settle.onPointerLeave}
                        >
                            <Summary counts={counts} cost={totals.cost} tokens={totals.tokens} formatCost={formatCost} />
                            {answerUnplaced ? <NotTaken title="The answer was not taken" text={answerUnplaced} /> : null}
                            {steerUnplaced ? (
                                <NotTaken title={steerNotTaken(steerFailure?.sent ?? 'retry')} text={steerUnplaced} />
                            ) : null}
                            <div data-slot="run-crew-scroller" className="overflow-x-auto pb-2">
                                {rootEntry !== undefined ? (
                                    <ul
                                        role="tree"
                                        aria-label={plainText(label ?? nodeName(run))}
                                        onKeyDown={onKeyDown}
                                        className="flex w-max min-w-full justify-center p-2 @max-2xl:w-full @max-2xl:flex-col"
                                    >
                                        <Member id={rootEntry.node.id} level={1} first last />
                                    </ul>
                                ) : null}
                                {rootEntry === undefined || rootEntry.children.length === 0 ? (
                                    <p className="mt-3 text-center text-sm text-muted-foreground @max-2xl:text-left">No members yet.</p>
                                ) : null}
                            </div>
                            {drawn.more > 0 ? (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    data-part="show-more"
                                    className={cn('self-center border-solid', BUTTON_FOCUS)}
                                    onClick={showMore}
                                >
                                    <ChevronsDownIcon aria-hidden="true" />
                                    Show {Math.min(CARD_BUDGET, drawn.more).toLocaleString('en-US')} more of {drawn.more.toLocaleString('en-US')} not drawn
                                </Button>
                            ) : null}
                            <p data-slot="run-crew-announcer" aria-live="polite" className="sr-only">
                                {told}
                            </p>
                        </div>
                        {details !== undefined ? (
                            <CrewDetails
                                key={JSON.stringify([runId, details.node.id])}
                                entry={details}
                                giverName={detailsGiver}
                                container={container}
                                onClose={close}
                                handBack={handBack}
                                onAnswer={onAnswer ? answer : undefined}
                                onSteer={onSteer ? steer : undefined}
                                sentAnswer={answers.pending(crewTarget(details.node, 'answer', askTurnOf(details.node)))}
                                retrying={steers.pending(crewTarget(details.node, 'retry', turnOf(details.node))) !== null}
                                failures={steers.count}
                                place={runId}
                                answerError={answerFailure !== null && Object.is(answerFailure.id, details.node.id) ? answerFailure.text : null}
                                steerError={steerFailure !== null && Object.is(steerFailure.id, details.node.id) ? { text: steerFailure.text, sent: steerFailure.sent } : null}
                                draft={draftFor(details.node)}
                                formatCost={formatCost}
                                timeZone={titleZone}
                            />
                        ) : null}
                    </CrewNowContext.Provider>
                </SettleLayoutContext.Provider>
            </CrewErrorsContext.Provider>
        </RunCrewContext.Provider>
    );
}
