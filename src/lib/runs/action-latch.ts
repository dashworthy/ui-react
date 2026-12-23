import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

/** A value sent to a target, and how many failures the host had told of when it was. */
type Sent<V> = { value: V; count: number };

/** What a latch holds: for which scope, what was sent where, and the target sent to last. */
type Held<V> = { scope: unknown; sent: ReadonlyMap<string, Sent<V>>; last: string | null };

/** A failure the host tells of, and how many have come: one set, or changed to another; not one cleared. */
type Told = { text: string | null; count: number };

export type ActionLatch<V> = {
    /** The value sent to `target` that still waits on the host, or null: its buttons take no other. */
    pending: (target: string) => V | null;
    /**
     * Sends `value` to `target`, calling `act`, unless a value sent there
     * still waits. True when it was sent. It reads what was sent as it now
     * is, so a second press before the next draw sends nothing.
     */
    send: (target: string, value: V, act: () => void) => boolean;
    /** The host's message on the last value sent, and where it went; null when there is none, or nothing was sent. */
    failure: { target: string; text: string } | null;
    /** How many failures the host has told of: set, or changed to another. */
    count: number;
};

/**
 * A latch for a button that sends what a host acts on later (an answer to
 * a gate, a retry), so a target takes one value until the host says it was
 * not taken. After a send to a target, its value waits there until
 * `failure` is set, or changes, after the send; the target's buttons can
 * then send again. Neither the target drawn again nor a new object from the
 * host lets it send again: the latch is held by the view, by target, not by
 * the buttons. A target that changes (another visit, another attempt) is
 * another target, with nothing sent. Another `scope` (another run) starts
 * afresh, with nothing sent and no last target.
 */
export function useActionLatch<V>(failure: string | null | undefined, scope: unknown): ActionLatch<V> {
    const [told, setTold] = useState<Told>({ text: null, count: 0 });
    const [held, setHeld] = useState<Held<V>>(() => ({ scope, sent: new Map(), last: null }));
    let now = told;
    let current = held;

    if ((failure || null) !== told.text) {
        now = { text: failure || null, count: failure ? told.count + 1 : told.count };
        setTold(now);
    }

    if (!Object.is(scope, held.scope)) {
        current = { scope, sent: new Map(), last: null };
        setHeld(current);
    }

    /* What the handlers read: the latest held and count, as a second press may come before the next draw. */
    const latest = useRef({ held: current, count: now.count });

    useLayoutEffect(() => {
        latest.current = { held: current, count: now.count };
    });

    const send = useCallback((target: string, value: V, act: () => void) => {
        const { held: was, count } = latest.current;

        if (was.sent.get(target)?.count === count) {
            return false;
        }

        const next: Held<V> = { ...was, sent: new Map(was.sent).set(target, { value, count }), last: target };

        latest.current = { held: next, count };
        setHeld(next);
        act();

        return true;
    }, []);

    const { sent, last } = current;
    const count = now.count;
    const text = now.text;

    return useMemo(
        () => ({
            pending: (target: string) => {
                const one = sent.get(target);

                return one !== undefined && one.count === count ? one.value : null;
            },
            send,
            failure: text !== null && last !== null ? { target: last, text } : null,
            count,
        }),
        [sent, last, count, text, send],
    );
}
