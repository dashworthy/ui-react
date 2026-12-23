import {
    BotIcon,
    CircleHelpIcon,
    EllipsisIcon,
    ExternalLinkIcon,
    TerminalIcon,
    UserIcon,
    XIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
    createContext,
    memo,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import { useActionLatch } from '../../lib/runs/action-latch';
import type { ActionLatch } from '../../lib/runs/action-latch';
import { formatClockTime, formatDuration, resolveTimeZone } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import {
    cleanMessages,
    cleanParticipants,
    columnFinder,
    describeMessage,
    duplicateWarning,
    firstMessages,
    frameLayout,
    orderMessages,
    sequenceColumns,
    sequenceStart,
    unknownKindName,
} from '../../lib/runs/sequence';
import type { FramePiece as FramePieceData, FrameRow, SequenceColumn } from '../../lib/runs/sequence';
import { SettleLayoutContext, useSettledClick, useSettleLayout } from '../../lib/runs/settled-click';
import { isEnded, isLive, RunStatusBadge } from '../../lib/runs/status';
import { dataText, isolate, nodeName, plainText } from '../../lib/runs/text';
import { isDevelopment } from '../../lib/runs/warnings';
import { toMs } from '../../lib/runs/time';
import type {
    RunAnswer,
    RunMoment,
    RunNode,
    RunSequence,
    RunStatus,
    RunSteer,
    SequenceFrame,
    SequenceMessage,
    SequenceParticipantKind,
} from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';
import { Button } from '../button';
import { AnswerButtons, BUTTON_FOCUS, NotTaken, SteerButtons, useHandBackFocus } from './run-tree-reason';

export type SequenceDiagramProps = {
    /** The participants, a column each, and the messages between them, a row each. */
    sequence: RunSequence;
    /**
     * Called with a message when the person selects its row, by a click, or
     * with Enter or Space on its select button. Without it, rows are not
     * selectable.
     */
    onSelect?: (message: SequenceMessage) => void;
    /**
     * The selected message's id, for an app that holds the selection (null
     * for none). Without it, the diagram remembers the last row selected.
     */
    selectedId?: string | null;
    /** The diagram's accessible name; `Sequence` by default. */
    label?: string;
    /**
     * Now, for live times: the app's clock (its server's time, or a fixed
     * moment). Without one the diagram ticks on the viewer's clock, each
     * second while a message is live, and a live message shows no length on
     * a server or until the page has hydrated.
     */
    now?: RunMoment | null;
    /**
     * The run's id. Another id is another run: the buttons that answer or
     * steer wait half a second again, and nothing sent is still waited on.
     */
    id?: string;
    /**
     * Answers a message waiting on a person. Approve and Reject show on its
     * row only when this is given. A message takes one answer: after a
     * press its buttons say what is being sent, and take no other until the
     * app passes a new `answerError`, or the message moves on (its status
     * changes), or another run comes.
     */
    onAnswer?: (message: SequenceMessage, answer: RunAnswer) => void;
    /**
     * Why the last answer sent was not taken: the host's message. It shows
     * in an alert on the message whose answer it was, or over the diagram
     * when nothing was sent in this run or that message is not drawn, and a
     * value set or changed after a press lets that message take an answer
     * again.
     */
    answerError?: string | null;
    /**
     * Steers a message: Stop on a live one, Retry on a failed or stopped one.
     * The buttons show only when this is given. Each takes one press: after
     * it, Retry says "Retrying…", and neither sends again until the app
     * passes a new `steerError`, or the message moves on, or another run
     * comes.
     */
    onSteer?: (message: SequenceMessage, steer: RunSteer) => void;
    /**
     * Why the last Stop or Retry was not taken: the host's message. It shows
     * as `answerError` does, and a value set or changed after a press lets
     * Stop and Retry take a press again.
     */
    steerError?: string | null;
    /**
     * The IANA zone the time of day on a row's hover is shown in; the
     * viewer's own by default, which is UTC on a server and until the page
     * has hydrated.
     */
    timeZone?: string;
    className?: string;
};

/** The gutter of times, and the narrowest a participant's column gets, in rem. */
const GUTTER_REM = 4.5;
const COLUMN_REM = 10;
/** The room a frame's tab takes above the row it opens on, and its bottom below the row it closes on, in rem. */
const TAB_REM = 1.5;
const FOOT_REM = 0.5;
/** How far a frame sits in from the column's edge, and each frame inside another further in, in rem. */
const FRAME_INSET_REM = 0.25;
const FRAME_STEP_REM = 0.375;
/** The most rows drawn at first, and how many more each "Show more" draws. */
const ROW_BATCH = 2_000;

/*
 | Maps, not objects: a kind or a status comes from a host's data, and one
 | named `__proto__` or `constructor` must find nothing, not a key of
 | Object's own. Each lookup has a plain look for what it does not know (a
 | newer server's kind or status), as the run tree draws an unknown status.
 */
const KINDS: ReadonlyMap<string, { icon: LucideIcon; text: string }> = new Map<
    SequenceParticipantKind,
    { icon: LucideIcon; text: string }
>([
    ['person', { icon: UserIcon, text: 'a person' }],
    ['worker', { icon: BotIcon, text: 'a worker' }],
    ['tool', { icon: TerminalIcon, text: 'a tool' }],
    ['external', { icon: ExternalLinkIcon, text: 'outside the run' }],
]);

/** A participant of a kind the library does not know: a neutral icon, and its kind's own name. */
const kindOf = (kind: string) => KINDS.get(kind) ?? { icon: CircleHelpIcon, text: unknownKindName(kind) };

/** The diagram's own columns: Unknown, for ids the run does not list, and "N more", for the columns past the 23rd. */
const ROLES: ReadonlyMap<string, { icon: LucideIcon; text: string }> = new Map([
    ['unknown', { icon: CircleHelpIcon, text: 'outside the run' }],
    ['more', { icon: EllipsisIcon, text: 'participants in one column' }],
]);

const FRAME_TABS: ReadonlyMap<string, string> = new Map<SequenceFrame['kind'], string>([
    ['parallel', 'par'],
    ['loop', 'loop'],
    ['retry', 'retry'],
]);

/*
 | A message waiting on a person is amber. The theme's warning amber is 2:1
 | on a light page, under the 3:1 a line needs, and no token is darker, so
 | the line is the warning mixed 70% with the foreground: still amber, about
 | 4.2:1 on a light page and 9:1 on a dark one.
 */
const NEEDS_PERSON =
    'border-[color-mix(in_oklab,var(--warning)_70%,var(--foreground))] text-[color-mix(in_oklab,var(--warning)_70%,var(--foreground))]';

/**
 * The colour of a message's line and its arrowhead, by status, each 3:1 or
 * more against the page in both themes. Whole class names, so Tailwind
 * finds them.
 */
const LINES: ReadonlyMap<string, string> = new Map<RunStatus, string>([
    ['done', 'border-foreground/60 text-foreground/60'],
    /* The info colour for a line on the background, as the run tree's lit lines. */
    ['running', 'border-info-line text-info-line'],
    ['needs-person', NEEDS_PERSON],
    ['waiting', 'border-muted-foreground text-muted-foreground'],
    /* The destructive colour for text and lines: the destructive fill is under 3:1 on a dark page. */
    ['failed', 'border-destructive-foreground text-destructive-foreground'],
    ['stopped', 'border-muted-foreground text-muted-foreground'],
    ['not-started', 'border-muted-foreground text-muted-foreground'],
]);

/** A status's line colour: a muted one for a status the library does not know. */
const lineOf = (status: RunStatus) => LINES.get(status) ?? 'border-muted-foreground text-muted-foreground';

/**
 * A focused row or region's outline, as the run tree draws its own: the
 * foreground's colour, 3:1 or more in both themes. A row's is inside it, so
 * the scrolling box does not clip it and the row below does not cover it,
 * and 4px in, clear of the selected row's outline outside it. Tailwind's
 * `outline-none` sets no style, so the focused one sets its own.
 */
const FOCUS_OUTLINE = 'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-foreground';

/*
 | A host may hold the diagram in a shadow root, which never sets the
 | `--tw-*` variables that `ring-*`, `shadow-*` and one-axis translates
 | read, and where a border with no style draws nothing. As #26 does in its
 | own files, each border here has a style, and these set their own value.
 */
/** The selected row's mark (#26's C4): a solid outline of the primary colour, outside the row, apart from the focus outline inside it. */
const SELECTED_OUTLINE = 'outline-solid [outline-width:2px] outline-primary';
/** A participant head's shadow, as Tailwind's `shadow-xs` draws it, and as the run tree's cards draw theirs. */
const HEAD_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';
const ROW_OUTLINE = `${FOCUS_OUTLINE} focus-visible:-outline-offset-4`;

/** Nothing to subscribe to: a value that changes only from server to browser. */
const subscribeToNothing = () => () => undefined;

/** A percentage written as briefly as it reads: `25%`, `16.6667%`. */
const percent = (value: number) => `${Number(value.toFixed(4))}%`;

/** A count as it reads in en-US, `19,992`, whatever the viewer's locale, so a server and a browser write it alike. */
const count = (value: number) => value.toLocaleString('en-US');

const columnsTemplate = (columns: number) => `${GUTTER_REM}rem repeat(${columns}, minmax(${COLUMN_REM}rem, 1fr))`;

const NO_FRAMES: FrameRow = { pieces: [], opening: 0, closing: 0, more: 0 };

/**
 * A participant's column head. Its name, caption and description are the
 * host's text: each is isolated where it is shown, so a bidirectional
 * control in one does not reorder the words after it, and left out of its
 * title and what a screen reader hears. The head is positioned, so its
 * screen-reader text stays in the scrolling box and never widens the page.
 */
function ParticipantHead({ column, index }: { column: SequenceColumn; index: number }) {
    const { participant, implicit, role } = column;
    const { icon: Icon, text } = (role && ROLES.get(role)) || kindOf(participant.kind);
    const name = nodeName(participant);
    const caption = dataText(participant.caption);
    const description = plainText(participant.description);
    const spoken = plainText([name, text, caption].filter(Boolean).join(', '));
    const others = (column.holds ?? 0) - (column.names?.length ?? 0);
    /*
     | Its title joins the host's text with the diagram's own words: each part
     | of the host's is set apart (U+2068 … U+2069), so a right-to-left name
     | does not move what follows it. A screen reader's words take none.
     */
    const title =
        role === 'more' && column.names
            ? `${plainText(name)}\n${column.names.map(isolate).join(', ')}${others > 0 ? `, and ${count(others)} others` : ''}`
            : description
              ? `${isolate(plainText(name))}\n${isolate(description)}`
              : plainText(name);

    return (
        <li
            data-participant-id={role ? '' : participant.id}
            data-role={role}
            data-implicit={implicit || undefined}
            style={{ gridColumn: String(index + 2) }}
            className="relative flex min-w-0 flex-col items-center px-2"
        >
            <div
                aria-hidden="true"
                title={title}
                className={cn(
                    'flex w-full max-w-44 min-w-0 items-center gap-2 rounded-lg border border-solid bg-card px-2.5 py-1.5 text-card-foreground',
                    HEAD_SHADOW,
                    implicit && 'border-dashed',
                )}
            >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                        <Isolated>{name}</Isolated>
                    </div>
                    {caption ? (
                        <div className="truncate text-xs text-muted-foreground">
                            <Isolated>{caption}</Isolated>
                        </div>
                    ) : null}
                </div>
            </div>
            <span aria-hidden="true" className="h-3 border-l border-dashed border-border" />
            <span className="sr-only">
                {description ? `${spoken}: ${description}` : spoken}
            </span>
        </li>
    );
}

/** A small filled triangle pointing along the line, at the receiver's end. */
function Arrowhead({ direction, className }: { direction: 'left' | 'right'; className?: string }) {
    return (
        <svg
            data-part="arrowhead"
            data-direction={direction}
            viewBox="0 0 8 8"
            className={cn(
                'absolute top-1/2 size-2 [translate:0_-50%] fill-current',
                direction === 'right' ? '-right-0.5' : '-left-0.5 rotate-180',
                className,
            )}
        >
            <path d="M0 0 L8 4 L0 8 Z" />
        </svg>
    );
}

/** Where a failed message would have arrived: a cross in place of its arrowhead. */
function Cross({ side, className }: { side: 'left' | 'right'; className?: string }) {
    return (
        <XIcon
            data-part="cross"
            strokeWidth={3}
            className={cn('absolute top-1/2 size-3.5 [translate:0_-50%]', side === 'right' ? '-right-1.5' : '-left-1.5', className)}
        />
    );
}

/**
 * One piece of a frame: its sides on every row it holds, its top and tab on
 * the first, its bottom on the last. Only the tab takes the pointer, so its
 * title shows the whole label on hover; the row's words say it too.
 */
function FramePiece({ piece }: { piece: FramePieceData }) {
    const { run, opens, closes, top, bottom } = piece;
    const inset = `${FRAME_INSET_REM + run.depth * FRAME_STEP_REM}rem`;
    const style: CSSProperties = {
        gridColumn: `${run.fromColumn + 2} / ${run.toColumn + 3}`,
        gridRow: '1 / -1',
        marginLeft: inset,
        marginRight: inset,
        marginTop: opens ? `${top * TAB_REM}rem` : '0rem',
        marginBottom: closes ? `${bottom * FOOT_REM}rem` : '0rem',
    };
    const known = FRAME_TABS.get(run.frame.kind);
    const kind = known ?? unknownKindName(run.frame.kind);
    const label = dataText(run.frame.label);
    /* The title sets the host's text apart (U+2068 … U+2069): a kind the library does not know is the host's too. */
    const title = label ? `${known ?? isolate(kind)} · ${isolate(plainText(label))}` : kind;

    return (
        <span
            aria-hidden="true"
            data-part="frame"
            data-frame-id={run.frame.id}
            data-kind={run.frame.kind}
            data-depth={run.depth}
            data-opens={opens || undefined}
            data-closes={closes || undefined}
            style={style}
            className={cn(
                'pointer-events-none relative border-x border-solid border-muted-foreground',
                opens && 'rounded-t-md border-t',
                closes && 'rounded-b-md border-b',
            )}
        >
            {opens ? (
                <span
                    data-part="frame-tab"
                    title={title}
                    className="pointer-events-auto absolute top-0 left-0 max-w-full truncate rounded-tl-md rounded-br-md border-r border-b border-solid border-muted-foreground bg-muted px-1.5 text-[0.6875rem] leading-5 font-medium text-foreground"
                >
                    {kind}
                    {label ? (
                        <>
                            {' · '}
                            <Isolated>{label}</Isolated>
                        </>
                    ) : null}
                </span>
            ) : null}
        </span>
    );
}

/** Which answer and steering buttons a row shows: each only when the app passes its callback. */
function rowActions(status: RunStatus, canAnswer: boolean, canSteer: boolean) {
    return {
        answer: canAnswer && status === 'needs-person',
        stop: canSteer && isLive(status),
        retry: canSteer && isEnded(status) && status !== 'done',
    };
}

/**
 * What a row's buttons read of what was sent and what the host said,
 * apart from the rows' props, so a press or an error draws again only the
 * buttons and alerts, not every row (as the run tree's actions do).
 */
type SequenceActions = {
    /** The run's id, for where a guard stands (see `useSettledClick`). */
    run: string;
    /** The answer sent to a message that still waits on the host, or null. */
    sentAnswer: (message: SequenceMessage) => RunAnswer | null;
    /** Whether a retry sent to a message still waits on the host, so its Retry, drawn again, says so. */
    retrying: (message: SequenceMessage) => boolean;
    /** How many `steerError`s have come: Retry's `failures`. */
    failures: number;
    /** Sends an answer, or a steer, unless one sent to the message still waits. */
    answer: (message: SequenceMessage, given: RunAnswer) => void;
    steer: (message: SequenceMessage, given: RunSteer) => void;
    /** The host's message on the last answer, or steer, sent, by the id of the message it went to; null for none. */
    answerError: { id: string; text: string } | null;
    steerError: { id: string; text: string } | null;
};

const SequenceActionsContext = createContext<SequenceActions | null>(null);

/**
 * A latch's target for what is sent to a message: its id, what was sent,
 * and `turn`, as the run tree's targets are: for a retry, how often the
 * message has moved on (see `useTurns`); for Stop, the press, as no Stop is
 * held here (#26's Stop holds itself for `STOP_HOLD_MS`); for an answer, 0,
 * as a message takes one answer until the host says it was not taken.
 * JSON of text and numbers only.
 */
function targetOf(message: SequenceMessage, sent: string, turn: number): string {
    return JSON.stringify([String(message.id), sent, turn]);
}

/** The host's message on the last value a latch sent, by the id of the message it went to. */
function failureOf(latch: Pick<ActionLatch<unknown>, 'failure'>): { id: string; text: string } | null {
    return latch.failure === null ? null : { id: (JSON.parse(latch.failure.target) as [string])[0], text: latch.failure.text };
}

/** Which steering button a status shows: Stop while live, Retry once failed or stopped, none otherwise (as #26's run tree reads it). */
function steerGroup(status: unknown): 'stop' | 'retry' | null {
    if (isLive(status as RunStatus)) {
        return 'stop';
    }

    return isEnded(status as RunStatus) && status !== 'done' ? 'retry' : null;
}

type Turn = { group: 'stop' | 'retry' | null; turn: number };

type Turns = { scope: unknown; of: ReadonlyMap<string, Turn> };

/**
 * How many times each message a retry went to has moved on since, by id,
 * as the run tree counts a node's turns: a message that goes from Retry to
 * Stop and back (failed, retried, failed again) takes a press again, while
 * one that flips between running and waiting, or failed and stopped, has
 * not moved on. Only messages sent to are followed, and another run starts
 * with none.
 */
function useTurns(
    statuses: ReadonlyMap<string, unknown>,
    scope: unknown,
): { turnOf: (id: string) => number; note: (message: SequenceMessage) => number } {
    const [stored, setTurns] = useState<Turns>(() => ({ scope, of: new Map() }));
    let turns = stored;

    if (!Object.is(turns.scope, scope)) {
        turns = { scope, of: new Map() };
        setTurns(turns);
    } else {
        let of: Map<string, Turn> | null = null;

        for (const [id, was] of turns.of) {
            const group = steerGroup(statuses.get(id));

            if (!Object.is(group, was.group)) {
                of ??= new Map(turns.of);
                of.set(id, { group, turn: was.turn + 1 });
            }
        }

        if (of !== null) {
            turns = { scope, of };
            setTurns(turns);
        }
    }

    /* What a press reads: the latest turns, as a second press may come before the next draw. */
    const latest = useRef(turns);

    useLayoutEffect(() => {
        latest.current = turns;
    });

    const note = useCallback((message: SequenceMessage) => {
        const id = String(message.id);
        const was = latest.current.of.get(id);

        if (was !== undefined) {
            return was.turn;
        }

        const next = { ...latest.current, of: new Map(latest.current.of).set(id, { group: steerGroup(message.status ?? 'done'), turn: 0 }) };

        latest.current = next;
        setTurns(next);

        return 0;
    }, []);
    const of = turns.of;
    const turnOf = useCallback((id: string) => of.get(id)?.turn ?? 0, [of]);

    return { turnOf, note };
}

/**
 * A message's Approve and Reject: #26's answer buttons (`AnswerButtons`),
 * named by the message, guarded by `useSettledClick` measured from what
 * holds them. While an answer sent waits, both say so and take no press.
 * Focus goes back to the row when they go while focused.
 */
function RowAnswers({ message, label, place, handBack }: { message: SequenceMessage; label: string; place: string; handBack: () => void }) {
    const actions = useContext(SequenceActionsContext)!;
    const box = useRef<HTMLDivElement>(null);
    const settled = useSettledClick(place, box);

    useHandBackFocus([box], handBack);

    return (
        /* #26's Reject is an outline Button: its border takes a style here, so it shows in a shadow root. */
        <div ref={box} className="flex gap-1 [&>button]:border-solid">
            <AnswerButtons sending={actions.sentAnswer(message)} settled={settled} onAnswer={(given) => actions.answer(message, given)} name={label} size="sm" />
        </div>
    );
}

/**
 * A row's answer and steering buttons, keyed by the row's status, so a Stop
 * that becomes a Retry is a new button and focus goes back to the row, each
 * named without the label's bidirectional controls. Stop and Retry are the
 * run tree's (`SteerButtons`), with its guard; the sends go through the
 * diagram's latches. Drawn again only when its message, its place or what
 * was sent changes, not on a tick.
 */
const RowButtons = memo(function RowButtons({
    message,
    index,
    answers,
    steers,
    handBack,
    className,
}: {
    message: SequenceMessage;
    index: number;
    answers: boolean;
    steers: boolean;
    handBack: (id: string) => void;
    className?: string;
}) {
    const actions = useContext(SequenceActionsContext)!;
    const id = String(message.id);
    /* Named by the label, or by the id when it has none, as the run tree names a card with no name. */
    const label = plainText(message.label) || plainText(id);
    /* Where the guards stand: the run, and the row's place, so a row that moves waits half a second again. */
    const place = JSON.stringify([actions.run, index]);
    const node = useMemo<RunNode>(() => ({ id, name: label, status: message.status ?? 'done' }), [id, label, message.status]);
    const give = useCallback(() => handBack(id), [handBack, id]);
    const steer = useCallback((_node: RunNode, given: RunSteer) => actions.steer(message, given), [actions, message]);
    const status = message.status ?? 'done';

    return (
        <div data-part="actions" className={cn('flex max-w-full shrink-0 flex-wrap gap-1', className)}>
            {answers && status === 'needs-person' ? <RowAnswers message={message} label={label} place={place} handBack={give} /> : null}
            {steers ? (
                /* The run tree's steering sits under a card's text; here it sits in the row's line. */
                <div className="contents [&>[data-part=steer]]:mt-0">
                    <SteerButtons
                        node={node}
                        onSteer={steer}
                        handBackFocus={give}
                        place={place}
                        failures={actions.failures}
                        retrying={actions.retrying(message)}
                    />
                </div>
            ) : null}
        </div>
    );
});

/** Why an answer, or a steer, sent to this message was not taken: the host's message, on the row. */
function RowNotTaken({ id }: { id: string }) {
    const actions = useContext(SequenceActionsContext)!;

    return (
        <>
            {actions.answerError?.id === id ? <NotTaken title="The answer was not taken" text={actions.answerError.text} /> : null}
            {actions.steerError?.id === id ? <NotTaken title="The message was not steered" text={actions.steerError.text} /> : null}
        </>
    );
}

type RowProps = {
    message: SequenceMessage;
    /** The row's place among the rows drawn, from 0. */
    index: number;
    columns: number;
    columnOf: (id: string) => number;
    /** The row's pieces of frames, worked out once for every row (see `frameLayout`). */
    frames: FrameRow;
    nameOf: (id: string) => string;
    /** When the sequence started, when this message was sent, and when the call it replies to was, or null. */
    start: number | null;
    sent: number | null;
    replied: number | null;
    zone: string | undefined;
    /** Now, for a live message with a moment only, so a tick draws no other row again; else null. */
    now: number | null;
    selectable: boolean;
    selected: boolean;
    tabStop: boolean;
    register: (id: string, element: HTMLElement | null) => void;
    onFocusRow: (id: string) => void;
    select?: (message: SequenceMessage) => void;
    handBack: (id: string) => void;
    /** Whether the app answers and steers: the sends go through the diagram's latches (see `SequenceActions`). */
    canAnswer: boolean;
    canSteer: boolean;
};

/**
 * A message's row. With `select`, the row has a select button, its words
 * as its name and `aria-current` when selected, which takes focus and the
 * arrow keys; it lies over the row but takes no pointer, so a click on the
 * row selects it and the row's own buttons and frame tabs take theirs.
 * Without it, the row takes focus only when it is given back after an
 * answer or a steer, and a screen reader reads its words.
 */
const MessageRow = memo(function MessageRow({
    message,
    index,
    columns,
    columnOf,
    frames,
    nameOf,
    start,
    sent,
    replied,
    zone,
    now,
    selectable,
    selected,
    tabStop,
    register,
    onFocusRow,
    select,
    handBack,
    canAnswer,
    canSteer,
}: RowProps) {
    const id = String(message.id);
    const status = message.status ?? 'done';
    const kind = message.kind ?? 'call';
    const reply = kind === 'reply';
    const from = columnOf(message.from);
    const to = columnOf(message.to);
    const self = from === to;
    const first = Math.min(from, to);
    const span = Math.abs(from - to) + 1;
    const edge = percent(50 / span);
    const failed = status === 'failed';
    /* A message stopped or not started is drawn with a thin line and a muted label: faint, but still 3:1 and 4.5:1. */
    const muted = status === 'stopped' || status === 'not-started';
    const elapsed = sent !== null && now !== null && isLive(status) ? formatDuration(now - sent) : null;
    const description = describeMessage(message, { nameOf, start, now, timeZone: zone, replied: sent !== null ? replied : null });
    const time =
        sent === null || start === null
            ? null
            : {
                  offset: sent === start ? '0s' : `+${formatDuration(sent - start)}`,
                  clock: formatClockTime(sent, zone),
                  iso: new Date(sent).toISOString(),
              };
    const actions = rowActions(status, canAnswer, canSteer);
    const acts = actions.answer || actions.stop || actions.retry;
    const label = dataText(message.label);
    const detail = dataText(message.detail);
    const meta = status !== 'done' || Boolean(detail) || acts || frames.more > 0;
    const button = useRef<HTMLButtonElement | null>(null);
    const target = useCallback(
        (element: HTMLElement | null) => {
            if (element instanceof HTMLButtonElement || element === null) {
                button.current = element as HTMLButtonElement | null;
            }

            register(id, element);
        },
        [register, id],
    );
    const onClick = select
        ? (event: MouseEvent<HTMLLIElement>) => {
              if (!(event.target as Element).closest('button, a, input, textarea, select')) {
                  select(message);
                  button.current?.focus({ preventScroll: true });
              }
          }
        : undefined;
    const lineClasses = cn(lineOf(status), reply ? 'border-dashed' : 'border-solid');
    const line = (
        <span
            data-part="line"
            className={cn(
                'absolute inset-x-0 top-1/2',
                muted ? 'border-t' : 'border-t-2',
                lineClasses,
                status === 'running' && 'motion-safe:animate-lit-pulse',
            )}
        />
    );
    const end = self || from > to ? 'left' : 'right';
    /* The head takes the line's colour: the class sets both its border and its text colour, the head's fill. */
    const head = failed ? <Cross side={end} className={lineOf(status)} /> : <Arrowhead direction={end} className={lineOf(status)} />;
    const metaRow = meta ? (
        <div
            data-part="meta"
            className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-0.5', self ? 'pl-2' : 'justify-center px-2')}
        >
            {status !== 'done' || detail ? (
                <div aria-hidden="true" className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    {status !== 'done' ? (
                        <span className="shrink-0">
                            <RunStatusBadge status={status} />
                        </span>
                    ) : null}
                    {elapsed !== null ? (
                        <span data-part="elapsed" className="shrink-0 tabular-nums">
                            {elapsed}
                        </span>
                    ) : null}
                    {detail ? (
                        <span data-part="detail" title={plainText(detail)} className="min-w-0 truncate">
                            <Isolated>{detail}</Isolated>
                        </span>
                    ) : null}
                </div>
            ) : null}
            {frames.more > 0 ? (
                <span aria-hidden="true" data-part="more-frames" className="shrink-0 text-xs text-muted-foreground">
                    +{count(frames.more)} {frames.more === 1 ? 'frame' : 'frames'}
                </span>
            ) : null}
            {acts ? (
                /* On a message to itself the buttons take a line of their own, clear of its status, time and detail. */
                <RowButtons
                    key={status}
                    message={message}
                    index={index}
                    answers={actions.answer}
                    steers={actions.stop || actions.retry}
                    handBack={handBack}
                    className={self ? 'basis-full' : undefined}
                />
            ) : null}
        </div>
    ) : null;

    return (
        <li
            ref={selectable ? undefined : target}
            tabIndex={selectable ? undefined : -1}
            aria-current={!selectable && selected ? true : undefined}
            data-message-id={id}
            data-kind={kind === 'call' || reply ? kind : unknownKindName(kind)}
            data-status={status}
            data-self={self || undefined}
            onClick={onClick}
            style={{
                gridTemplateColumns: columnsTemplate(columns),
                gridTemplateRows: `${frames.opening * TAB_REM}rem auto ${frames.closing * FOOT_REM}rem`,
            }}
            className={cn(
                'relative grid rounded-md',
                !selectable && ROW_OUTLINE,
                selectable && 'cursor-pointer hover:bg-accent/50',
                selected && SELECTED_OUTLINE,
            )}
        >
            {frames.pieces.map((piece) => (
                <FramePiece key={`${String(piece.run.frame.id)}-${piece.run.firstRow}`} piece={piece} />
            ))}
            {time ? (
                <time
                    aria-hidden="true"
                    data-part="time"
                    dateTime={time.iso}
                    title={time.clock}
                    style={{ gridColumn: '1', gridRow: '2' }}
                    className="self-start pt-1.5 pr-2 text-right text-xs tabular-nums text-muted-foreground"
                >
                    {time.offset}
                </time>
            ) : null}
            <div
                data-part="message"
                style={{ gridColumn: `${first + 2} / ${first + span + 2}`, gridRow: '2' }}
                className="relative z-10 flex min-w-0 flex-col py-1"
            >
                {self ? (
                    <div data-part="drawing" aria-hidden="true" className="ml-[50%] flex min-h-7 items-start gap-1.5">
                        <span
                            data-part="loop"
                            className={cn(
                                'relative mt-1 h-5 w-7 shrink-0 rounded-r-md',
                                muted ? 'border-y border-r' : 'border-y-2 border-r-2',
                                lineClasses,
                            )}
                        >
                            <span data-part="track" className="absolute inset-x-0 bottom-0 h-0">
                                {failed ? <Cross side="left" className={lineOf(status)} /> : <Arrowhead direction="left" className={lineOf(status)} />}
                            </span>
                        </span>
                        <span
                            data-part="label"
                            title={plainText(label)}
                            className={cn('max-w-36 truncate bg-background px-1 text-xs leading-5', muted && 'text-muted-foreground')}
                        >
                            <Isolated>{label}</Isolated>
                        </span>
                    </div>
                ) : (
                    <div data-part="drawing" aria-hidden="true">
                        <div style={{ marginLeft: edge, marginRight: edge }} className="flex justify-center px-2">
                            <span
                                data-part="label"
                                title={plainText(label)}
                                className={cn('truncate bg-background px-1 text-xs leading-5', muted && 'text-muted-foreground')}
                            >
                                <Isolated>{label}</Isolated>
                            </span>
                        </div>
                        <div data-part="track" style={{ marginLeft: edge, marginRight: edge }} className="relative h-2">
                            {line}
                            {head}
                        </div>
                    </div>
                )}
                {metaRow}
                <RowNotTaken id={id} />
            </div>
            {selectable ? (
                <button
                    ref={target}
                    type="button"
                    data-part="select"
                    data-position={index}
                    aria-label={description}
                    aria-current={selected ? true : undefined}
                    tabIndex={tabStop ? 0 : -1}
                    onClick={() => select?.(message)}
                    onFocus={() => onFocusRow(id)}
                    className={cn('pointer-events-none absolute inset-0 z-20 rounded-md', ROW_OUTLINE)}
                />
            ) : (
                <span className="sr-only">{description}</span>
            )}
        </li>
    );
});

/** What the lines mean, for a sighted reader: a screen reader hears it in each row. */
function Legend() {
    const sample = (classes: string) => <span data-part="sample" className={cn('inline-block w-6 border-t-2', classes)} />;

    return (
        <div data-slot="sequence-legend" aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">{sample('border-solid border-foreground/60')}Call</span>
            <span className="flex items-center gap-1.5">{sample('border-dashed border-foreground/60')}Reply</span>
            <span className="flex items-center gap-1.5">{sample('border-solid border-info-line')}Running</span>
            <span className="flex items-center gap-1.5">
                <XIcon data-part="cross" strokeWidth={3} className="size-3.5 text-destructive-foreground" />
                Failed
            </span>
            <span className="flex items-center gap-1.5">{sample(`border-solid ${NEEDS_PERSON}`)}Needs you</span>
            <span className="flex items-center gap-1.5">{sample('border-t border-solid border-muted-foreground')}Stopped or not started</span>
        </div>
    );
}

/**
 * A run as a sequence diagram: a column for each participant (a person, the
 * workers, their tools, other runs) with its lifeline, and a row for each
 * message between them in time order. A call is a solid arrow and a reply a
 * dashed one; a failed message is crossed where it would have arrived, and
 * one waiting on a person is amber. Frames box the messages sent in
 * parallel, repeated in a loop, or tried again. Each row gives its time into
 * the sequence, a live message how long it has gone on, and a screen reader
 * hears every message in words. A wide diagram scrolls sideways in its own
 * box.
 *
 * What it draws is bounded by what it shows, whatever the host sends: every
 * id the run does not list shares one Unknown column, the columns stop at
 * 24 (the rest in one "N more" column), the rows at 2,000 until the person
 * asks for more, and a message draws 8 frames at most. Ids are meant to be
 * unique; of two messages with one id, the first is drawn.
 *
 * A server's clock and zone are not the viewer's: without `now`, a live
 * message shows no length, and without `timeZone` the times of day are
 * written in UTC, until the page has hydrated. Then the viewer's clock and
 * zone take over.
 */
export function SequenceDiagram({
    sequence,
    onSelect,
    selectedId,
    label = 'Sequence',
    now: clock,
    id,
    onAnswer,
    answerError,
    onSteer,
    steerError,
    timeZone,
    className,
}: SequenceDiagramProps) {
    /*
     | The host's data, read once: a list that is not an array is empty, and
     | an entry that is not an object with an id is left out (see
     | `cleanSequence`), before any column, message or frame is worked out.
     */
    const given = (typeof sequence === 'object' && sequence !== null ? sequence : {}) as Partial<RunSequence>;
    const participants = useMemo(() => cleanParticipants(given.participants), [given.participants]);
    const messages = useMemo(() => cleanMessages(given.messages), [given.messages]);
    const data = useMemo<RunSequence>(() => ({ participants, messages }), [participants, messages]);
    const columns = useMemo(() => sequenceColumns(data), [data]);
    const columnOf = useMemo(() => columnFinder(data, columns), [data, columns]);
    const first = useMemo(() => firstMessages(messages), [messages]);
    const ordered = useMemo(() => orderMessages(first.messages), [first]);
    const warned = useRef<string | null>(null);

    /*
     | A development warning, once for each set of ids given twice, by the run
     | tree's rules (see `duplicateWarning`). A production build builds none.
     */
    useEffect(() => {
        if (first.duplicates.length === 0 || !isDevelopment()) {
            return;
        }

        const key = first.duplicates.join('\u0000');

        if (key !== warned.current) {
            warned.current = key;
            console.warn(duplicateWarning(first.duplicates));
        }
    }, [first]);
    const [limit, setLimit] = useState(ROW_BATCH);
    const rows = useMemo(() => (ordered.length > limit ? ordered.slice(0, limit) : ordered), [ordered, limit]);
    const frames = useMemo(() => frameLayout(rows, columnOf).byRow, [rows, columnOf]);
    const sentAt = useMemo(() => new Map(ordered.map((row) => [String(row.id), toMs(row.at)])), [ordered]);
    const live = useMemo(() => rows.some((row) => isLive(row.status ?? 'done') && sentAt.get(String(row.id)) !== null), [rows, sentAt]);
    const now = useNow(live, clock);
    const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const resolved = useMemo(() => resolveTimeZone(timeZone), [timeZone]);
    /** The zone times of day are written in: the one given, else UTC until the page has hydrated, then the viewer's. */
    const zone = resolved ?? (hydrated ? undefined : 'UTC');
    const start = useMemo(() => sequenceStart(ordered), [ordered]);
    const names = useMemo(() => {
        const map = new Map<string, string>();

        for (const participant of participants) {
            if (!map.has(String(participant.id))) {
                map.set(String(participant.id), nodeName(participant));
            }
        }

        return map;
    }, [participants]);
    const nameOf = useCallback((id: string) => names.get(String(id)) ?? String(id), [names]);
    const [ownSelectedId, setOwnSelectedId] = useState<string | null>(null);
    const shownSelectedId = selectedId !== undefined ? (selectedId === null ? null : String(selectedId)) : ownSelectedId;
    const [focusedId, setFocusedId] = useState<string | null>(null);
    const items = useRef(new Map<string, HTMLElement>());
    const scroller = useRef<HTMLDivElement>(null);
    const register = useCallback((id: string, element: HTMLElement | null) => {
        if (element) {
            items.current.set(id, element);
        } else if (items.current.get(id)?.isConnected === false) {
            items.current.delete(id);
        }
    }, []);
    const selectable = onSelect !== undefined;
    const latestOnSelect = useRef(onSelect);

    latestOnSelect.current = onSelect;

    const select = useCallback((message: SequenceMessage) => {
        const id = String(message.id);

        setOwnSelectedId(id);
        setFocusedId(id);
        latestOnSelect.current?.(message);
    }, []);
    /** Gives focus back to a row whose button went, else to the scrolling box, rather than to the page. */
    const handBack = useCallback((id: string) => {
        const element = items.current.get(id);

        if (element?.isConnected) {
            setFocusedId(id);
            element.focus({ preventScroll: true });
        } else {
            scroller.current?.focus({ preventScroll: true });
        }
    }, []);
    const shown = useMemo(() => new Set(rows.map((row) => String(row.id))), [rows]);
    /** The row that takes Tab: the one last focused, else the selected one, else the first. */
    const tabStopId = [focusedId, shownSelectedId].find((id) => id !== null && shown.has(id)) ?? (rows[0] ? String(rows[0].id) : undefined);
    /** The first row a "Show more" drew, to focus once it is drawn. */
    const [revealed, setRevealed] = useState<number | null>(null);

    useEffect(() => {
        const row = revealed === null ? undefined : rows[revealed];

        if (row) {
            setRevealed(null);
            handBack(String(row.id));
        }
    }, [revealed, rows, handBack]);

    /*
     | What was sent, held here by target (see `targetOf`), not in the
     | buttons, so a button drawn again still waits on what it sent, until the
     | host passes a new error, the message moves on, or another run comes.
     */
    /* A host's message is text, as the run tree reads it: anything else, such as an `Error`, is no message. */
    const answerSaid = dataText(answerError) || null;
    const steerSaid = dataText(steerError) || null;
    const answers = useActionLatch<RunAnswer>(answerSaid, id);
    const steers = useActionLatch<RunSteer['type']>(steerSaid, id);
    const statuses = useMemo(() => new Map(ordered.map((row) => [String(row.id), row.status ?? 'done'])), [ordered]);
    const { turnOf, note } = useTurns(statuses, id);
    const latest = useRef({ onAnswer, onSteer });

    useLayoutEffect(() => {
        latest.current = { onAnswer, onSteer };
    });

    /* Each Stop is a target of its own, as no Stop is held: the latch only says which message a message on it is for. */
    const stops = useRef(0);
    const sendAnswer = answers.send;
    const sendSteer = steers.send;
    const answer = useCallback(
        (message: SequenceMessage, given: RunAnswer) => {
            sendAnswer(targetOf(message, 'answer', 0), given, () => latest.current.onAnswer?.(message, given));
        },
        [sendAnswer],
    );
    const steer = useCallback(
        (message: SequenceMessage, given: RunSteer) => {
            const turn = given.type === 'stop' ? (stops.current += 1) : note(message);

            sendSteer(targetOf(message, given.type, turn), given.type, () => latest.current.onSteer?.(message, given));
        },
        [sendSteer, note],
    );
    const actions = useMemo<SequenceActions>(
        () => ({
            run: id ?? '',
            sentAnswer: (message) => answers.pending(targetOf(message, 'answer', 0)),
            retrying: (message) => steers.pending(targetOf(message, 'retry', turnOf(String(message.id)))) !== null,
            failures: steers.count,
            answer,
            steer,
            answerError: failureOf(answers),
            steerError: failureOf(steers),
        }),
        [id, answers, steers, turnOf, answer, steer],
    );
    /* A message on nothing sent in this run, or on a message not drawn, has no row to stand beside: it stands over the diagram. */
    const unplaced = (text: string | null | undefined, placed: { id: string } | null) =>
        text && (placed === null || !shown.has(placed.id)) ? text : null;
    const answerUnplaced = unplaced(answerSaid, actions.answerError);
    const steerUnplaced = unplaced(steerSaid, actions.steerError);

    /*
     | The guards of the buttons that answer or steer measure from the
     | viewport, after each commit here while the pointer is over the
     | diagram, and take each place afresh on a scroll and as the pointer
     | comes in (see #26's `useSettleLayout`): a row that comes in above a
     | button, or an alert over the diagram, makes it wait, and a scroll
     | does not.
     */
    const frame = useRef<HTMLDivElement>(null);
    const settle = useSettleLayout(frame);

    /** The rows' keys, on a select button only: a key pressed on a row's own button is that button's. */
    const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
        const target = event.target as HTMLElement;

        if (target.dataset.part !== 'select') {
            return;
        }

        const index = Number(target.dataset.position);
        const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: rows.length - 1 }[event.key];

        if (next === undefined) {
            return;
        }

        event.preventDefault();

        const row = rows[next];

        if (row) {
            setFocusedId(String(row.id));
            items.current.get(String(row.id))?.focus();
        }
    };
    const hidden = ordered.length - rows.length;

    return (
        <SequenceActionsContext.Provider value={actions}>
            <SettleLayoutContext.Provider value={settle.layout}>
                <div
                    ref={frame}
                    data-slot="sequence"
                    onPointerEnter={settle.onPointerEnter}
                    onPointerLeave={settle.onPointerLeave}
                    className={cn('flex min-w-0 flex-col gap-3', className)}
                >
                    {answerUnplaced ? <NotTaken title="The answer was not taken" text={answerUnplaced} /> : null}
                    {steerUnplaced ? <NotTaken title="The message was not steered" text={steerUnplaced} /> : null}
                    <div
                        ref={scroller}
                        data-slot="sequence-scroller"
                        role="region"
                        aria-label={label}
                        tabIndex={selectable && rows.length > 0 ? undefined : 0}
                        className={cn('relative overflow-x-auto rounded-md pb-2 focus-visible:outline-offset-2', FOCUS_OUTLINE)}
                    >
                        <div style={{ minWidth: `${GUTTER_REM + columns.length * COLUMN_REM}rem` }} className="w-full p-1">
                            <ul
                                aria-label="Participants"
                                style={{ gridTemplateColumns: columnsTemplate(columns.length) }}
                                className="grid"
                            >
                                {columns.map((column, index) => (
                                    <ParticipantHead key={column.role ?? `p:${String(column.participant.id)}`} column={column} index={index} />
                                ))}
                            </ul>
                            {rows.length === 0 ? (
                                <p className="mt-3 text-sm text-muted-foreground">No messages yet.</p>
                            ) : (
                                <div className="relative">
                                    {/* The lifelines: one layer behind the rows, a line a column, however many rows there are. */}
                                    <div
                                        aria-hidden="true"
                                        data-part="lifelines"
                                        style={{ gridTemplateColumns: columnsTemplate(columns.length) }}
                                        className="pointer-events-none absolute inset-0 grid"
                                    >
                                        {columns.map((column, index) => (
                                            <span
                                                key={column.role ?? `p:${String(column.participant.id)}`}
                                                data-part="lifeline"
                                                style={{ gridColumn: String(index + 2) }}
                                                className="relative"
                                            >
                                                <span className="absolute inset-y-0 left-1/2 border-l border-dashed border-border" />
                                            </span>
                                        ))}
                                    </div>
                                    <ol aria-label="Messages" onKeyDown={selectable ? onKeyDown : undefined} className="relative">
                                        {rows.map((row, index) => {
                                            const id = String(row.id);
                                            const sent = sentAt.get(id) ?? null;

                                            return (
                                                <MessageRow
                                                    key={id}
                                                    message={row}
                                                    index={index}
                                                    columns={columns.length}
                                                    columnOf={columnOf}
                                                    frames={frames[index] ?? NO_FRAMES}
                                                    nameOf={nameOf}
                                                    start={start}
                                                    sent={sent}
                                                    replied={row.replyTo !== undefined ? (sentAt.get(String(row.replyTo)) ?? null) : null}
                                                    zone={zone}
                                                    now={sent !== null && isLive(row.status ?? 'done') ? now : null}
                                                    selectable={selectable}
                                                    selected={shownSelectedId === id}
                                                    tabStop={tabStopId === id}
                                                    register={register}
                                                    onFocusRow={setFocusedId}
                                                    select={selectable ? select : undefined}
                                                    handBack={handBack}
                                                    canAnswer={onAnswer !== undefined}
                                                    canSteer={onSteer !== undefined}
                                                />
                                            );
                                        })}
                                    </ol>
                                </div>
                            )}
                        </div>
                    </div>
                    {hidden > 0 ? (
                        <Button
                            variant="outline"
                            size="sm"
                            className={cn('self-start border-solid', BUTTON_FOCUS)}
                            onClick={() => {
                                setRevealed(rows.length);
                                setLimit((current) => current + ROW_BATCH);
                            }}
                        >
                            Show {count(Math.min(ROW_BATCH, hidden))} more
                        </Button>
                    ) : null}
                    {rows.length > 0 ? <Legend /> : null}
                </div>
            </SettleLayoutContext.Provider>
        </SequenceActionsContext.Provider>
    );
}
