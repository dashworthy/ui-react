import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIntersectionObserver, lastObserver, stubIntersectionObserver } from './fake-intersection-observer';
import { END, progress, useScrollIn } from './use-scroll-in';

/** A figure that plays for `duration` ms, a second by default: it shows `playing`, or `whole`. */
function Figure({ duration = 1000 }: { duration?: number }) {
    const ref = useRef<HTMLDivElement>(null);
    const { time, replay } = useScrollIn(ref, duration);

    return (
        <>
            <div ref={ref} data-testid="figure">
                {time === END ? 'whole' : 'playing'}
            </div>
            <button type="button" onClick={replay}>
                Replay
            </button>
        </>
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

    it('plays a figure taller than the window once it fills 40% of the window', () => {
        render(<Figure />);
        const observer = lastObserver();

        observer.report({ ratio: 0, height: 4000, viewport: 800 });
        observer.report({ ratio: 0.05, height: 4000, viewport: 800 });

        expect(observer.disconnected).toBe(false);

        observer.report({ ratio: 0.08, height: 4000, viewport: 800 });

        expect(observer.disconnected).toBe(true);
        expect(shown()).toBe('playing');
    });

    it.each([
        [4000, 0.07, 0.08],
        [8000, 0.03, 0.04],
        [32_000, 0.001, 0.01],
    ])('plays a %ipx figure in an 800px window not at %s of it, but at %s: once it fills 40%% of the window', (height, before, at) => {
        render(<Figure />);
        const observer = lastObserver();

        observer.report({ ratio: 0, height, viewport: 800 });
        observer.report({ ratio: before, height, viewport: 800 });

        expect(observer.disconnected).toBe(false);

        observer.report({ ratio: at, height, viewport: 800 });

        expect(observer.disconnected).toBe(true);
        expect(shown()).toBe('playing');
    });

    it('plays a figure so tall that the observer cannot report it again in the window at first sight', () => {
        render(<Figure />);
        const observer = lastObserver();

        observer.report({ ratio: 0, height: 200_000, viewport: 800 });
        // Its next report would be at 1%, 2000px: more than the window shows.
        observer.report({ ratio: 0.001, height: 200_000, viewport: 800 });

        expect(observer.disconnected).toBe(true);
    });

    it('plays a figure for 10 seconds at most', () => {
        render(<Figure duration={60_000} />);

        lastObserver().report({ ratio: 0 });
        lastObserver().report({ ratio: 0.4 });
        act(() => vi.advanceTimersByTime(9_900));

        expect(shown()).toBe('playing');

        act(() => vi.advanceTimersByTime(200));

        expect(shown()).toBe('whole');
        expect(vi.getTimerCount()).toBe(0);
    });

    it('plays a 3000px figure in a pane 64px shorter than a 1000px window', () => {
        render(<Figure />);
        const observer = lastObserver();

        observer.report({ ratio: 0, height: 3000, viewport: 1000 });
        // The pane shows at most 936px of the figure: 31.2% of it.
        observer.report({ ratio: 0.312, height: 3000, viewport: 1000 });

        expect(observer.disconnected).toBe(true);
        expect(shown()).toBe('playing');
    });

    it('draws a figure whole when its duration changes as it plays, and does not stop half-drawn', () => {
        const { rerender } = render(<Figure duration={1000} />);

        lastObserver().report({ ratio: 0 });
        lastObserver().report({ ratio: 0.4 });
        act(() => vi.advanceTimersByTime(300));

        expect(shown()).toBe('playing');

        rerender(<Figure duration={2000} />);

        expect(shown()).toBe('whole');

        // The new observer finds the figure in view, so it stays as drawn.
        lastObserver().report({ ratio: 1 });
        act(() => vi.advanceTimersByTime(5000));

        expect(shown()).toBe('whole');
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -100])(
        'draws a figure of duration %s whole, hides it never and plays it never',
        (duration) => {
            render(<Figure duration={duration} />);
            const observer = FakeIntersectionObserver.last;

            observer?.report({ ratio: 0 });

            expect(shown()).toBe('whole');

            observer?.report({ ratio: 0.4 });
            act(() => screen.getByRole('button', { name: 'Replay' }).click());

            expect(shown()).toBe('whole');

            act(() => vi.advanceTimersByTime(5000));

            expect(shown()).toBe('whole');
            expect(vi.getTimerCount()).toBe(0);
        },
    );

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
