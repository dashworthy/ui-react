import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/*
 * The scroll-in of the docs' figures: a flow, a folder tree or lanes plays
 * once, when 40% of it is in view, once per page load, and again on replay.
 * It gives back the time since the play began; a figure draws each part
 * from that time. Before any play, after it, on the server and for a reader
 * who prefers reduced motion, the time is END and the figure is drawn whole,
 * as it is without animation. Every part keeps its place from the start:
 * only opacity, transforms and strokes change, so nothing moves the page.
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
        // Hidden until it plays; the server and the first render drew it whole.
        setTime(0);

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    observer.disconnect();
                    play();
                }
            },
            { threshold: 0.4 },
        );
        observer.observe(element);

        return () => {
            observer.disconnect();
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

    return Math.min(1, Math.max(0, (time - start) / length));
}

/** A part that fades in and rises a little, by its progress. */
export function rise(amount: number): { opacity: number; transform?: string } {
    return amount >= 1
        ? { opacity: 1 }
        : { opacity: amount, transform: `translateY(${(1 - amount) * 6}px)` };
}
