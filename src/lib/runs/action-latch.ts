import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

/** What a latch holds: for which scope, the value sent to each target that still waits, and the target sent to last. */
type Held<V> = { scope: unknown; sent: ReadonlyMap<string, V>; last: string | null };

/**
 * A failure the host tells of: its text, how many have come (one set, or
 * changed to another; not one cleared), and the target it is taken to be
 * for, the one sent to last when it came.
 */
type Told = { text: string | null; count: number; target: string | null };

/** What a latch held for a scope, kept by a view that draws the latch's owner again (see `useActionLatch`'s `keep`). */
export type LatchKeep = Map<unknown, { told: Told; held: Held<unknown> }>;

export type ActionLatch<V> = {
    /** The value sent to `target` that still waits on the host, or null: its buttons take no other. */
    pending: (target: string) => V | null;
    /**
     * Sends `value` to `target`, calling `act`, unless a value sent there
     * still waits. True when it was sent. It reads what was sent as it now
     * is, so a second press before the next draw sends nothing.
     */
    send: (target: string, value: V, act: () => void) => boolean;
    /** The host's message, and the target it is for: the one sent to last when it came. Null when there is none, or nothing was sent. */
    failure: { target: string; text: string } | null;
    /** How many failures the host has told of: set, or changed to another. */
    count: number;
};

/**
 * A latch for a button that sends what a host acts on later (an answer to
 * a gate, a retry), so a target takes one value until the host says it was
 * not taken. After a send to a target, its value waits there. A `failure`
 * that is set, or changes, is taken to be for the target sent to last when
 * it comes: it shows there, and that target alone can send again. Other
 * targets still wait, until a later failure comes while they are the last
 * sent. So a host passes null as it sends, and its message when the send
 * fails, and the same message again counts. Neither the target drawn again
 * nor a new object from the host lets it send again: the latch is held by
 * the view, by target, not by the buttons. A target that changes (another
 * visit, another attempt) is another target, with nothing sent. Another
 * `scope` (another run) starts afresh, with nothing sent, no last target,
 * and no target for the failure.
 */
export function useActionLatch<V>(failure: string | null | undefined, scope: unknown, keep?: LatchKeep): ActionLatch<V> {
    const kept = keep?.get(scope);
    const [told, setTold] = useState<Told>(() => kept?.told ?? { text: null, count: 0, target: null });
    const [held, setHeld] = useState<Held<V>>(() => (kept?.held as Held<V> | undefined) ?? { scope, sent: new Map(), last: null });
    let now = told;
    let current = held;

    if (!Object.is(scope, held.scope)) {
        current = { scope, sent: new Map(), last: null };
        setHeld(current);

        if (now.target !== null) {
            now = { ...now, target: null };
            setTold(now);
        }
    }

    const text = failure || null;

    if (text !== now.text) {
        const target = text === null ? now.target : current.last;

        now = { text, count: text === null ? now.count : now.count + 1, target };
        setTold(now);

        /* The failure frees the target it is for, and no other. */
        if (text !== null && target !== null && current.sent.has(target)) {
            const sent = new Map(current.sent);

            sent.delete(target);
            current = { ...current, sent };
            setHeld(current);
        }
    }

    /* What the handlers read: the latest held, as a second press may come before the next draw. */
    const latest = useRef(current);

    useLayoutEffect(() => {
        latest.current = current;
        keep?.set(scope, { told: now, held: current as Held<unknown> });
    });

    const send = useCallback((target: string, value: V, act: () => void) => {
        const was = latest.current;

        if (was.sent.has(target)) {
            return false;
        }

        const next: Held<V> = { ...was, sent: new Map(was.sent).set(target, value), last: target };

        latest.current = next;
        setHeld(next);
        act();

        return true;
    }, []);

    const { sent } = current;
    const { count, target, text: said } = now;

    return useMemo(
        () => ({
            pending: (one: string) => sent.get(one) ?? null,
            send,
            failure: said !== null && target !== null ? { target, text: said } : null,
            count,
        }),
        [sent, count, target, said, send],
    );
}
