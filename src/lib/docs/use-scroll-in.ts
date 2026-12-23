import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { flushSync } from 'react-dom';

import { watchScrollIn, whenPrinting } from './scroll-in';

/*
 * The scroll-in of the docs' figures: a flow, a folder tree or lanes plays
 * once, when 40% of it is in view (or as much as fits, for one taller than
 * 2.5 viewports), once per page load, and again on replay. It gives back the
 * time since the play began; a figure draws each part from that time.
 * Before any play, after it, on the server, for a reader who prefers reduced
 * motion, for a figure already in view when the page draws it and for a
 * page being printed, the time is END and the figure is drawn whole, as it
 * is without animation. Every part keeps its place from the start: only
 * opacity, transforms and strokes change, so nothing moves the page.
 */

/** The time at which every part is drawn: the figure as it is when still. */
export const END = Number.POSITIVE_INFINITY;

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

    const play = useCallback(() => {
        window.cancelAnimationFrame(frame.current ?? 0);
        const begun = performance.now();
        const tick = (now: number) => {
            const elapsed = now - begun;

            if (elapsed >= duration) {
                setTime(END);

                return;
            }

            setTime(elapsed);
            frame.current = window.requestAnimationFrame(tick);
        };

        setTime(0);
        frame.current = window.requestAnimationFrame(tick);
    }, [duration]);

    useEffect(() => {
        const element = ref.current;

        if (element === null || prefersStill()) {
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
    }, [ref, play]);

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
