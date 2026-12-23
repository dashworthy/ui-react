import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { RunSequence, SequenceFrame, SequenceMessage, SequenceParticipant } from '../../lib/runs/types';
import { SequenceDiagram } from './sequence-diagram';

/*
 | A sequence is a host's data, and may hold as many messages, participants
 | and frames as the host sends. What the diagram draws grows with what it
 | shows, never with messages × columns: the lifelines are one layer behind
 | the rows, every id the run does not list shares one Unknown column, the
 | columns stop at 24 and the rows at 2,000, and a message draws at most 8
 | frames.
 */

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const worker = (id: string): SequenceParticipant => ({ id, name: id, kind: 'worker' });

const message = (id: string, from: string, to: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from,
    to,
    label: id,
    at: at(0),
    ...extra,
});

const heads = () => [...document.querySelectorAll<HTMLElement>('[data-participant-id]')];
const rows = () => document.querySelectorAll('[data-message-id]');
const row = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;
const frames = (id: string) => row(id).querySelectorAll<HTMLElement>('[data-part="frame"]');

/** `count` messages, each between two ids no participant has. */
const strays = (count: number): RunSequence => ({
    participants: [worker('a'), worker('b')],
    messages: Array.from({ length: count }, (_, index) => message(`m${index}`, `from-${index}`, `to-${index}`)),
});

describe('SequenceDiagram size', () => {
    it('draws one lifeline per column, behind the rows, however many messages there are', () => {
        render(<SequenceDiagram sequence={strays(150)} now={T0} />);

        const lifelines = document.querySelectorAll('[data-part="lifeline"]');

        expect(heads().length).toBeLessThanOrEqual(24);
        expect(lifelines.length).toBe(heads().length);
        expect(row('m0').querySelector('[data-part="lifeline"]')).toBeNull();
    });

    it('draws every id the run does not list against one shared Unknown column', () => {
        render(
            <SequenceDiagram
                sequence={{
                    participants: [worker('a')],
                    messages: [message('m1', 'a', 'docs-build'), message('m2', 'docs-build', 'other-run')],
                }}
                now={T0}
            />,
        );

        expect(heads()).toHaveLength(2);
        expect(heads()[1]).toHaveTextContent('Unknown');
        expect(heads()[1]).toHaveAttribute('data-implicit', 'true');
        /* m2 runs from Unknown to Unknown: a message to itself, in the Unknown column. */
        expect(row('m1').querySelector<HTMLElement>('[data-part="message"]')!.style.gridColumn).toBe('2 / 4');
        expect(row('m2').querySelector<HTMLElement>('[data-part="message"]')!.style.gridColumn).toBe('3 / 4');
        /* The words still name each by its id. */
        expect(row('m2')).toHaveTextContent('docs-build to other-run, call: m2.');
    });

    it('draws at most 24 columns, the rest folded into one "N more" column', () => {
        const participants = Array.from({ length: 40 }, (_, index) => worker(`p${index}`));

        render(
            <SequenceDiagram
                sequence={{ participants, messages: [message('m1', 'p0', 'p39'), message('m2', 'p1', 'p2')] }}
                now={T0}
            />,
        );

        expect(heads()).toHaveLength(24);
        expect(heads()[23]).toHaveTextContent('17 more');
        expect(document.querySelectorAll('[data-part="lifeline"]')).toHaveLength(24);
        expect(row('m1').querySelector<HTMLElement>('[data-part="message"]')!.style.gridColumn).toBe('2 / 26');
        expect(row('m1')).toHaveTextContent('p0 to p39, call: m1.');
    });

    it('draws at most 2,000 rows, then shows the rest 2,000 at a time on request', async () => {
        const sequence: RunSequence = {
            participants: [worker('a'), worker('b')],
            messages: Array.from({ length: 2_500 }, (_, index) => message(`m${index}`, 'a', 'b')),
        };

        render(<SequenceDiagram sequence={sequence} now={T0} />);

        expect(rows()).toHaveLength(2_000);

        await userEvent.click(screen.getByRole('button', { name: 'Show 500 more' }));

        expect(rows()).toHaveLength(2_500);
        expect(screen.queryByRole('button', { name: /^Show .* more$/ })).toBeNull();
    });

    it('keeps what it draws for 500 messages between stray ids to rows plus columns', () => {
        const { container } = render(<SequenceDiagram sequence={strays(500)} now={T0} />);

        expect(heads().length).toBeLessThanOrEqual(24);
        expect(container.querySelectorAll('*').length).toBeLessThan(500 * 30 + 24 * 20);
    });
});

describe('SequenceDiagram frames, bounded', () => {
    const nested = (count: number): SequenceFrame[] =>
        Array.from({ length: count }, (_, index) => ({ id: `f${index}`, kind: 'loop', label: `Loop ${index}` }));

    it('draws at most 8 frames round one message in 20,000, with a tag for the rest', () => {
        render(
            <SequenceDiagram
                sequence={{
                    participants: [worker('a'), worker('b')],
                    messages: [message('m1', 'a', 'b', { frames: nested(20_000) })],
                }}
                now={T0}
            />,
        );

        expect(frames('m1').length).toBeLessThanOrEqual(8);
        expect(row('m1').querySelector('[data-part="more-frames"]')).toHaveTextContent('+19,992 frames');
        expect(Number.parseFloat(row('m1').style.gridTemplateRows)).toBeLessThanOrEqual(12);
    });

    it('caps the inset of 40 nested frames at the eighth', () => {
        render(
            <SequenceDiagram
                sequence={{
                    participants: [worker('a'), worker('b'), worker('c')],
                    messages: [message('m1', 'a', 'c', { frames: nested(40) })],
                }}
                now={T0}
            />,
        );

        const insets = [...frames('m1')].map((frame) => Number.parseFloat(frame.style.marginLeft));

        expect(insets.length).toBe(8);
        expect(Math.max(...insets)).toBeLessThanOrEqual(0.25 + 7 * 0.375);
        expect(row('m1').querySelector('[data-part="more-frames"]')).toHaveTextContent('+32 frames');
    });

    /* Two frames that cross without nesting, P on rows 1 and 2 and L on rows 2 and 3, each take a depth of their own. */
    it('draws crossed frames at depths of their own', () => {
        const p: SequenceFrame = { id: 'p', kind: 'parallel' };
        const l: SequenceFrame = { id: 'l', kind: 'loop' };

        render(
            <SequenceDiagram
                sequence={{
                    participants: [worker('a'), worker('b')],
                    messages: [
                        message('m1', 'a', 'b', { frames: [p] }),
                        message('m2', 'a', 'b', { frames: [l, p] }),
                        message('m3', 'a', 'b', { frames: [l] }),
                    ],
                }}
                now={T0}
            />,
        );

        const depths = [...frames('m2')].map((frame) => frame.dataset.depth);

        expect(depths).toHaveLength(2);
        expect(new Set(depths).size).toBe(2);
    });
});
