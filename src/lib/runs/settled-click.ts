import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { MouseEvent, RefObject } from 'react';

/** How long a button that answers or steers waits, once it appears or moves, before a pointer's click counts. */
export const SETTLE_MS = 500;

/**
 * The clock the guard reads: the page's own, which a pointer's events share.
 * A test sets it to say how long a button has been there.
 */
export const clickClock = {
    now: (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
};

/**
 * What tells a view's guards that its layout may have moved, for a view
 * whose buttons can move under a pointer (a list that grows above them): it
 * runs their checks after each of its commits, and each time it changes
 * size. Without one, a guard knows only a change of `place`.
 */
export type SettleLayout = {
    /** Adds a check, run each time the layout may have moved; returns its removal. */
    watch: (check: () => void) => () => void;
    /**
     * Where a guard measures its button from, such as the view's list, so a
     * scroll moves nothing, while an item above that grows or shrinks moves
     * what is under it.
     */
    origin: () => Element | null;
};

export const SettleLayoutContext = createContext<SettleLayout | null>(null);

export type SettledClick = {
    /** Notes a press that starts on the button, and when. */
    onPointerDown: () => void;
    /**
     * True when a click counts: one with no press on the button before it
     * (a key, or a screen reader's press) always does; a pointer's only when
     * its press began `SETTLE_MS` or more after the button last appeared or
     * moved, and the button has not moved since.
     */
    counts: (event: MouseEvent<HTMLElement>) => boolean;
};

type Press = { at: number; stale: boolean };

type Spot = { x: number; y: number };

/** Where `element` stands, from `origin`'s corner, or the viewport's without one. */
function spotOf(element: Element, origin: Element | null): Spot {
    const rect = element.getBoundingClientRect();
    const from = origin?.getBoundingClientRect();

    return { x: rect.left - (from?.left ?? 0), y: rect.top - (from?.top ?? 0) };
}

/**
 * A guard for a button that answers or steers, which can appear, or move,
 * under a pointer that was aimed at another: a second click of a double
 * click lands on the Stop that a Retry just made, or an item above grows
 * and pushes the button the pointer was on down.
 *
 * - A click with no press on the button before it is a key press, or a
 *   screen reader's (Firefox's has `detail` 1 and no pointer events), and
 *   counts at once. A pointer's click always has its press on the same
 *   button, as a click goes to what the press and the release share.
 * - A pointer's click counts only when its press began `SETTLE_MS` or more
 *   after the button mounted, after `place` (where it stands in its list)
 *   last changed, or after it last moved on the screen. A press that began
 *   before a move never counts.
 * - It moves on the screen when `measured` (the button, or what holds it)
 *   stands elsewhere from the `SettleLayout`'s origin than it last did:
 *   checked after each of its own commits, each time the `SettleLayout`
 *   says the layout may have moved, at the press and at the click. Without
 *   a `SettleLayout` only `place` counts.
 */
export function useSettledClick(place: unknown, measured: RefObject<HTMLElement | null>): SettledClick {
    const layout = useContext(SettleLayoutContext);
    const state = useRef<{ since: number; press: Press | null; spot: Spot | null }>({
        since: Number.POSITIVE_INFINITY,
        press: null,
        spot: null,
    });

    const guard = useMemo(() => {
        const restart = () => {
            state.current.since = clickClock.now();

            if (state.current.press !== null) {
                state.current.press.stale = true;
            }
        };
        /** Compares where the button stands with where it stood, and waits again when it moved. */
        const check = () => {
            const element = measured.current;

            if (layout === null || element === null) {
                return;
            }

            const spot = spotOf(element, layout.origin());
            const last = state.current.spot;

            state.current.spot = spot;

            if (last !== null && (Math.abs(spot.x - last.x) >= 1 || Math.abs(spot.y - last.y) >= 1)) {
                restart();
            }
        };

        return {
            restart,
            check,
            onPointerDown: () => {
                check();
                state.current.press = { at: clickClock.now(), stale: false };
            },
            counts: (event: MouseEvent<HTMLElement>) => {
                check();

                const { press, since } = state.current;

                state.current.press = null;

                if (event.detail === 0 || press === null) {
                    return true;
                }

                return !press.stale && press.at - since >= SETTLE_MS;
            },
        };
    }, [layout, measured]);

    /* Mounted, or moved in its list: wait again, from where it now stands. */
    useLayoutEffect(() => {
        guard.restart();
        state.current.spot = null;
        guard.check();
    }, [guard, place]);

    /* After each of its own commits. */
    useLayoutEffect(() => guard.check());

    /* Each time the view says its layout may have moved. */
    useEffect(() => layout?.watch(guard.check), [layout, guard]);

    return useMemo(() => ({ onPointerDown: guard.onPointerDown, counts: guard.counts }), [guard]);
}
