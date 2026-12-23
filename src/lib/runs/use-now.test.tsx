import { act, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow } from './use-now';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

const spyOnClock = () => ({
    intervals: vi.spyOn(globalThis, 'setInterval'),
    clears: vi.spyOn(globalThis, 'clearInterval'),
});

describe('useNow', () => {
    // React's scheduler sets timers of its own, so count only the clock's.
    let intervals: ReturnType<typeof spyOnClock>['intervals'];
    let clears: ReturnType<typeof spyOnClock>['clears'];

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(T0);
        ({ intervals, clears } = spyOnClock());
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('ticks each second while something is live', () => {
        const { result } = renderHook(() => useNow(true));

        expect(result.current).toBe(T0);

        act(() => vi.advanceTimersByTime(1_000));
        expect(result.current).toBe(T0 + 1_000);

        act(() => vi.advanceTimersByTime(3_000));
        expect(result.current).toBe(T0 + 4_000);
    });

    /*
     | A finished run's times do not move, so nothing should wake the page
     | every second to draw them again.
     */
    it('sets no timer while nothing is live', () => {
        const { result } = renderHook(() => useNow(false));

        expect(result.current).toBe(T0);
        expect(intervals).not.toHaveBeenCalled();

        act(() => vi.advanceTimersByTime(5_000));
        expect(result.current).toBe(T0);
    });

    it('stops ticking when the run stops being live', () => {
        const { result, rerender } = renderHook(({ live }) => useNow(live), {
            initialProps: { live: true },
        });

        act(() => vi.advanceTimersByTime(2_000));
        rerender({ live: false });
        act(() => vi.advanceTimersByTime(5_000));

        expect(result.current).toBe(T0 + 2_000);
        expect(clears).toHaveBeenCalledWith(intervals.mock.results[0].value);
    });

    /*
     | A run that goes live after a quiet spell must not start from the
     | moment the page first drew it, or its first second would read as
     | ending before it started.
     */
    it('takes the clock up again at once when the run goes live', () => {
        const { result, rerender } = renderHook(({ live }) => useNow(live), {
            initialProps: { live: false },
        });

        vi.setSystemTime(T0 + 60_000);
        rerender({ live: true });

        expect(result.current).toBe(T0 + 60_000);
    });

    it('clears its timer when unmounted', () => {
        const { unmount } = renderHook(() => useNow(true));

        expect(intervals).toHaveBeenCalledOnce();
        expect(intervals).toHaveBeenCalledWith(expect.any(Function), 1_000);
        unmount();
        expect(clears).toHaveBeenCalledWith(intervals.mock.results[0].value);
    });

    /*
     | An app with its own clock (a server's time, or a story pinned to one
     | moment) passes it, and the hook neither ticks nor reads the viewer's.
     */
    it('keeps to a clock the app gives, setting no timer', () => {
        const { result, rerender } = renderHook(({ fixed }) => useNow(true, fixed), {
            initialProps: { fixed: '2026-12-22T15:00:00Z' as string | number },
        });

        expect(result.current).toBe(T0 + 3_600_000);
        expect(intervals).not.toHaveBeenCalled();

        act(() => vi.advanceTimersByTime(5_000));
        expect(result.current).toBe(T0 + 3_600_000);

        rerender({ fixed: T0 + 7_000 });
        expect(result.current).toBe(T0 + 7_000);
    });

    it('ticks on the viewer’s clock when the app’s cannot be read', () => {
        const { result } = renderHook(() => useNow(true, 'later'));

        act(() => vi.advanceTimersByTime(1_000));
        expect(result.current).toBe(T0 + 1_000);
    });

    /*
     | A server's clock is not the viewer's: a live time drawn from it would
     | not match the one the browser draws as it hydrates. Without the app's
     | clock, the server draws no now, and the browser takes it up once the
     | page has hydrated.
     */
    it('has no now on the server without the app’s clock, and the app’s clock with one', () => {
        function Now({ clock }: { clock?: number }) {
            return <output>{String(useNow(true, clock))}</output>;
        }

        expect(renderToString(<Now />)).toBe('<output>null</output>');
        expect(renderToString(<Now clock={T0 + 7_000} />)).toBe(`<output>${T0 + 7_000}</output>`);
        expect(intervals).not.toHaveBeenCalled();
    });
});
