import { describe, expect, it } from 'vitest';
import * as sequence from './sequence';
import type { RunSequence, SequenceFrame, SequenceMessage, SequenceParticipant } from './types';

/*
 | What the diagram draws is bounded by what it shows: one Unknown column
 | for every id the run does not list, 24 columns at most, the first message
 | of each id, and 8 frames a message at most, at depths that never cross.
 */

const worker = (id: string): SequenceParticipant => ({ id, name: id, kind: 'worker' });

const message = (id: string, from: string, to: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from,
    to,
    label: id,
    ...extra,
});

/* Read through the module, so a helper not written yet fails its own test and no other. */
const api = sequence as unknown as Record<string, (...args: unknown[]) => unknown>;

describe('sequenceColumns, bounded', () => {
    it('draws every id the run does not list in one Unknown column', () => {
        const data: RunSequence = {
            participants: [worker('a'), worker('b')],
            messages: Array.from({ length: 500 }, (_, index) => message(`m${index}`, `x${index}`, `y${index}`)),
        };
        const columns = sequence.sequenceColumns(data);

        expect(columns).toHaveLength(3);
        expect(columns[2]).toMatchObject({ implicit: true, role: 'unknown', participant: { name: 'Unknown' } });
    });

    it('draws at most 24 columns, the 24th holding the rest', () => {
        const data: RunSequence = { participants: Array.from({ length: 40 }, (_, index) => worker(`p${index}`)), messages: [message('m', 'p0', 'stray')] };
        const columns = sequence.sequenceColumns(data);

        expect(columns).toHaveLength(24);
        expect(columns[23]).toMatchObject({ implicit: true, role: 'more', holds: 18, participant: { name: '18 more' } });
    });

    it('finds each id’s column: its own, the one it is folded into, or Unknown', () => {
        const data: RunSequence = {
            participants: Array.from({ length: 30 }, (_, index) => worker(`p${index}`)),
            messages: [message('m', 'p0', 'stray')],
        };
        const columnOf = api.columnFinder(data, sequence.sequenceColumns(data)) as (id: string) => number;

        expect(columnOf('p0')).toBe(0);
        expect(columnOf('p22')).toBe(22);
        expect(columnOf('p29')).toBe(23);
        expect(columnOf('stray')).toBe(23);
    });
});

describe('uniqueMessages', () => {
    it('keeps the first message of each id, a number and its string being one id', () => {
        const messages = [
            message('a', 'x', 'y', { label: 'first' }),
            message('b', 'x', 'y'),
            message('a', 'x', 'y', { label: 'again' }),
            { ...message('5', 'x', 'y'), id: 5 as unknown as string },
            message('5', 'x', 'y', { label: 'five again' }),
        ];

        expect((api.uniqueMessages(messages) as SequenceMessage[]).map((one) => one.label)).toEqual(['first', 'b', '5']);
    });
});

describe('frameRuns, bounded', () => {
    const columnOf = () => 0;
    const nested = (count: number): SequenceFrame[] => Array.from({ length: count }, (_, index) => ({ id: `f${index}`, kind: 'loop' }));

    it('draws at most 8 frames round one message', () => {
        const runs = sequence.frameRuns([message('m', 'a', 'b', { frames: nested(20_000) })], columnOf);

        expect(runs).toHaveLength(8);
        expect(Math.max(...runs.map((run) => run.depth))).toBe(7);
    });

    it('gives frames that cross without nesting depths of their own', () => {
        const p: SequenceFrame = { id: 'p', kind: 'parallel' };
        const l: SequenceFrame = { id: 'l', kind: 'loop' };
        const runs = sequence.frameRuns(
            [message('1', 'a', 'b', { frames: [p] }), message('2', 'a', 'b', { frames: [l, p] }), message('3', 'a', 'b', { frames: [l] })],
            columnOf,
        );

        expect(runs.map((run) => [run.frame.id, run.depth])).toEqual([
            ['p', 0],
            ['l', 1],
        ]);
    });

    it('never draws a frame deeper than the eighth, however many cross', () => {
        /* Twelve frames, each opening a row later than the one before and all still open on row 12. */
        const rows = Array.from({ length: 12 }, (_, index) =>
            message(`${index}`, 'a', 'b', { frames: Array.from({ length: index + 1 }, (_, frame) => ({ id: `c${frame}`, kind: 'loop' as const })).reverse() }),
        );
        const runs = sequence.frameRuns(rows, columnOf);

        expect(Math.max(...runs.map((run) => run.depth))).toBeLessThanOrEqual(7);
    });

    it('says at most 8 frames of a message in words, and how many more', () => {
        const words = sequence.describeMessage(message('m', 'a', 'b', { frames: nested(20) }), {
            nameOf: (id) => id,
            start: null,
            now: null,
            replied: null,
        });

        expect(words.match(/in a loop/gi)).toHaveLength(8);
        expect(words).toContain('and 12 more frames');
    });
});
