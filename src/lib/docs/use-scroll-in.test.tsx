import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lastObserver, stubIntersectionObserver } from './fake-intersection-observer';
import { END, progress, useScrollIn } from './use-scroll-in';

/** A figure that plays for a second: it shows its time, or `whole`. */
function Figure() {
    const ref = useRef<HTMLDivElement>(null);
    const { time } = useScrollIn(ref, 1000);

    return (
        <div ref={ref} data-testid="figure">
            {time === END ? 'whole' : 'playing'}
        </div>
    );
}

const shown = () => screen.getByTestId('figure').textContent;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
    stubIntersectionObserver();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('useScrollIn', () => {
    it('waits until 40% of a short figure is in view, not the first pixel', () => {
        render(<Figure />);
        const observer = lastObserver();

        observer.report({ ratio: 0 });
        observer.report({ ratio: 0.01 });

        expect(observer.disconnected).toBe(false);

        observer.report({ ratio: 0.4 });

        expect(observer.disconnected).toBe(true);
        expect(shown()).toBe('playing');

        act(() => vi.advanceTimersByTime(1100));

        expect(shown()).toBe('whole');
    });

    it('plays a figure taller than 2.5 viewports once it fills the viewport', () => {
        render(<Figure />);
        const observer = lastObserver();

        observer.report({ ratio: 0, height: 4000, viewport: 800 });
        observer.report({ ratio: 0.15, height: 4000, viewport: 800 });

        expect(observer.disconnected).toBe(false);

        observer.report({ ratio: 0.2, height: 4000, viewport: 800 });

        expect(observer.disconnected).toBe(true);
        expect(shown()).toBe('playing');
    });

    it('draws a figure in view when it mounts whole at once, and leaves it whole', () => {
        render(<Figure />);

        expect(shown()).toBe('whole');

        lastObserver().report({ ratio: 1 });

        expect(shown()).toBe('whole');
        expect(lastObserver().disconnected).toBe(true);
    });

    it('hides a figure below the fold only once the observer says so', () => {
        render(<Figure />);

        expect(shown()).toBe('whole');

        lastObserver().report({ ratio: 0 });

        expect(shown()).toBe('playing');
    });

    it('draws the figure whole to print', () => {
        render(<Figure />);
        lastObserver().report({ ratio: 0 });

        act(() => {
            window.dispatchEvent(new Event('beforeprint'));
        });

        expect(shown()).toBe('whole');
    });
});

describe('progress', () => {
    it('is 1 for a part that takes no time, once it starts', () => {
        expect(progress(0, 0, 0)).toBe(1);
        expect(progress(5, 0, 0)).toBe(1);
        expect(progress(0, 10, 0)).toBe(0);
    });

    it('runs from 0 to 1 over the part', () => {
        expect(progress(0, 100, 200)).toBe(0);
        expect(progress(200, 100, 200)).toBe(0.5);
        expect(progress(400, 100, 200)).toBe(1);
        expect(progress(END, 100, 200)).toBe(1);
    });
});
