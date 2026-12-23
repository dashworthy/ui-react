import { formatClockTime, formatDuration } from './format';
import { isLive, statusLabel } from './status';
import { cutText, dataText, nodeName, plainText } from './text';
import { toMs } from './time';
import type { RunSequence, SequenceFrame, SequenceMessage, SequenceParticipant } from './types';
import { nameIds } from './warnings';

/** An object with a string or number id: an entry the diagram can draw. */
function hasId(value: unknown): value is { id: string | number } {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    const { id } = value as { id?: unknown };

    return typeof id === 'string' || typeof id === 'number';
}

/** The participants a host's data holds, as the diagram reads them: each that is an object with an id; none from what is not a list. */
export function cleanParticipants(participants: unknown): SequenceParticipant[] {
    return Array.isArray(participants) ? (participants.filter(hasId) as SequenceParticipant[]) : [];
}

/**
 * The messages a host's data holds, as the diagram reads them: each that
 * is an object with an id, with only the frames that are objects with an
 * id (none when `frames` is not a list). A message whose frames are all
 * fine is the host's own object, so `onSelect` gets it back as it came.
 */
export function cleanMessages(messages: unknown): SequenceMessage[] {
    if (!Array.isArray(messages)) {
        return [];
    }

    return (messages.filter(hasId) as SequenceMessage[]).map((message) => {
        const frames: unknown = message.frames;

        if (frames === undefined || frames === null || (Array.isArray(frames) && frames.every(hasId))) {
            return message;
        }

        return { ...message, frames: Array.isArray(frames) ? (frames.filter(hasId) as SequenceFrame[]) : [] };
    });
}

/**
 * A sequence as the diagram reads it, once, before it works out columns,
 * messages and frames: a list that is not an array is empty, and an entry
 * that is not an object with an id is left out, as the run tree leaves out
 * a child that is not one (see `cleanParticipants`, `cleanMessages`).
 */
export function cleanSequence(sequence: unknown): RunSequence {
    const given = (typeof sequence === 'object' && sequence !== null ? sequence : {}) as { participants?: unknown; messages?: unknown };

    return { participants: cleanParticipants(given.participants), messages: cleanMessages(given.messages) };
}

/** The most columns the diagram draws: past it, the rest fold into one "N more" column. */
export const MAX_COLUMNS = 24;

/**
 * A column of the diagram: a participant given, or one of the diagram's own
 * (`implicit`). The diagram's own are the Unknown column (`role: 'unknown'`),
 * where every id a message names that the run does not list is drawn, and
 * the "N more" column (`role: 'more'`), which `holds` the columns past the
 * 23rd. Neither has an id of its own (`''`).
 */
export type SequenceColumn = {
    participant: SequenceParticipant;
    implicit: boolean;
    role?: 'unknown' | 'more';
    holds?: number;
    /** For "N more": the names of the first participants it holds, without bidirectional controls, each cut at 40 characters. */
    names?: string[];
};

/** The most names the "N more" column's description gives, and the most characters of each. */
const MORE_NAMES = 5;
const MORE_NAME_LENGTH = 40;

/**
 * The diagram's columns: the participants in the order given (the first of
 * two with one id), then one Unknown column when a message names an id that
 * no participant has, so a message adds no column of its own. Past 24, the
 * first 23 are drawn and the rest fold into one "N more" column. Ids are
 * compared as strings, so a number and its string are one id.
 */
export function sequenceColumns(sequence: RunSequence): SequenceColumn[] {
    const columns: SequenceColumn[] = [];
    const listed = new Set<string>();

    for (const participant of sequence.participants) {
        const id = String(participant.id);

        if (!listed.has(id)) {
            listed.add(id);
            columns.push({ participant, implicit: false });
        }
    }

    if (sequence.messages.some((message) => !listed.has(String(message.from)) || !listed.has(String(message.to)))) {
        columns.push({
            participant: {
                id: '',
                name: 'Unknown',
                kind: 'external',
                description: 'Each id a message names that the run does not list',
            },
            implicit: true,
            role: 'unknown',
        });
    }

    if (columns.length <= MAX_COLUMNS) {
        return columns;
    }

    const folded = columns.slice(MAX_COLUMNS - 1);
    const names = folded.slice(0, MORE_NAMES).map(({ participant }) => cutText(plainText(nodeName(participant)), MORE_NAME_LENGTH));
    const others = folded.length - names.length;

    return [
        ...columns.slice(0, MAX_COLUMNS - 1),
        {
            participant: {
                id: '',
                name: `${folded.length.toLocaleString('en-US')} more`,
                kind: 'external',
                description: others > 0 ? `${names.join(', ')}, and ${others.toLocaleString('en-US')} others` : names.join(', '),
            },
            implicit: true,
            role: 'more',
            holds: folded.length,
            names,
        },
    ];
}

