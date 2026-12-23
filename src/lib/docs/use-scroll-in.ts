import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { flushSync } from 'react-dom';

import { watchScrollIn, whenPrinting } from './scroll-in';

/*
 * The scroll-in of the docs' figures: a flow, a folder tree or lanes plays
 * once, when 40% of it is in view (or for one taller than the window, when
 * it fills 40% of the window), once per page load, and again on replay. It
 * gives back the time since the play began; a figure draws each part from
 * that time. Before any play, after it, on the server, for a reader who
 * prefers reduced motion, for a figure already in view when the page draws
 * it, for a page being printed, when the duration changes and for a duration
 * that is not a finite number above 0, the time is END and the figure is
 * drawn whole, as it is without animation. A play lasts at most 10 seconds
 * (LONGEST_PLAY_MS): a figure fits its schedule to that, as a longer one is
 * drawn whole at 10 seconds. Every part keeps its place from the start: only
 * opacity, transforms and strokes change, so nothing moves the page.
 */

/** The time at which every part is drawn: the figure as it is when still. */
export const END = Number.POSITIVE_INFINITY;

/**
 * The longest a play lasts, in ms. A figure fits its schedule to it: one of
 * many parts shortens the gaps between them, or plays only the first parts.
 * A figure re-renders every frame while it plays.
 */
export const LONGEST_PLAY_MS = 10_000;

function prefersStill(): boolean {
    return (
        typeof window === 'undefined' ||
        typeof IntersectionObserver === 'undefined' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

/**
 * Plays a figure of `duration` ms when it comes into view. `time` is the ms
 * since the play began, or END; `replay` plays it again; `canPlay` is false
 * where the figure stays still.
 */
export function useScrollIn(
    ref: RefObject<HTMLElement | null>,
    duration: number,
): { time: number; replay: () => void; canPlay: boolean } {
    const [time, setTime] = useState(END);
    const [canPlay, setCanPlay] = useState(false);
    const frame = useRef<number | undefined>(undefined);
    // NaN, Infinity, 0 or less would never end, or end before it begins.
    const playable = Number.isFinite(duration) && duration > 0;

    const play = useCallback(() => {
        window.cancelAnimationFrame(frame.current ?? 0);

        if (!playable) {
            setTime(END);

            return;
        }

        const begun = performance.now();
        const tick = (now: number) => {
            const elapsed = now - begun;

            if (elapsed >= Math.min(duration, LONGEST_PLAY_MS)) {
                setTime(END);

                return;
            }

            setTime(elapsed);
            frame.current = window.requestAnimationFrame(tick);
        };

        setTime(0);
        frame.current = window.requestAnimationFrame(tick);
    }, [duration, playable]);

    useEffect(() => {
        const element = ref.current;

        // A new duration draws the figure whole, wherever the last play had got.
        setTime(END);

        if (element === null || !playable || prefersStill()) {
            setCanPlay(false);

            return;
        }

        setCanPlay(true);

        // Drawn whole, as the server drew it, until the observer finds it
        // out of view: then hidden until it plays.
        const stopWatching = watchScrollIn(element, {
            hide: () => setTime(0),
            play,
        });
        const stopPrinting = whenPrinting(() => {
            stopWatching();
            window.cancelAnimationFrame(frame.current ?? 0);
            flushSync(() => setTime(END));
        });

        return () => {
            stopWatching();
            stopPrinting();
            window.cancelAnimationFrame(frame.current ?? 0);
        };
    }, [ref, play, playable]);

    return { time, replay: play, canPlay };
}

/** How far a part that starts at `start` and lasts `length` ms has got, from 0 to 1. */
export function progress(time: number, start: number, length: number): number {
    if (time === END) {
        return 1;
    }

    // A part that takes no time is done once it starts.
    if (length <= 0) {
        return time >= start ? 1 : 0;
    }

    return Math.min(1, Math.max(0, (time - start) / length));
}

/** A part that fades in and rises a little, by its progress. */
export function rise(amount: number): { opacity: number; transform?: string } {
    return amount >= 1
        ? { opacity: 1 }
        : { opacity: amount, transform: `translateY(${(1 - amount) * 6}px)` };
}
