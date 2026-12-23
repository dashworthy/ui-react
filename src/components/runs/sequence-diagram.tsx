import {
    BotIcon,
    CircleHelpIcon,
    ExternalLinkIcon,
    RotateCcwIcon,
    SquareIcon,
    TerminalIcon,
    UserIcon,
    XIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import { formatClockTime, formatDuration } from '../../lib/runs/format';
import {
    describeMessage,
    frameRuns,
    orderMessages,
    sequenceColumns,
    sequenceStart,
    unknownKindName,
} from '../../lib/runs/sequence';
import type { FrameRun, SequenceColumn } from '../../lib/runs/sequence';
import { isEnded, isLive, RunStatusBadge } from '../../lib/runs/status';
import { toMs } from '../../lib/runs/time';
import type {
    RunAnswer,
    RunMoment,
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

export type SequenceDiagramProps = {
    /** The participants, a column each, and the messages between them, a row each. */
    sequence: RunSequence;
    /**
     * Called with a message when the person selects its row, by a click or
     * with Enter or Space. Without it, rows are not selectable.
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
     * second while a message is live.
     */
    now?: RunMoment | null;
    /**
     * Answers a message waiting on a person. Approve and Reject show on its
     * row only when this is given.
     */
    onAnswer?: (message: SequenceMessage, answer: RunAnswer) => void;
    /**
     * Steers a message: Stop on a live one, Retry on a failed or stopped one.
     * The buttons show only when this is given.
     */
    onSteer?: (message: SequenceMessage, steer: RunSteer) => void;
    /** The IANA zone the time of day on a row's hover is shown in; the viewer's own by default. */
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

const FRAME_TABS: ReadonlyMap<string, string> = new Map<SequenceFrame['kind'], string>([
    ['parallel', 'par'],
    ['loop', 'loop'],
    ['retry', 'retry'],
]);

/** The colour of a message's line and its arrowhead, by status. Whole class names, so Tailwind finds them. */
const LINES: ReadonlyMap<string, string> = new Map<RunStatus, string>([
    ['done', 'border-foreground/60 text-foreground/60'],
    ['running', 'border-info text-info'],
    ['needs-person', 'border-warning text-warning'],
    ['waiting', 'border-muted-foreground text-muted-foreground'],
    ['failed', 'border-destructive text-destructive'],
    ['stopped', 'border-muted-foreground text-muted-foreground'],
    ['not-started', 'border-muted-foreground text-muted-foreground'],
]);

/** A status's line colour: a muted one for a status the library does not know. */
const lineOf = (status: RunStatus) => LINES.get(status) ?? 'border-muted-foreground text-muted-foreground';

/** A percentage written as briefly as it reads: `25%`, `16.6667%`. */
const percent = (value: number) => `${Number(value.toFixed(4))}%`;

const columnsTemplate = (count: number) => `${GUTTER_REM}rem repeat(${count}, minmax(${COLUMN_REM}rem, 1fr))`;

function ParticipantHead({ column, index }: { column: SequenceColumn; index: number }) {
    const { participant, implicit } = column;
    const { icon: Icon, text } = kindOf(participant.kind);
    const spoken = [participant.name, text, participant.caption].filter(Boolean).join(', ');

    return (
        <li
            data-participant-id={participant.id}
            data-implicit={implicit || undefined}
            style={{ gridColumn: String(index + 2) }}
            className="flex min-w-0 flex-col items-center px-2"
        >
            <div
                aria-hidden="true"
                title={[participant.name, participant.description].filter(Boolean).join('\n')}
                className={cn(
                    'flex w-full max-w-44 min-w-0 items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-card-foreground shadow-xs',
                    implicit && 'border-dashed',
                )}
            >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{participant.name}</div>
                    {participant.caption ? (
                        <div className="truncate text-xs text-muted-foreground">{participant.caption}</div>
                    ) : null}
                </div>
            </div>
            <span aria-hidden="true" className="h-3 border-l border-dashed border-border" />
            <span className="sr-only">
                {participant.description ? `${spoken}: ${participant.description}` : spoken}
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
                'absolute top-1/2 size-2 -translate-y-1/2 fill-current',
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
            className={cn('absolute top-1/2 size-3.5 -translate-y-1/2', side === 'right' ? '-right-1.5' : '-left-1.5', className)}
        />
    );
}

/** One piece of a frame: its sides on every row it holds, its top and tab on the first, its bottom on the last. */
function FramePiece({ run, opens, closes, top, bottom }: { run: FrameRun; opens: boolean; closes: boolean; top: number; bottom: number }) {
    const inset = `${FRAME_INSET_REM + run.depth * FRAME_STEP_REM}rem`;
    const style: CSSProperties = {
        gridColumn: `${run.fromColumn + 2} / ${run.toColumn + 3}`,
        gridRow: '1 / -1',
        marginLeft: inset,
        marginRight: inset,
        marginTop: opens ? `${top * TAB_REM}rem` : '0rem',
        marginBottom: closes ? `${bottom * FOOT_REM}rem` : '0rem',
    };
    const tab = [FRAME_TABS.get(run.frame.kind) ?? unknownKindName(run.frame.kind), run.frame.label].filter(Boolean).join(' · ');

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
                'pointer-events-none relative border-x border-muted-foreground/50',
                opens && 'rounded-t-md border-t',
                closes && 'rounded-b-md border-b',
            )}
        >
            {opens ? (
                <span
                    data-part="frame-tab"
                    title={tab}
                    className="absolute top-0 left-0 max-w-full truncate rounded-tl-md rounded-br-md border-r border-b border-muted-foreground/50 bg-muted px-1.5 text-[0.6875rem] leading-5 font-medium text-muted-foreground"
                >
                    {tab}
                </span>
            ) : null}
        </span>
    );
}