/**
 * Finds the column an id is drawn in: its own, else the "N more" column for
 * a participant folded into it, else the Unknown column (or "N more", when
 * Unknown is folded too) for an id the run does not list.
 */
export function columnFinder(sequence: RunSequence, columns: readonly SequenceColumn[]): (id: string) => number {
    const drawn = new Map<string, number>();
    let unknown = -1;
    let more = -1;

    columns.forEach((column, index) => {
        if (column.role === 'unknown') {
            unknown = index;
        } else if (column.role === 'more') {
            more = index;
        } else {
            drawn.set(String(column.participant.id), index);
        }
    });

    const listed = new Set(sequence.participants.map((participant) => String(participant.id)));
    const fallback = more >= 0 ? more : 0;

    return (id: string) => {
        const key = String(id);
        const own = drawn.get(key);

        if (own !== undefined) {
            return own;
        }

        if (listed.has(key)) {
            return fallback;
        }

        return unknown >= 0 ? unknown : fallback;
    };
}

/**
 * The first message of each id, in the order given, a new array, and the
 * ids given more than once, each once. Ids are meant to be unique; where
 * two share one, the later is left out, as the run tree keeps the first
 * node of an id, so every lookup by id finds the row drawn. A number and
 * its string are one id.
 */
export function firstMessages(messages: readonly SequenceMessage[]): { messages: SequenceMessage[]; duplicates: string[] } {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    const kept = messages.filter((message) => {
        const id = String(message.id);

        if (seen.has(id)) {
            repeated.add(id);

            return false;
        }

        seen.add(id);

        return true;
    });

    return { messages: kept, duplicates: [...repeated] };
}

/** The first message of each id, in the order given (see `firstMessages`). */
export function uniqueMessages(messages: readonly SequenceMessage[]): SequenceMessage[] {
    return firstMessages(messages).messages;
}

/**
 * The development warning for ids given more than once (see
 * `firstMessages`), by the run views' shared rules (`nameIds`): it names the
 * first 20, its controls written as escapes, and counts the rest. Call it
 * only outside production (`isDevelopment`).
 */
export function duplicateWarning(ids: readonly string[]): string {
    return `SequenceDiagram: ${nameIds(ids)} ${ids.length === 1 ? 'is an id' : 'are ids'} of more than one message. Each id keeps its first message; the later ones are left out.`;
}

/**
 * The messages in time order, a new array. Messages sent at the same moment
 * keep the order given, and one with no moment (or one that cannot be read)
 * stays right after the message given before it.
 */
export function orderMessages(messages: readonly SequenceMessage[]): SequenceMessage[] {
    let previous = Number.NEGATIVE_INFINITY;
    const keyed = messages.map((message, index) => {
        const ms = toMs(message.at);

        if (ms !== null) {
            previous = ms;
        }

        return { message, index, ms: ms ?? previous };
    });

    keyed.sort((a, b) => a.ms - b.ms || a.index - b.index);

    return keyed.map(({ message }) => message);
}

/** The earliest moment a message was sent, in epoch milliseconds, or null when none says. */
export function sequenceStart(messages: readonly SequenceMessage[]): number | null {
    let start: number | null = null;

    for (const message of messages) {
        const ms = toMs(message.at);

        if (ms !== null && (start === null || ms < start)) {
            start = ms;
        }
    }

    return start;
}

/** The most frames drawn round one message: past it, a "+N frames" tag says how many more. */
export const MAX_FRAMES = 8;

/**
 * A frame drawn round rows `firstRow` to `lastRow` and columns `fromColumn`
 * to `toColumn`, `depth` frames deep (0 for an outermost one, 7 at most).
 */
export type FrameRun = {
    frame: SequenceFrame;
    depth: number;
    firstRow: number;
    lastRow: number;
    fromColumn: number;
    toColumn: number;
};

