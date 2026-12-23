import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { describeMessage } from '../../lib/runs/sequence';
import type { RunSequence, SequenceMessage, SequenceParticipant } from '../../lib/runs/types';
import { SequenceDiagram } from './sequence-diagram';
import { releaseSequence } from './sequence-fixtures';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const worker = (id: string): SequenceParticipant => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), kind: 'worker' });

const message = (id: string, from: string, to: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from,
    to,
    label: id,
    at: at(0),
    ...extra,
});

const three = (...messages: SequenceMessage[]): RunSequence => ({
    participants: [worker('edit'), worker('verify'), worker('publish')],
    messages,
});

const row = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;
const classes = (element: Element | null) => (element?.getAttribute('class') ?? '').split(' ');

describe('SequenceDiagram layout', () => {
    /*
     | A head's screen-reader text is `sr-only`, which is absolutely placed:
     | each head is positioned, so that text stays inside the scrolling box
     | and a wide diagram does not widen the host's page.
     */
    it('positions each participant’s head, so its screen-reader text stays in the scrolling box', () => {
        render(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} />);

        const heads = [...document.querySelectorAll('[data-participant-id]')];

        expect(heads.length).toBeGreaterThan(0);
        expect(heads.filter((head) => !classes(head).includes('relative'))).toEqual([]);
    });

    it('gives a message to itself a line of its own for its buttons, clear of its status, time and detail', () => {
        render(
            <SequenceDiagram
                sequence={three(message('self', 'verify', 'verify', { status: 'needs-person', detail: 'Reading 14 files' }))}
                now={T0 + 75_000}
                onAnswer={vi.fn()}
                onSteer={vi.fn()}
            />,
        );

        const meta = row('self').querySelector('[data-part="meta"]');

        expect(classes(meta)).toContain('flex-wrap');
        expect(classes(row('self').querySelector('[data-part="actions"]'))).toContain('basis-full');
    });

    it('lets a frame’s tab take the pointer, so its full label shows on hover, and says that label in the row’s words', () => {
        const label = `Until every link in the release notes answers, ${'and then some, '.repeat(5)}done`;

        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify', { frames: [{ id: 'l', kind: 'loop', label }] }))} now={T0} />);

        const tab = row('a').querySelector('[data-part="frame-tab"]')!;

        expect(classes(tab)).toContain('pointer-events-auto');
        /* The label is set apart (U+2068 … U+2069), as #26's titles set the host's text apart. */
        expect(tab).toHaveAttribute('title', `loop · \u2068${label}\u2069`);
        expect(row('a')).toHaveTextContent(`In a loop: ${label}.`);
    });

    it('keys the running line and the faint line of a message stopped or not started', () => {
        const { container } = render(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} />);
        const legend = container.querySelector('[data-slot="sequence-legend"]')!;

        expect(legend).toHaveTextContent('Running');
        expect(legend).toHaveTextContent('Stopped or not started');
    });
});

describe('describeMessage of a kind it does not know', () => {
    /* A message's kind, as a frame's and a participant's, is cut at 40 characters with an ellipsis. */
    it('cuts the kind’s own name at 40 characters', () => {
        const words = describeMessage(message('a', 'edit', 'verify', { kind: 'x'.repeat(300) as SequenceMessage['kind'], at: undefined }), {
            nameOf: (id) => id,
            start: null,
            now: null,
            replied: null,
        });

        expect(words.length).toBeLessThan(120);
        expect(words).toContain(`${'x'.repeat(39)}…`);
    });
});
