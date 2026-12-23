import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lastObserver, stubIntersectionObserver, stubReducedMotion } from '../../lib/docs/fake-intersection-observer';
import { stateOf, useReveal } from './terminal';

/** A terminal of these steps: each line says whether it is shown, typing or hidden. */
function Lines({ steps }: { steps: number[] }) {
    const ref = useRef<HTMLDivElement>(null);
    const reveal = useReveal(ref, steps);

    return (
        <div ref={ref}>
            {steps.map((_, n) => (
                <p key={n} data-testid="line">
                    {stateOf(reveal, n)}
                </p>
            ))}
        </div>
    );
}

const states = () => screen.queryAllByTestId('line').map((line) => line.textContent);
const allShown = (count: number) => Array.from({ length: count }, () => 'shown');

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('useReveal when its steps change', () => {
    it('shows a line added while the reader prefers reduced motion', () => {
        stubIntersectionObserver();
        stubReducedMotion(true);
        const { rerender } = render(<Lines steps={[3, 0]} />);

        rerender(<Lines steps={[3, 0, 0]} />);

        expect(states()).toEqual(allShown(3));
    });

    it('shows every line of steps that arrive after an empty first render', () => {
        const { rerender } = render(<Lines steps={[]} />);

        rerender(<Lines steps={[0, 0, 0]} />);

        expect(states()).toEqual(allShown(3));
    });

    it('shows all 25 lines when a 3-line source becomes a 25-line one, with reduced motion', () => {
        stubIntersectionObserver();
        stubReducedMotion(true);
        const { rerender } = render(<Lines steps={[3, 0, 0]} />);

        rerender(<Lines steps={[3, ...Array.from({ length: 24 }, () => 0)]} />);

        expect(states()).toEqual(allShown(25));
    });

    it('shows all 25 lines when a played 3-line source becomes a 25-line one', () => {
        stubIntersectionObserver();
        const { rerender } = render(<Lines steps={[3, 0, 0]} />);
        const observer = lastObserver();

        observer.report({ ratio: 0 });
        observer.report({ ratio: 1 });
        act(() => vi.runAllTimers());

        expect(states()).toEqual(allShown(3));

        rerender(<Lines steps={[3, ...Array.from({ length: 24 }, () => 0)]} />);

        expect(states()).toEqual(allShown(25));
    });

    it('shows every line when a played terminal becomes too long to play', () => {
        stubIntersectionObserver();
        const { rerender } = render(<Lines steps={[3, 0]} />);
        const observer = lastObserver();

        observer.report({ ratio: 0 });
        observer.report({ ratio: 1 });
        act(() => vi.runAllTimers());

        expect(states()).toEqual(allShown(2));

        rerender(<Lines steps={[3, ...Array.from({ length: 24 }, () => 0)]} />);

        expect(states()).toEqual(allShown(25));
    });
});

describe('useReveal as it scrolls into view', () => {
    it('waits until 40% of a short terminal is in view, not the first pixel', () => {
        stubIntersectionObserver();
        render(<Lines steps={[3, 0]} />);
        const observer = lastObserver();

        observer.report({ ratio: 0 });
        observer.report({ ratio: 0.01 });
        act(() => vi.advanceTimersByTime(1000));

        expect(states()).toEqual(['typing', 'hidden']);

        observer.report({ ratio: 0.4 });
        act(() => vi.runAllTimers());

        expect(states()).toEqual(allShown(2));
    });

    it('plays a terminal taller than 2.5 viewports once it fills the viewport', () => {
        stubIntersectionObserver();
        render(<Lines steps={[3, 0]} />);
        const observer = lastObserver();

        observer.report({ ratio: 0, height: 4000, viewport: 800 });
        observer.report({ ratio: 0.2, height: 4000, viewport: 800 });
        act(() => vi.advanceTimersByTime(45));

        expect(states()[0]).toBe('typing');
        expect(observer.disconnected).toBe(true);
    });

    it('shows a terminal in view when it mounts at once, and leaves it shown', () => {
        stubIntersectionObserver();
        render(<Lines steps={[3, 0]} />);

        expect(states()).toEqual(allShown(2));

        lastObserver().report({ ratio: 1 });
        act(() => vi.advanceTimersByTime(10));

        expect(states()).toEqual(allShown(2));
    });

    it('hides a terminal below the fold only once the observer says so', () => {
        stubIntersectionObserver();
        render(<Lines steps={[3, 0]} />);

        expect(states()).toEqual(allShown(2));

        lastObserver().report({ ratio: 0 });

        expect(states()).toEqual(['typing', 'hidden']);
    });

    it('shows every line to print', () => {
        stubIntersectionObserver();
        render(<Lines steps={[3, 0]} />);
        lastObserver().report({ ratio: 0 });

        act(() => {
            window.dispatchEvent(new Event('beforeprint'));
        });

        expect(states()).toEqual(allShown(2));
    });
});
