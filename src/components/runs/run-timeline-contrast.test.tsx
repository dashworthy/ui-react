import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ratio, utilityColour } from './run-contrast-support';
import { RunTimeline } from './run-timeline';
import { releaseTimeline } from './run-timeline-fixtures';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

/*
 | Focus is shown by an outline of its own, 3:1 or more against the page in
 | light and dark (WCAG 1.4.11), as the run tree's cards and buttons draw
 | it: on a step's name, on the buttons that open sub-steps and attempts,
 | and on the step that focus goes back to. In Tailwind 4, outline-none
 | sets the outline's style to none, so an element that hides its outline
 | at rest gives it a style again on focus, or none is drawn.
 */
function focusFaults(mode: 'light' | 'dark', element: HTMLElement, what: string): string[] {
    const classes = [...element.classList];
    const focus = classes
        .filter((name) => name.startsWith('focus-visible:'))
        .map((name) => name.slice('focus-visible:'.length));
    const outline = utilityColour(focus, 'outline');
    const hidden = classes.some((name) => name === 'outline-none' || name === 'outline-hidden');

    return [
        outline === null ? `${what}: no outline colour` : null,
        outline !== null && ratio(mode, outline) < 3 ? `${what}: ${ratio(mode, outline).toFixed(2)}:1` : null,
        !focus.includes('outline-2') ? `${what}: no outline width` : null,
        hidden && !focus.includes('outline-solid') ? `${what}: no outline style` : null,
        focus.some((name) => name.startsWith('ring-')) ? `${what}: a ring as well` : null,
    ].filter((fault): fault is string => fault !== null);
}

describe.each(['light', 'dark'] as const)('RunTimeline’s focus in %s', (mode) => {
    it('outlines a focused name, disclosure and step at 3:1 or more, with a width and a style', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onSelect={() => {}} selectedId="draft" />);

        const draft = document.querySelector<HTMLElement>('[data-step-id="draft"]')!;
        const name = within(draft).getByRole('button', { name: 'Draft' });
        const disclosure = within(draft).getByRole('button', { name: '2 sub-steps of Draft' });

        expect([
            ...focusFaults(mode, name, 'name'),
            ...focusFaults(mode, disclosure, 'disclosure'),
            ...focusFaults(mode, draft, 'step'),
        ]).toEqual([]);
    });
});

/*
 | A selected step's ring and a marker's edge are box-shadows of their own,
 | not `ring-*` utilities, which read Tailwind variables a shadow root never
 | sets (see run-timeline-css.test.ts): 4px of the page's colour, then 2px
 | of the primary colour, round the selected step, and 1px in the icon's
 | colour round a filled marker.
 */
const SELECTED_RING = '[box-shadow:0_0_0_4px_var(--color-background),0_0_0_6px_var(--color-primary)]';
const MARKER_EDGE = '[box-shadow:0_0_0_1px_currentColor]';

describe('RunTimeline’s rings', () => {
    it('rings the selected step with a box-shadow of its own, 4px out and 2px wide, in the primary colour', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} selectedId="collect" />);

        const box = document.querySelector<HTMLElement>('[data-step-id="collect"] > div')!;

        expect(box).toHaveClass(SELECTED_RING);
        expect([...box.classList].filter((name) => name.startsWith('ring'))).toEqual([]);
    });

    it('edges a filled marker with a box-shadow of its own in its icon’s colour', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} />);

        const markers = [...document.querySelectorAll<HTMLElement>('[data-part="marker"]')];
        const filled = markers.filter((marker) => ['running', 'needs-person', 'done', 'failed'].includes(marker.dataset.status!));

        expect(filled.length).toBeGreaterThan(0);
        expect(filled.filter((marker) => !marker.classList.contains(MARKER_EDGE)).map((marker) => marker.dataset.status)).toEqual([]);
        expect(markers.flatMap((marker) => [...marker.classList].filter((name) => name.startsWith('ring')))).toEqual([]);
    });
});

describe('RunTimeline’s scroller', () => {
    /*
     | A selected step's ring reaches 6px out from it. The scroller clips
     | what it holds at its padding box, so its padding is 8px, and the
     | whole ring shows.
     */
    it('pads its scroller enough to hold a selected step’s ring', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} selectedId="collect" />);

        const scroller = document.querySelector('[data-slot="run-timeline-scroller"]')!;

        expect(document.querySelector('[data-step-id="collect"] > div')).toHaveClass(SELECTED_RING);
        expect(scroller).toHaveClass('p-2');
        expect(scroller).not.toHaveClass('p-1');
    });
});
