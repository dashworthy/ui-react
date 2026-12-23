import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunSequence, SequenceMessage, SequenceParticipant } from '../../lib/runs/types';
import { inShadow } from '../../test-shadow';
import { SequenceDiagram } from './sequence-diagram';

/*
 | A host may hold the diagram in a shadow root, which takes the library's
 | CSS but none of the `@property` rules that set Tailwind's `--tw-*`
 | variables. A border with no style of its own, `ring-*`, `shadow-*` and a
 | one-axis translate each read one of those, and draw nothing, or the
 | wrong thing, there. As #26 did in its own files (D24), each such class
 | here sets its style, outline, box-shadow or translate itself.
 */

const worker = (id: string): SequenceParticipant => ({ id, name: id.toUpperCase(), kind: 'worker' });

const message = (id: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({ id, from: 'a', to: 'b', label: id, ...extra });

const everything = (): RunSequence => ({
    participants: [worker('a'), worker('b')],
    messages: [
        message('m1', { frames: [{ id: 'f', kind: 'loop', label: 'L' }] }),
        message('ask', { status: 'needs-person' }),
        message('broke', { status: 'failed' }),
        message('stray', { from: 'a', to: 'elsewhere' }),
    ],
});

const classes = (element: Element | null) => (element?.getAttribute('class') ?? '').split(/\s+/);

afterEach(() => {
    vi.restoreAllMocks();
});

describe('SequenceDiagram in a shadow root', () => {
    it('gives each border it draws a style of its own: frames, frame tabs and participant heads', () => {
        render(<SequenceDiagram sequence={everything()} onAnswer={vi.fn()} onSteer={vi.fn()} />);

        const styled = (element: Element) => classes(element).some((name) => /^border-(solid|dashed)$/.test(name));
        const heads = [...document.querySelectorAll('[data-participant-id] > div')];

        expect(styled(document.querySelector('[data-part="frame"]')!)).toBe(true);
        expect(styled(document.querySelector('[data-part="frame-tab"]')!)).toBe(true);
        expect(heads).toHaveLength(3);
        expect(heads.filter((head) => !styled(head))).toEqual([]);
    });

    it('marks the selected row with a solid outline of the primary colour, not a ring', () => {
        render(<SequenceDiagram sequence={everything()} onSelect={vi.fn()} selectedId="m1" />);

        const row = document.querySelector('[data-message-id="m1"]')!;

        expect(classes(row)).toEqual(expect.arrayContaining(['outline-solid', '[outline-width:2px]', 'outline-primary']));
        expect(row.getAttribute('class')).not.toMatch(/(^|\s)ring-/);
    });

    it('draws a head’s shadow, and moves an arrowhead and a cross, with values of their own', () => {
        render(<SequenceDiagram sequence={everything()} />);

        const head = document.querySelector('[data-participant-id="a"] > div')!;
        const marks = [...document.querySelectorAll('[data-part="arrowhead"], [data-part="cross"]')];

        expect(head.getAttribute('class')).not.toMatch(/(^|\s)shadow-/);
        expect(classes(head)).toContain('[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]');
        expect(marks.length).toBeGreaterThan(2);
        expect(marks.filter((mark) => /translate-/.test(mark.getAttribute('class') ?? ''))).toEqual([]);
        /* A row's arrowhead and cross sit on its line; the legend's cross is not placed. */
        expect(marks.filter((mark) => mark.closest('[data-message-id]')).every((mark) => classes(mark).includes('[translate:0_-50%]'))).toBe(true);
    });

    it('gives the outline buttons, Reject and Show more, a border style', () => {
        const many = { participants: [worker('a'), worker('b')], messages: [message('ask', { status: 'needs-person' }), ...Array.from({ length: 2_000 }, (_, index) => message(`m${index}`))] };

        render(<SequenceDiagram sequence={many} onAnswer={vi.fn()} />);

        const reject = screen.getByRole('button', { name: /^Reject/ });
        const more = screen.getByRole('button', { name: 'Show 1 more' });

        // Reject's own class, from #26's AnswerButtons: no wrapper sets it any more.
        expect(reject).toHaveClass('border-solid');
        expect(classes(reject.parentElement)).not.toContain('[&>button]:border-solid');
        expect(more).toHaveClass('border-solid');
    });

    it('draws frames, heads, rows and buttons inside a shadow root', () => {
        const { shadow, mount } = inShadow();

        render(<SequenceDiagram sequence={everything()} onSelect={vi.fn()} onAnswer={vi.fn()} onSteer={vi.fn()} selectedId="m1" />, { container: mount });

        expect(shadow.querySelectorAll('[data-message-id]')).toHaveLength(4);
        expect(shadow.querySelector('[data-message-id="m1"]')).toHaveClass('outline-solid');
        expect(shadow.querySelector('[data-part="frame"]')).toHaveClass('border-solid');
    });
});

describe('SequenceDiagram’s Show more', () => {
    /* The shared Button's ring is 1.21:1 in light and 1.46:1 in dark: #26's BUTTON_FOCUS is the run views' focus. */
    it('outlines its focus as the run views’ own buttons do', () => {
        const messages = Array.from({ length: 2_001 }, (_, index) => message(`m${index}`));

        render(<SequenceDiagram sequence={{ participants: [worker('a'), worker('b')], messages }} />);

        expect(screen.getByRole('button', { name: 'Show 1 more' })).toHaveClass(
            'outline-none',
            'focus-visible:outline-2',
            'focus-visible:outline-solid',
            'focus-visible:outline-offset-2',
            'focus-visible:outline-foreground',
        );
    });
});
