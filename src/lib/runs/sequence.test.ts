import { describe, expect, it } from 'vitest';
import { describeMessage, frameRuns, orderMessages, sequenceColumns, sequenceStart } from './sequence';
import type { RunSequence, SequenceFrame, SequenceMessage, SequenceParticipant } from './types';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const person: SequenceParticipant = { id: 'you', name: 'You', kind: 'person' };
const edit: SequenceParticipant = { id: 'edit', name: 'Edit', kind: 'worker' };
const verify: SequenceParticipant = { id: 'verify', name: 'Verify', kind: 'worker' };

const message = (id: string, from: string, to: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from,
    to,
    label: id,
    ...extra,
});

const par: SequenceFrame = { id: 'par', kind: 'parallel', label: 'Verify branches' };
const loop: SequenceFrame = { id: 'loop', kind: 'loop', label: 'Until the links pass' };

describe('sequenceColumns', () => {
    it('takes the participants in the order given', () => {
        const sequence: RunSequence = { participants: [person, edit, verify], messages: [] };

        expect(sequenceColumns(sequence)).toEqual([
            { participant: person, implicit: false },
            { participant: edit, implicit: false },
            { participant: verify, implicit: false },
        ]);
    });

    it('keeps the first of two participants given the same id', () => {
        const sequence: RunSequence = {
            participants: [edit, { ...edit, name: 'Edit again' }],
            messages: [],
        };

        expect(sequenceColumns(sequence).map((column) => column.participant.name)).toEqual(['Edit']);
    });

    /*
     | A message may name someone the app left out of the participants. The
     | diagram still draws it, rather than dropping what the data holds, in one
     | Unknown column at the end that every such id shares, so a message adds
     | no column of its own (the words still name each by its id).
     */
    it('adds one Unknown column for every id a message names that no participant has', () => {
        const sequence: RunSequence = {
            participants: [edit],
            messages: [message('a', 'edit', 'docs-build'), message('b', 'docs-build', 'other-run')],
        };

        expect(sequenceColumns(sequence)).toEqual([
            { participant: edit, implicit: false },
            {
                participant: {
                    id: '',
                    name: 'Unknown',
                    kind: 'external',
                    description: 'Each id a message names that the run does not list',
                },
                implicit: true,
                role: 'unknown',
            },
        ]);
    });
});

describe('orderMessages', () => {
    it('puts the messages in time order', () => {
        const messages = [
            message('c', 'edit', 'verify', { at: at(30) }),
            message('a', 'edit', 'verify', { at: at(10) }),
            message('b', 'verify', 'edit', { at: at(20) }),
        ];

        expect(orderMessages(messages).map((row) => row.id)).toEqual(['a', 'b', 'c']);
    });

    it('keeps the order given between messages sent at the same moment', () => {
        const messages = [
            message('first', 'edit', 'verify', { at: at(10) }),
            message('second', 'edit', 'verify', { at: at(10) }),
            message('third', 'edit', 'verify', { at: at(10) }),
        ];

        expect(orderMessages(messages).map((row) => row.id)).toEqual(['first', 'second', 'third']);
    });

    /*
     | A message with no moment, or one that cannot be read, has nothing to
     | sort by: it stays right after the message given before it.
     */
    it('keeps a message with no moment right after the one given before it', () => {
        const messages = [
            message('late', 'edit', 'verify', { at: at(50) }),
            message('no-time', 'verify', 'edit'),
            message('early', 'edit', 'verify', { at: at(10) }),
            message('unreadable', 'verify', 'edit', { at: 'not a time' }),
        ];

        expect(orderMessages(messages).map((row) => row.id)).toEqual(['early', 'unreadable', 'late', 'no-time']);
    });

    it('leaves the messages given unchanged', () => {
        const messages = [message('b', 'edit', 'verify', { at: at(20) }), message('a', 'edit', 'verify', { at: at(10) })];

        orderMessages(messages);

        expect(messages.map((row) => row.id)).toEqual(['b', 'a']);
    });
});

describe('sequenceStart', () => {
    it('is the earliest moment a message was sent', () => {
        expect(
            sequenceStart([message('a', 'edit', 'verify', { at: at(20) }), message('b', 'edit', 'verify', { at: at(5) })]),
        ).toBe(T0 + 5_000);
    });

    it('is null when no message says when it was sent', () => {
        expect(sequenceStart([message('a', 'edit', 'verify')])).toBeNull();
        expect(sequenceStart([])).toBeNull();
    });
});

