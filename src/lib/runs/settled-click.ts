import { useLayoutEffect, useMemo, useRef } from 'react';
import type { MouseEvent } from 'react';

/** How long a button that answers or steers waits, once it appears or moves, before a pointer's click counts. */
export const SETTLE_MS = 500;

/**
 * The clock the guard reads: the page's own, which a pointer's events share.
 * A test sets it to say how long a button has been there.
 */
export const clickClock = {
    now: (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
};

export type SettledClick = {
    /** Notes a press that starts on the button. */
    onPointerDown: () => void;
    /**
     * True when a click counts: one from the keyboard (or a screen reader)
     * always does; a pointer's once the button has stood still for
     * `SETTLE_MS`, and only when the press began on it since.
     */
    counts: (event: MouseEvent<HTMLElement>) => boolean;
};

/**
 * A guard for a button that answers a gate or steers a run, which can
 * appear, or move, under a pointer that was aimed at another: a second
 * click of a double click lands on the Stop that a Retry just made, or a
 * step that arrives with an earlier start pushes the gate the pointer was
 * on down. A pointer's click counts only `SETTLE_MS` after the button
 * mounted or after `place` (where it stands in its list) last changed, and
 * only when its press began on the button since; a press that began before
 * never counts. A key press is not delayed: focus stays on the button it
 * was on, and goes back to the step when that button goes.
 */
export function useSettledClick(place?: unknown): SettledClick {
    const times = useRef({ since: Number.POSITIVE_INFINITY, pressed: Number.NEGATIVE_INFINITY });

    useLayoutEffect(() => {
        times.current.since = clickClock.now();
    }, [place]);

    return useMemo(
        () => ({
            onPointerDown: () => {
                times.current.pressed = clickClock.now();
            },
            counts: (event) => {
                if (event.detail === 0) {
                    return true;
                }

                const { since, pressed } = times.current;

                return pressed >= since && clickClock.now() - since >= SETTLE_MS;
            },
        }),
        [],
    );
}