type RowProps = {
    message: SequenceMessage;
    position: number;
    count: number;
    columns: number;
    columnOf: (id: string) => number;
    runs: readonly FrameRun[];
    description: string;
    /** The time into the sequence, and the time of day, or null for a message with no moment. */
    time: { offset: string; clock: string; iso: string } | null;
    /** Now, or null while there is none (see `useNow`), when a live message shows no length. */
    now: number | null;
    selectable: boolean;
    selected: boolean;
    tabStop: boolean;
    register: (id: string, element: HTMLLIElement | null) => void;
    onFocusRow: (id: string) => void;
    select?: (message: SequenceMessage) => void;
    onAnswer?: SequenceDiagramProps['onAnswer'];
    onSteer?: SequenceDiagramProps['onSteer'];
};

/** Which answer and steering buttons a row shows: each only when the app passes its callback. */
function rowActions(status: RunStatus, onAnswer: unknown, onSteer: unknown) {
    return {
        answer: onAnswer !== undefined && status === 'needs-person',
        stop: onSteer !== undefined && isLive(status),
        retry: onSteer !== undefined && isEnded(status) && status !== 'done',
    };
}

/** A row's answer and steering buttons, keyed apart so a Stop that becomes a Retry is a new button. */
function RowButtons({
    message,
    actions,
    onAnswer,
    onSteer,
}: {
    message: SequenceMessage;
    actions: ReturnType<typeof rowActions>;
    onAnswer?: SequenceDiagramProps['onAnswer'];
    onSteer?: SequenceDiagramProps['onSteer'];
}) {
    return (
        <div className="flex gap-1">
            {actions.answer && onAnswer ? (
                <>
                    <Button
                        key="approve"
                        size="sm"
                        aria-label={`Approve: ${message.label}`}
                        className="h-6 px-2 text-xs"
                        onClick={() => onAnswer(message, 'approve')}
                    >
                        Approve
                    </Button>
                    <Button
                        key="reject"
                        size="sm"
                        variant="outline"
                        aria-label={`Reject: ${message.label}`}
                        className="h-6 px-2 text-xs"
                        onClick={() => onAnswer(message, 'reject')}
                    >
                        Reject
                    </Button>
                </>
            ) : null}
            {actions.stop && onSteer ? (
                <Button
                    key="stop"
                    size="sm"
                    variant="outline"
                    aria-label={`Stop ${message.label}`}
                    className="h-6 gap-1 px-2 text-xs"
                    onClick={() => onSteer(message, { type: 'stop' })}
                >
                    <SquareIcon aria-hidden="true" className="size-3" />
                    Stop
                </Button>
            ) : null}
            {actions.retry && onSteer ? (
                <Button
                    key="retry"
                    size="sm"
                    variant="outline"
                    aria-label={`Retry ${message.label}`}
                    className="h-6 gap-1 px-2 text-xs"
                    onClick={() => onSteer(message, { type: 'retry' })}
                >
                    <RotateCcwIcon aria-hidden="true" className="size-3" />
                    Retry
                </Button>
            ) : null}
        </div>
    );
}

