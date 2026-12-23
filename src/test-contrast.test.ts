import { describe, expect, it } from 'vitest';

import { FOCUS } from './lib/docs/tokens';
import { focusRingFaults } from './test-contrast';

/** A root that holds one button with these classes. */
function button(classes: string): HTMLElement {
    const root = document.createElement('div');

    root.innerHTML = `<button class="${classes}">x</button>`;

    return root;
}

describe('focusRingFaults', () => {
    it('passes a control that draws FOCUS.ring', () => {
        expect(focusRingFaults(button(FOCUS.ring))).toEqual([]);
    });

    it('flags a bare outline beside the ring, as it reads --tw-outline-style, which a shadow root never sets', () => {
        expect(focusRingFaults(button(`${FOCUS.ring} focus-visible:outline`))).toEqual(['<button> x: focus-visible:outline']);
    });

    it('flags an outline colour with an opacity, of any colour', () => {
        expect(focusRingFaults(button(`${FOCUS.ring} focus-visible:outline-white/40`))).toEqual([
            '<button> x: focus-visible:outline-white/40',
        ]);
    });

    it("flags a transition of colours beside the ring, as it fades the outline in from the text's colour", () => {
        expect(focusRingFaults(button(`${FOCUS.ring} transition-colors`))).toEqual(['<button> x: transition-colors']);
        expect(focusRingFaults(button(`${FOCUS.ring} hover:transition-all`))).toEqual(['<button> x: hover:transition-all']);
        expect(focusRingFaults(button(`${FOCUS.ring} motion-safe:transition`))).toEqual(['<button> x: motion-safe:transition']);
    });

    it('passes a transition that leaves the outline colour out', () => {
        for (const transition of ['transition-opacity', 'transition-transform', 'motion-safe:transition-[color,background-color]']) {
            expect(focusRingFaults(button(`${FOCUS.ring} ${transition}`)), transition).toEqual([]);
        }
    });
});
