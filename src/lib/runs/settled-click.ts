import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react';

/** How long a button that answers or steers waits, once it appears or moves, before a pointer's click counts. */
export const SETTLE_MS = 500;

/**
 * The clock the guard reads: the page's own, which a pointer's events share.
 * A test sets it to say how long a button has been there.
 */
export const clickClock = {
    now: (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
};

/** What a view's `SettleLayout` asks of each guard in it. */
export type SettleGuard = {
    /** Compares where the button stands with where it stood, and waits again when it moved. */
    check: () => void;
    /** Takes where the button stands now as where it stands, without waiting again: after a scroll, or as the pointer comes in. */
    rebase: () => void;
    /** Waits again from now, as when something over the button has gone. */
    restart: () => void;
};

/**
 * What tells a view's guards that its layout may have moved, for a view
 * whose buttons can move under a pointer (a list that grows above them, a
 * card that unfolds beside them): it runs their checks after each of its
 * commits while the pointer is over it, and each time it changes size. A
 * scroll, or the pointer coming in, takes each button's place afresh
 * without a wait. Without one, a guard knows only a change of `place`. See
 * `useSettleLayout`.
 */
export type SettleLayout = {
    /** Adds a guard; returns its removal. */
    watch: (guard: SettleGuard) => () => void;
    /** Where a guard measures its button from: null for the viewport. */
    origin: () => Element | null;
    /** Makes every guard in the view wait again: something that stood over its buttons, such as a dialog, has gone. */
    restart: () => void;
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
 *   button, as a click goes to what the press and the release share. A
 *   press whose release is not on the button made no click, and is
 *   forgotten.
 * - A pointer's click counts only when its press began `SETTLE_MS` or more
 *   after the button mounted, after `place` (where it stands in its list)
 *   last changed, after it last moved on the screen, or after the view
 *   last said that something over its buttons has gone. A press that began
 *   before one of these never counts.
 * - It moves on the screen when `measured` (the button, or what holds it)
 *   stands elsewhere from the `SettleLayout`'s origin than it last did:
 *   checked each time the `SettleLayout` says the layout may have moved,
 *   at the press and at the click. A scroll, or the pointer coming into
 *   the view, takes where it stands afresh without a wait. Without a
 *   `SettleLayout` only `place` counts.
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
        /** Where the button stands now, or null without a `SettleLayout` or a button. */
        const measure = () => {
            const element = measured.current;

            return layout === null || element === null ? null : spotOf(element, layout.origin());
        };
        const check = () => {
            const spot = measure();
            const last = state.current.spot;

            if (spot === null) {
                return;
            }

            state.current.spot = spot;

            if (last !== null && (Math.abs(spot.x - last.x) >= 1 || Math.abs(spot.y - last.y) >= 1)) {
                restart();
            }
        };
        const rebase = () => {
            state.current.spot = measure();
        };

        return {
            restart,
            check,
            rebase,
            onPointerDown: () => {
                check();

                const press: Press = { at: clickClock.now(), stale: false };

                state.current.press = press;

                /*
                 | A release elsewhere makes no click: forget the press, so a
                 | later key or screen reader's press is not judged by it. The
                 | button marks a release on itself, and the window reads the
                 | mark after it, in the bubble phase: from a shadow root the
                 | window sees the host as the target, never the button.
                 */
                if (typeof window !== 'undefined') {
                    const element = measured.current;
                    let onIt = false;
                    const mark = () => {
                        onIt = true;
                    };

                    element?.addEventListener('pointerup', mark, { once: true });
                    window.addEventListener(
                        'pointerup',
                        () => {
                            element?.removeEventListener('pointerup', mark);

                            if (!onIt && state.current.press === press) {
                                state.current.press = null;
                            }
                        },
                        { once: true },
                    );
                }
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

    /* Each time the view says its layout may have moved, scrolled, or lost what stood over it. */
    useEffect(() => layout?.watch(guard), [layout, guard]);

    return useMemo(() => ({ onPointerDown: guard.onPointerDown, counts: guard.counts }), [guard]);
}

/** A view's `SettleLayout`, and the handlers for the element that frames it (see `useSettleLayout`). */
export type SettleSetup = {
    layout: SettleLayout;
    /** On the frame: the pointer comes in, and each button's place is taken afresh, or checked when the frame came under a resting mouse. */
    onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
    /** On the frame: the pointer goes, and the view stops checking after each of its commits. */
    onPointerLeave: () => void;
};

/**
 * The `SettleLayout` of a view whose buttons can move under a pointer, for
 * its `SettleLayoutContext`. Each guard measures its button from the
 * viewport. After each commit of the component that calls this (and again
 * once the commits it set off, such as a card that draws again from a
 * store, are done), and each time `frame` changes size, it checks every
 * guard, but only while the pointer is over the frame (`onPointerEnter`
 * and `onPointerLeave` go on it, as React props, so a dialog the view
 * portals counts as over it): a button cannot move under a pointer that is
 * not there. As the
 * pointer comes in, and on a scroll that can move the frame (of the page,
 * of an element that holds the frame, out through shadow hosts, or of one
 * inside it, in the frame's own shadow root too), each guard takes where
 * its button stands afresh without a wait, so a scroll never makes a
 * button wait, a shift of the layout does, and a tap is judged against
 * what was there when the finger landed. A mouse that comes in where it
 * last moved has not moved: the frame came under it, so each guard checks
 * instead, and one that moved waits. Another scroll is left to the check
 * at the press. `layout.restart()` makes every guard wait again, for a
 * dialog that closes over the view.
 */
/** Whether a scroll of `target` can move `frame`: the page's, one of an element that holds it (out through shadow hosts), or one inside it. */
function scrollMoves(target: EventTarget | null, frame: HTMLElement | null): boolean {
    /* The window itself, which a page's scroll may be sent to. */
    if (frame !== null && target !== null && (target as Window).window === target) {
        return true;
    }

    if (frame === null || !(target instanceof Node)) {
        return false;
    }

    if (target.nodeType === Node.DOCUMENT_NODE || frame.contains(target)) {
        return true;
    }

    for (let node: Node | null = frame; node !== null; ) {
        if (node === target) {
            return true;
        }

        const parent: Node | null = node.parentNode;

        node = typeof ShadowRoot !== 'undefined' && parent instanceof ShadowRoot ? parent.host : parent;
    }

    return false;
}

export function useSettleLayout(frame: RefObject<HTMLElement | null>): SettleSetup {
    const [setup] = useState(() => {
        const guards = new Set<SettleGuard>();
        let inside = false;
        /* Where the pointer last moved, from the window. */
        let moved: { x: number; y: number } | null = null;
        const layout: SettleLayout = {
            watch: (guard) => {
                guards.add(guard);

                return () => {
                    guards.delete(guard);
                };
            },
            origin: () => null,
            restart: () => guards.forEach((guard) => guard.restart()),
        };

        return {
            layout,
            check: () => {
                if (inside) {
                    guards.forEach((guard) => guard.check());
                }
            },
            onScroll: (event: Event) => {
                if (scrollMoves(event.target, frame.current)) {
                    guards.forEach((guard) => guard.rebase());
                }
            },
            onPointerMove: (event: PointerEvent) => {
                moved = { x: event.clientX, y: event.clientY };
            },
            onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => {
                const resting = event.pointerType === 'mouse' && moved !== null && moved.x === event.clientX && moved.y === event.clientY;

                inside = true;
                guards.forEach((guard) => (resting ? guard.check() : guard.rebase()));
            },
            onPointerLeave: () => {
                inside = false;
            },
        };
    });

    useLayoutEffect(() => {
        setup.check();
        queueMicrotask(setup.check);
    });

    useEffect(() => {
        const element = frame.current;
        const observer = typeof ResizeObserver === 'undefined' || element === null ? null : new ResizeObserver(() => setup.check());
        const root = element?.getRootNode();
        /* A scroll in a shadow root reaches its root, not the window. */
        const shadow = typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : null;

        if (element !== null) {
            observer?.observe(element);
        }

        window.addEventListener('scroll', setup.onScroll, { capture: true, passive: true });
        shadow?.addEventListener('scroll', setup.onScroll, { capture: true, passive: true });
        window.addEventListener('pointermove', setup.onPointerMove, { passive: true });

        return () => {
            observer?.disconnect();
            window.removeEventListener('scroll', setup.onScroll, { capture: true });
            shadow?.removeEventListener('scroll', setup.onScroll, { capture: true });
            window.removeEventListener('pointermove', setup.onPointerMove);
        };
    }, [setup, frame]);

    return useMemo(
        () => ({ layout: setup.layout, onPointerEnter: setup.onPointerEnter, onPointerLeave: setup.onPointerLeave }),
        [setup],
    );
}