function MessageRow({
    message,
    position,
    count,
    columns,
    columnOf,
    runs,
    description,
    time,
    now,
    selectable,
    selected,
    tabStop,
    register,
    onFocusRow,
    select,
    onAnswer,
    onSteer,
}: RowProps) {
    const status = message.status ?? 'done';
    const kind = message.kind ?? 'call';
    const from = columnOf(message.from);
    const to = columnOf(message.to);
    const self = from === to;
    const first = Math.min(from, to);
    const span = Math.abs(from - to) + 1;
    const edge = percent(50 / span);
    const failed = status === 'failed';
    const muted = status === 'stopped' || status === 'not-started';
    const sent = toMs(message.at);
    const elapsed = sent !== null && now !== null && isLive(status) ? formatDuration(now - sent) : null;
    const opening = runs.filter((run) => run.firstRow === position - 1).sort((a, b) => a.depth - b.depth);
    const closing = runs.filter((run) => run.lastRow === position - 1).sort((a, b) => a.depth - b.depth);
    const actions = rowActions(status, onAnswer, onSteer);
    const acts = actions.answer || actions.stop || actions.retry;
    const meta = status !== 'done' || Boolean(message.detail) || acts;
    const ref = useCallback((element: HTMLLIElement | null) => register(message.id, element), [register, message.id]);
    const onClick = select
        ? (event: MouseEvent<HTMLLIElement>) => {
              if (!(event.target as Element).closest('button, a, input, textarea, select')) {
                  select(message);
              }
          }
        : undefined;
    const line = (
        <span
            data-part="line"
            className={cn(
                'absolute inset-x-0 top-1/2 border-t-2',
                kind === 'reply' ? 'border-dashed' : 'border-solid',
                lineOf(status),
                status === 'running' && 'motion-safe:animate-pulse',
            )}
        />
    );
    const end = self || from > to ? 'left' : 'right';
    /* The head takes the line's colour: the class sets both its border and its text colour, the head's fill. */
    const head = failed ? <Cross side={end} className={lineOf(status)} /> : <Arrowhead direction={end} className={lineOf(status)} />;
    const metaRow = meta ? (
        <div data-part="meta" className={cn('flex min-w-0 items-center gap-2 pt-0.5', self ? 'pl-2' : 'justify-center px-2')}>
            {status !== 'done' || message.detail ? (
                <div aria-hidden="true" className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    {status !== 'done' ? <RunStatusBadge status={status} /> : null}
                    {elapsed !== null ? (
                        <span data-part="elapsed" className="tabular-nums">
                            {elapsed}
                        </span>
                    ) : null}
                    {message.detail ? (
                        <span data-part="detail" title={message.detail} className="truncate">
                            {message.detail}
                        </span>
                    ) : null}
                </div>
            ) : null}
            {acts ? <RowButtons message={message} actions={actions} onAnswer={onAnswer} onSteer={onSteer} /> : null}
        </div>
    ) : null;

    return (
        <li
            ref={ref}
            role={selectable ? 'option' : undefined}
            aria-selected={selectable ? selected : undefined}
            aria-current={!selectable && selected ? true : undefined}
            aria-label={selectable ? description : undefined}
            aria-posinset={selectable ? position : undefined}
            aria-setsize={selectable ? count : undefined}
            tabIndex={selectable ? (tabStop ? 0 : -1) : undefined}
            data-message-id={message.id}
            data-kind={kind}
            data-status={status}
            data-self={self || undefined}
            onClick={onClick}
            onFocus={selectable ? (event) => event.target === event.currentTarget && onFocusRow(message.id) : undefined}
            style={{
                gridTemplateColumns: columnsTemplate(columns),
                gridTemplateRows: `${opening.length * TAB_REM}rem auto ${closing.length * FOOT_REM}rem`,
            }}
            className={cn(
                'relative grid rounded-md outline-none',
                selectable && 'cursor-pointer hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50',
                selected && 'bg-accent',
            )}
        >
            {Array.from({ length: columns }, (_, index) => (
                <span
                    key={index}
                    aria-hidden="true"
                    data-part="lifeline"
                    style={{ gridColumn: String(index + 2), gridRow: '1 / -1' }}
                    className="relative"
                >
                    <span className="absolute inset-y-0 left-1/2 border-l border-dashed border-border" />
                </span>
            ))}
            {runs.map((run) => (
                <FramePiece
                    key={`${run.frame.id}-${run.firstRow}`}
                    run={run}
                    opens={opening.includes(run)}
                    closes={closing.includes(run)}
                    top={opening.indexOf(run)}
                    bottom={closing.indexOf(run)}
                />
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
                className={cn('relative z-10 flex min-w-0 flex-col py-1', muted && 'opacity-60')}
            >
                {self ? (
                    <div data-part="drawing" aria-hidden="true" className="ml-[50%] flex min-h-7 items-start gap-1.5">
                        <span data-part="loop" className={cn('relative mt-1 h-5 w-7 shrink-0 rounded-r-md border-y-2 border-r-2', kind === 'reply' ? 'border-dashed' : 'border-solid', lineOf(status))}>
                            <span data-part="track" className="absolute inset-x-0 bottom-0 h-0">
                                {failed ? <Cross side="left" className={lineOf(status)} /> : <Arrowhead direction="left" className={lineOf(status)} />}
                            </span>
                        </span>
                        <span data-part="label" title={message.label} className="max-w-36 truncate bg-background px-1 text-xs leading-5">
                            {message.label}
                        </span>
                    </div>
                ) : (
                    <div data-part="drawing" aria-hidden="true">
                        <div style={{ marginLeft: edge, marginRight: edge }} className="flex justify-center px-2">
                            <span data-part="label" title={message.label} className="truncate bg-background px-1 text-xs leading-5">
                                {message.label}
                            </span>
                        </div>
                        <div data-part="track" style={{ marginLeft: edge, marginRight: edge }} className="relative h-2">
                            {line}
                            {head}
                        </div>
                    </div>
                )}
                {metaRow}
            </div>
            {selectable ? null : <span className="sr-only">{description}</span>}
        </li>
    );
}

/** What the lines mean, for a sighted reader: a screen reader hears it in each row. */
function Legend() {
    const sample = (classes: string) => <span className={cn('inline-block w-6 border-t-2', classes)} />;

    return (
        <div data-slot="sequence-legend" aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">{sample('border-solid border-foreground/60')}Call</span>
            <span className="flex items-center gap-1.5">{sample('border-dashed border-foreground/60')}Reply</span>
            <span className="flex items-center gap-1.5">
                <XIcon strokeWidth={3} className="size-3.5 text-destructive" />
                Failed
            </span>
            <span className="flex items-center gap-1.5">{sample('border-solid border-warning')}Needs you</span>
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
 */
export function SequenceDiagram({
    sequence,
    onSelect,
    selectedId,
    label = 'Sequence',
    now: clock,
    onAnswer,
    onSteer,
    timeZone,
    className,
}: SequenceDiagramProps) {
    const columns = useMemo(() => sequenceColumns(sequence), [sequence]);
    const rows = useMemo(() => orderMessages(sequence.messages), [sequence.messages]);
    const columnOf = useMemo(() => {
        const indexes = new Map(columns.map((column, index) => [column.participant.id, index]));

        return (id: string) => indexes.get(id) ?? 0;
    }, [columns]);
    const runs = useMemo(() => frameRuns(rows, columnOf), [rows, columnOf]);
    const live = rows.some((row) => isLive(row.status ?? 'done') && toMs(row.at) !== null);
    const now = useNow(live, clock);
    const start = sequenceStart(rows);
    const names = new Map(columns.map(({ participant }) => [participant.id, participant.name]));
    const sentAt = new Map(rows.map((row) => [row.id, toMs(row.at)]));
    const [ownSelectedId, setOwnSelectedId] = useState<string | null>(null);
    const shownSelectedId = selectedId !== undefined ? selectedId : ownSelectedId;
    const [focusedId, setFocusedId] = useState<string | null>(null);
    const items = useRef(new Map<string, HTMLLIElement>());
    const register = useCallback((id: string, element: HTMLLIElement | null) => {
        if (element) {
            items.current.set(id, element);
        } else if (items.current.get(id)?.isConnected === false) {
            items.current.delete(id);
        }
    }, []);
    const selectable = onSelect !== undefined;
    const select = onSelect
        ? (message: SequenceMessage) => {
              setOwnSelectedId(message.id);
              setFocusedId(message.id);
              onSelect(message);
          }
        : undefined;
    /** The row that takes Tab: the one last focused, else the selected one, else the first. */
    const tabStopId = [focusedId, shownSelectedId].find((id) => id !== null && rows.some((row) => row.id === id)) ?? rows[0]?.id;

    /** The list box's keys, on a row only: a key pressed on a row's button is the button's. */
    const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
        const target = event.target as HTMLElement;

        if (target.getAttribute('role') !== 'option') {
            return;
        }

        const index = rows.findIndex((row) => row.id === target.dataset.messageId);
        const focus = (row: SequenceMessage | undefined) => {
            if (row) {
                setFocusedId(row.id);
                items.current.get(row.id)?.focus();
            }
        };

        switch (event.key) {
            case 'ArrowDown':
                focus(rows[index + 1]);
                break;
            case 'ArrowUp':
                focus(rows[index - 1]);
                break;
            case 'Home':
                focus(rows[0]);
                break;
            case 'End':
                focus(rows[rows.length - 1]);
                break;
            case 'Enter':
            case ' ':
                select?.(rows[index]);
                break;
            default:
                return;
        }

        event.preventDefault();
    };

    return (
        <div data-slot="sequence" className={cn('flex min-w-0 flex-col gap-3', className)}>
            <div
                data-slot="sequence-scroller"
                role="region"
                aria-label={label}
                tabIndex={selectable && rows.length > 0 ? undefined : 0}
                className="overflow-x-auto rounded-md pb-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
                <div style={{ minWidth: `${GUTTER_REM + columns.length * COLUMN_REM}rem` }} className="w-full p-1">
                    <ul
                        aria-label="Participants"
                        style={{ gridTemplateColumns: columnsTemplate(columns.length) }}
                        className="grid"
                    >
                        {columns.map((column, index) => (
                            <ParticipantHead key={column.participant.id} column={column} index={index} />
                        ))}
                    </ul>
                    {rows.length === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">No messages yet.</p>
                    ) : (
                        <ol role={selectable ? 'listbox' : undefined} aria-label="Messages" onKeyDown={selectable ? onKeyDown : undefined}>
                            {rows.map((row, index) => {
                                const sent = sentAt.get(row.id) ?? null;
                                const called = row.replyTo ? (sentAt.get(row.replyTo) ?? null) : null;

                                return (
                                    <MessageRow
                                        key={row.id}
                                        message={row}
                                        position={index + 1}
                                        count={rows.length}
                                        columns={columns.length}
                                        columnOf={columnOf}
                                        runs={runs.filter((run) => run.firstRow <= index && index <= run.lastRow)}
                                        description={describeMessage(row, {
                                            nameOf: (id) => names.get(id) ?? id,
                                            start,
                                            now,
                                            timeZone,
                                            replied: sent !== null ? called : null,
                                        })}
                                        time={
                                            sent === null || start === null
                                                ? null
                                                : {
                                                      offset: sent === start ? '0s' : `+${formatDuration(sent - start)}`,
                                                      clock: formatClockTime(sent, timeZone),
                                                      iso: new Date(sent).toISOString(),
                                                  }
                                        }
                                        now={now}
                                        selectable={selectable}
                                        selected={shownSelectedId === row.id}
                                        tabStop={tabStopId === row.id}
                                        register={register}
                                        onFocusRow={setFocusedId}
                                        select={select}
                                        onAnswer={onAnswer}
                                        onSteer={onSteer}
                                    />
                                );
                            })}
                        </ol>
                    )}
                </div>
            </div>
            {rows.length > 0 ? <Legend /> : null}
        </div>
    );
}
