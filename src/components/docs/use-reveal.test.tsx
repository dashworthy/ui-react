import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lastObserver, stubIntersectionObserver, stubReducedMotion } from '../../lib/docs/fake-intersection-observer';
import { stateOf, useReveal } from './terminal';
import type { Reveal } from './terminal';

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

describe('useReveal on the render the steps change', () => {
    it('draws every line of the new steps shown, not one of them hidden or typing', () => {
        const drawn: string[][] = [];

        function Logged({ steps }: { steps: number[] }) {
            const ref = useRef<HTMLDivElement>(null);
            const reveal = useReveal(ref, steps);
            drawn.push(steps.map((_, n) => stateOf(reveal, n)));

            return <div ref={ref} />;
        }

        const { rerender } = render(<Logged steps={[3, 0, 0]} />);
        drawn.length = 0;

        rerender(<Logged steps={[3, 0, 0, 0, 0]} />);

        expect(drawn.length).toBeGreaterThan(0);
        expect(drawn.filter((states) => states.some((state) => state !== 'shown'))).toEqual([]);
    });
});

describe('useReveal as it types', () => {
    it('types a 1,000-character command in at most 33 steps of 30ms, about a second', () => {
        stubIntersectionObserver();
        const seen: Reveal[] = [];

        function Command() {
            const ref = useRef<HTMLDivElement>(null);
            const reveal = useReveal(ref, [1000, 0]);
            seen.push(reveal);

            return <div ref={ref} />;
        }

        render(<Command />);
        const observer = lastObserver();
        observer.report({ ratio: 0 });
        observer.report({ ratio: 0.4 });
        const typed = () => {
            const last = seen[seen.length - 1];

            return last.step === 0 ? last.chars : 1000;
        };

        // A millisecond at a time, so each step the timers take draws.
        const typedBy: number[] = [];

        for (let ms = 1; ms <= 1000; ms += 1) {
            act(() => vi.advanceTimersByTime(1));
            typedBy[ms] = typed();
        }

        // Nothing typed, then 33 steps at most, 30ms apart.
        expect(new Set(typedBy.filter((chars) => chars !== undefined)).size).toBeLessThanOrEqual(34);
        expect(typedBy[29]).toBe(0);
        expect(typedBy[1000]).toBe(1000);
    });
});

describe('useReveal as it types commands of different lengths', () => {
    it.each([
        [5, 5],
        [33, 33],
        [34, 33],
        [66, 33],
        [67, 33],
    ])('types %i characters in %i steps, 30ms apart', (length, steps) => {
        stubIntersectionObserver();
        const seen: Reveal[] = [];

        function Command() {
            const ref = useRef<HTMLDivElement>(null);
            const reveal = useReveal(ref, [length, 0]);
            seen.push(reveal);

            return <div ref={ref} />;
        }

        render(<Command />);
        const observer = lastObserver();
        observer.report({ ratio: 0 });
        observer.report({ ratio: 0.4 });

        const typedBy: number[] = [];

        for (let ms = 1; ms <= steps * 30 + 10; ms += 1) {
            act(() => vi.advanceTimersByTime(1));
            const last = seen[seen.length - 1];
            typedBy[ms] = last.step === 0 ? last.chars : length;
        }

        const counts = new Set(typedBy.filter((chars) => chars !== undefined));

        // Nothing typed, then one count a step, the last of them the whole command.
        expect(counts.size).toBe(steps + 1);
        expect(typedBy[steps * 30 - 1]).toBeLessThan(length);
        expect(typedBy[steps * 30]).toBe(length);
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

    it('plays a terminal taller than the window once it fills 40% of the window', () => {
        stubIntersectionObserver();
        render(<Lines steps={[3, 0]} />);
        const observer = lastObserver();

        observer.report({ ratio: 0, height: 4000, viewport: 800 });
        observer.report({ ratio: 0.05, height: 4000, viewport: 800 });

        expect(observer.disconnected).toBe(false);

        observer.report({ ratio: 0.08, height: 4000, viewport: 800 });
        act(() => vi.advanceTimersByTime(45));

        expect(states()[0]).toBe('typing');
        expect(observer.disconnected).toBe(true);
    });

    it('plays a 3000px terminal in a pane 64px shorter than a 1000px window', () => {
        stubIntersectionObserver();
        render(<Lines steps={[3, 0]} />);
        const observer = lastObserver();

        observer.report({ ratio: 0, height: 3000, viewport: 1000 });
        // The pane shows at most 936px of the terminal: 31.2% of it.
        observer.report({ ratio: 0.312, height: 3000, viewport: 1000 });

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