/**
 * A frame's piece on one row: whether its top (and tab) or its bottom is on
 * this row, and, among the tops and the bottoms on the row, which one it is
 * from the outermost, so the tabs and bottoms stack.
 */
export type FramePiece = { run: FrameRun; opens: boolean; closes: boolean; top: number; bottom: number };

/** The frames on one row, outermost first: how many open and close on it, and how many more frames its message lists than are drawn. */
export type FrameRow = { pieces: FramePiece[]; opening: number; closing: number; more: number };

/** The frames a message is drawn in: the first of each id, at most 8, and how many more it lists. */
export function messageFrames(message: SequenceMessage): { frames: SequenceFrame[]; more: number } {
    /* Read as `cleanMessages` reads them: a list's entries that are objects with an id. */
    const all = Array.isArray(message.frames) ? (message.frames.filter(hasId) as SequenceFrame[]) : [];

    if (all.length === 0) {
        return { frames: [], more: 0 };
    }

    const seen = new Set<string>();
    const frames: SequenceFrame[] = [];

    for (const frame of all) {
        const id = String(frame.id);

        if (!seen.has(id)) {
            seen.add(id);

            if (frames.length < MAX_FRAMES) {
                frames.push(frame);
            }
        }
    }

    return { frames, more: seen.size - frames.length };
}

/**
 * The frames to draw round `rows` (in the order drawn), and each row's
 * pieces of them, worked out once. A frame is drawn round each stretch of
 * adjacent rows whose message lists it among its first 8, across the
 * columns those messages join; where other rows break a stretch, each
 * stretch is a frame of its own.
 *
 * Depths are lanes: a frame keeps its depth for its whole stretch, and a
 * new one takes the shallowest depth no open frame holds, below every frame
 * its message lists before it. So frames that cross without nesting each
 * have a depth of their own, and none is deeper than the eighth: past it,
 * frames share the eighth. `columnOf` gives a participant's column.
 */
export function frameLayout(
    rows: readonly SequenceMessage[],
    columnOf: (id: string) => number,
): { runs: FrameRun[]; byRow: FrameRow[] } {
    const runs: FrameRun[] = [];
    const mores: number[] = [];
    /* The last row each depth is held to, by the frames open on the row before. */
    const held: number[] = [];
    let open = new Map<string, FrameRun>();

    rows.forEach((row, index) => {
        const { frames, more } = messageFrames(row);
        const from = columnOf(row.from);
        const to = columnOf(row.to);
        const low = Math.min(from, to);
        const high = Math.max(from, to);
        const here = new Map<string, FrameRun>();

        mores.push(more);

        for (const frame of frames) {
            const run = open.get(String(frame.id));

            if (run) {
                run.lastRow = index;
                run.fromColumn = Math.min(run.fromColumn, low);
                run.toColumn = Math.max(run.toColumn, high);
                held[run.depth] = index;
                here.set(String(frame.id), run);
            }
        }

        let floor = 0;

        for (const frame of frames) {
            let run = here.get(String(frame.id));

            if (!run) {
                let depth = Math.min(floor, MAX_FRAMES - 1);

                while (depth < MAX_FRAMES - 1 && (held[depth] ?? -1) >= index) {
                    depth += 1;
                }

                run = { frame, depth, firstRow: index, lastRow: index, fromColumn: low, toColumn: high };
                held[depth] = index;
                here.set(String(frame.id), run);
                runs.push(run);
            }

            floor = Math.max(floor, run.depth + 1);
        }

        open = here;
    });

    runs.sort((a, b) => a.firstRow - b.firstRow || a.depth - b.depth);

    const byRow: FrameRow[] = rows.map((_, index) => ({ pieces: [], opening: 0, closing: 0, more: mores[index] }));

    for (const run of runs) {
        for (let index = run.firstRow; index <= run.lastRow; index += 1) {
            const row = byRow[index];
            const opens = index === run.firstRow;
            const closes = index === run.lastRow;

            row.pieces.push({ run, opens, closes, top: opens ? row.opening : 0, bottom: 0 });

            if (opens) {
                row.opening += 1;
            }
        }
    }

    /* Runs come shallowest first within a first row, so the tops are counted in order; the bottoms are counted by depth here. */
    for (const row of byRow) {
        row.pieces.sort((a, b) => a.run.depth - b.run.depth);

        for (const piece of row.pieces) {
            if (piece.closes) {
                piece.bottom = row.closing;
                row.closing += 1;
            }
        }
    }

    return { runs, byRow };
}