describe('frameRuns', () => {
    const columns = ['you', 'edit', 'verify', 'check-links'];
    const columnOf = (id: string) => columns.indexOf(id);

    it('draws no frames for messages in none', () => {
        expect(frameRuns([message('a', 'edit', 'verify')], columnOf)).toEqual([]);
    });

    /*
     | A frame is drawn round the adjacent rows that carry it, and across the
     | columns its messages join: from the leftmost to the rightmost.
     */
    it('spans the adjacent rows that carry a frame, and the columns their messages join', () => {
        const rows = [
            message('before', 'you', 'edit'),
            message('a', 'edit', 'verify', { frames: [par] }),
            message('b', 'check-links', 'verify', { frames: [par] }),
            message('after', 'verify', 'edit'),
        ];

        expect(frameRuns(rows, columnOf)).toEqual([
            { frame: par, depth: 0, firstRow: 1, lastRow: 2, fromColumn: 1, toColumn: 3 },
        ]);
    });

    /*
     | Frames are listed outermost first. An inner frame sits inside the
     | outer one, which spans every column the inner one does.
     */
    it('nests a frame inside the one listed before it', () => {
        const rows = [
            message('a', 'edit', 'verify', { frames: [loop] }),
            message('b', 'verify', 'check-links', { frames: [loop, par] }),
            message('c', 'check-links', 'verify', { frames: [loop, par] }),
            message('d', 'verify', 'edit', { frames: [loop] }),
        ];

        expect(frameRuns(rows, columnOf)).toEqual([
            { frame: loop, depth: 0, firstRow: 0, lastRow: 3, fromColumn: 1, toColumn: 3 },
            { frame: par, depth: 1, firstRow: 1, lastRow: 2, fromColumn: 2, toColumn: 3 },
        ]);
    });

    /*
     | A frame's rows should be adjacent. Where other rows come between, each
     | stretch of it is drawn as a frame of its own rather than one frame
     | round rows that are not in it.
     */
    it('draws a frame broken by other rows as one frame per stretch', () => {
        const rows = [
            message('a', 'edit', 'verify', { frames: [par] }),
            message('between', 'you', 'edit'),
            message('b', 'edit', 'verify', { frames: [par] }),
        ];

        expect(frameRuns(rows, columnOf)).toEqual([
            { frame: par, depth: 0, firstRow: 0, lastRow: 0, fromColumn: 1, toColumn: 2 },
            { frame: par, depth: 0, firstRow: 2, lastRow: 2, fromColumn: 1, toColumn: 2 },
        ]);
    });

    it('frames a message sent to itself in its one column', () => {
        expect(frameRuns([message('a', 'verify', 'verify', { frames: [loop] })], columnOf)).toEqual([
            { frame: loop, depth: 0, firstRow: 0, lastRow: 0, fromColumn: 2, toColumn: 2 },
        ]);
    });
});

describe('describeMessage', () => {
    const names = (id: string) => ({ you: 'You', edit: 'Edit', verify: 'Verify' })[id] ?? id;
    const describe_ = (row: SequenceMessage, extra: Partial<Parameters<typeof describeMessage>[1]> = {}) =>
        describeMessage(row, { nameOf: names, start: T0, now: T0 + 600_000, timeZone: 'UTC', replied: null, ...extra });

    it('says who sent what to whom, as a call, when and how it ended', () => {
        expect(describe_(message('a', 'edit', 'verify', { label: 'Run checks', at: at(65) }))).toBe(
            'Edit to Verify, call: Run checks. 2:01:05 PM, 1m 05s in. Done.',
        );
    });

    it('says a reply is a reply, and how long after its call it came', () => {
        expect(
            describe_(message('b', 'verify', 'edit', { label: 'Passed', kind: 'reply', replyTo: 'a', at: at(70) }), {
                replied: T0 + 65_000,
            }),
        ).toBe('Verify to Edit, reply: Passed. 2:01:10 PM, 1m 10s in, 5s after its call. Done.');
    });

    it('says a message sent to itself is sent to itself', () => {
        expect(describe_(message('a', 'verify', 'verify', { label: 'Retry', at: at(0) }))).toBe(
            'Verify to itself, call: Retry. 2:00:00 PM, at the start. Done.',
        );
    });

    it('gives a failure and its detail', () => {
        expect(
            describe_(
                message('a', 'verify', 'check-links', {
                    label: 'check-links',
                    status: 'failed',
                    detail: 'Exit code 1',
                    at: at(10),
                }),
            ),
        ).toBe('Verify to check-links, call: check-links. 2:00:10 PM, 10s in. Failed: Exit code 1.');
    });

    it('says how long a live message has gone on, as of now', () => {
        expect(
            describe_(message('a', 'verify', 'you', { label: 'Sign off?', status: 'needs-person', at: at(540) }), {
                now: T0 + 600_000,
            }),
        ).toBe('Verify to You, call: Sign off? 2:09:00 PM, 9m 00s in. Needs you for 1m 00s.');
    });

    /* On a server, and while the page hydrates, there is no now (see `useNow`): a live message says no length. */
    it('says no length of a live message while there is no now', () => {
        expect(
            describe_(message('a', 'verify', 'you', { label: 'Sign off?', status: 'needs-person', at: at(540) }), {
                now: null,
            }),
        ).toBe('Verify to You, call: Sign off? 2:09:00 PM, 9m 00s in. Needs you.');
    });

    it('names the frames a message is in, outermost first', () => {
        expect(describe_(message('a', 'edit', 'verify', { label: 'Go', at: at(0), frames: [loop, par] }))).toBe(
            'Edit to Verify, call: Go. 2:00:00 PM, at the start. Done. In a loop: Until the links pass; in parallel: Verify branches.',
        );
    });

    it('names a frame with no label by its kind alone', () => {
        expect(
            describe_(message('a', 'edit', 'verify', { label: 'Go', frames: [{ id: 'r', kind: 'retry' }] }), {
                start: null,
            }),
        ).toBe('Edit to Verify, call: Go. Done. In a retry.');
    });

    it('names a frame of a kind it does not know by the kind’s own name, and a status by its own', () => {
        expect(
            describe_(
                message('a', 'edit', 'verify', {
                    label: 'Go',
                    status: 'paused' as SequenceMessage['status'],
                    frames: [{ id: 'b', kind: '__proto__' as SequenceFrame['kind'] }],
                }),
                { start: null },
            ),
        ).toBe('Edit to Verify, call: Go. paused. In a __proto__ frame.');
    });

    it('leaves out the time of a message that does not say when it was sent', () => {
        expect(describe_(message('a', 'edit', 'verify', { label: 'Go' }))).toBe('Edit to Verify, call: Go. Done.');
    });
});
