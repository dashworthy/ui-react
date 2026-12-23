import { formatClockTime, formatDuration } from './format';
import { isLive, statusLabel } from './status';
import { cutText, plainText } from './text';
import { toMs } from './time';
import type { RunSequence, SequenceFrame, SequenceMessage, SequenceParticipant } from './types';

/** A column of the diagram: a participant given, or one a message names that was not given (`implicit`). */
export type SequenceColumn = {
    participant: SequenceParticipant;
    implicit: boolean;
};

/**
 * The diagram's columns: the participants in the order given (the first of
 * two with one id), then, for each id a message names that no participant
 * has, a column named by that id, in the order the messages first name them,
 * so no message is left without its ends.
 */
export function sequenceColumns(sequence: RunSequence): SequenceColumn[] {
    const columns: SequenceColumn[] = [];
    const seen = new Set<string>();

    for (const participant of sequence.participants) {
        if (!seen.has(participant.id)) {
            seen.add(participant.id);
            columns.push({ participant, implicit: false });
        }
    }

    for (const message of sequence.messages) {
        for (const id of [message.from, message.to]) {
            if (!seen.has(id)) {
                seen.add(id);
                columns.push({ participant: { id, name: id, kind: 'external' }, implicit: true });
            }
        }
    }

    return columns;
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

/**
 * A frame drawn round rows `firstRow` to `lastRow` and columns `fromColumn`
 * to `toColumn`, `depth` frames deep (0 for an outermost one).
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
 * The frames to draw round `rows` (in the order drawn): one round each
 * stretch of adjacent rows that carry a frame, across the columns their
 * messages join. Frames come outermost first, as each message lists them;
 * where other rows break a frame's stretch, each stretch is a frame of its
 * own. `columnOf` gives a participant's column.
 */
export function frameRuns(rows: readonly SequenceMessage[], columnOf: (id: string) => number): FrameRun[] {
    const runs: FrameRun[] = [];
    const open = new Map<string, FrameRun>();

    rows.forEach((row, index) => {
        const frames = row.frames ?? [];
        const here = new Set(frames.map((frame) => frame.id));

        for (const id of [...open.keys()]) {
            if (!here.has(id)) {
                open.delete(id);
            }
        }

        const columns = [columnOf(row.from), columnOf(row.to)];

        frames.forEach((frame, depth) => {
            let run = open.get(frame.id);

            if (!run) {
                run = {
                    frame,
                    depth,
                    firstRow: index,
                    lastRow: index,
                    fromColumn: Math.min(...columns),
                    toColumn: Math.max(...columns),
                };
                open.set(frame.id, run);
                runs.push(run);
            }

            run.lastRow = index;
            run.fromColumn = Math.min(run.fromColumn, ...columns);
            run.toColumn = Math.max(run.toColumn, ...columns);
        });
    });

    return runs.sort((a, b) => a.firstRow - b.firstRow || a.depth - b.depth);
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

    return frame.label ? `${phrase}: ${frame.label}` : phrase;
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
 * it is in. The names, label, detail and frame labels are the host's text:
 * the words leave out their bidirectional controls, which would reorder
 * whatever is read after them.
 */
export function describeMessage(message: SequenceMessage, options: DescribeMessageOptions): string {
    const { nameOf, start, now, timeZone, replied } = options;
    const to = message.to === message.from ? 'itself' : nameOf(message.to);
    const parts = [sentence(`${nameOf(message.from)} to ${to}, ${message.kind ?? 'call'}: ${message.label}`)];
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

    parts.push(sentence(`${statusLabel(status)}${live}${message.detail ? `: ${message.detail}` : ''}`));

    const frames = message.frames ?? [];

    if (frames.length > 0) {
        const phrases = frames.map(framePhrase).join('; ');

        parts.push(sentence(phrases.charAt(0).toUpperCase() + phrases.slice(1)));
    }

    return plainText(parts.join(' '));
}