/** The frames to draw round `rows`: see `frameLayout`. */
export function frameRuns(rows: readonly SequenceMessage[], columnOf: (id: string) => number): FrameRun[] {
    return frameLayout(rows, columnOf).runs;
}

/*
 | A Map, not an object: a frame's kind comes from a host's data, and one
 | named `__proto__` or `constructor` must find nothing, not a key of
 | Object's own.
 */
const FRAME_PHRASES: ReadonlyMap<string, string> = new Map([
    ['parallel', 'in parallel'],
    ['loop', 'in a loop'],
    ['retry', 'in a retry'],
]);

/** The most characters of a kind's own name shown for a kind the library does not know, as for a status. */
const UNKNOWN_KIND_LENGTH = 40;

/**
 * A kind the library does not know (a newer server's), as it is shown: its
 * own name, cut at 40 characters and without bidirectional controls.
 */
export function unknownKindName(kind: string): string {
    return cutText(plainText(String(kind)), UNKNOWN_KIND_LENGTH);
}

/**
 * A frame as a phrase: `in parallel: Verify branches`, or `in a loop` with
 * no label. A frame of a kind the library does not know is `in a batch
 * frame`, by its kind's own name.
 */
export function framePhrase(frame: SequenceFrame): string {
    const phrase = FRAME_PHRASES.get(frame.kind) ?? `in a ${unknownKindName(frame.kind)} frame`;
    const label = dataText(frame.label);

    return label ? `${phrase}: ${label}` : phrase;
}

/** Ends `text` with a full stop, unless it already ends a sentence. */
function sentence(text: string): string {
    return /[.?!]$/.test(text) ? text : `${text}.`;
}

export type DescribeMessageOptions = {
    /** A participant's name, by id. */
    nameOf: (id: string) => string;
    /** When the sequence started (see `sequenceStart`), or null. */
    start: number | null;
    /** Now, or null while there is none (see `useNow`), when a live message says no length. */
    now: number | null;
    timeZone?: string;
    /** When the call this message replies to was sent, or null. */
    replied: number | null;
};

/**
 * A message as a screen reader hears it, in the order a person asks: who to
 * whom, a call or a reply, what it said, when (the time of day, how far into
 * the sequence, and for a reply how long after its call), how it ended or
 * how long it has gone on while live (once there is a now), and the frames
 * it is in (the 8 drawn, and how many more). The names, label, detail and
 * frame labels are the host's text, written as text even when they are not
 * strings (see `dataText`), and a message with no label says none. The
 * words leave out their bidirectional controls, which would reorder
 * whatever is read after them.
 */
export function describeMessage(message: SequenceMessage, options: DescribeMessageOptions): string {
    const { nameOf, start, now, timeZone, replied } = options;
    const to = message.to === message.from ? 'itself' : nameOf(message.to);
    const kind = message.kind ?? 'call';
    const said = kind === 'call' || kind === 'reply' ? kind : unknownKindName(kind);
    const label = dataText(message.label);
    const parts = [sentence(`${nameOf(message.from)} to ${to}, ${said}${label ? `: ${label}` : ''}`)];
    const ms = toMs(message.at);

    if (ms !== null) {
        const when = [formatClockTime(ms, timeZone)];

        if (start !== null) {
            when.push(ms === start ? 'at the start' : `${formatDuration(ms - start)} in`);
        }

        if (replied !== null) {
            when.push(`${formatDuration(ms - replied)} after its call`);
        }

        parts.push(sentence(when.join(', ')));
    }

    const status = message.status ?? 'done';
    const live = ms !== null && now !== null && isLive(status) ? ` for ${formatDuration(now - ms)}` : '';

    const detail = dataText(message.detail);

    parts.push(sentence(`${statusLabel(status)}${live}${detail ? `: ${detail}` : ''}`));

    const { frames, more } = messageFrames(message);

    if (frames.length > 0) {
        const others = more > 0 ? `; and ${more.toLocaleString('en-US')} more ${more === 1 ? 'frame' : 'frames'}` : '';
        const phrases = `${frames.map(framePhrase).join('; ')}${others}`;

        parts.push(sentence(phrases.charAt(0).toUpperCase() + phrases.slice(1)));
    }

    return plainText(parts.join(' '));
}
