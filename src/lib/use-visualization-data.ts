import {
    useCallback,
    useEffect,
    useEffectEvent,
    useRef,
    useState,
} from 'react';
import { flushSync } from 'react-dom';
import { useUiAdapter } from '../adapter';

/** Where a visualization's fetch stands. */
export type FetchStatus = 'loading' | 'ready' | 'failed' | 'locked';

/** How strongly each status claims the view, when one view shows several fetches. */
const RANK: Record<FetchStatus, number> = {
    locked: 3,
    failed: 2,
    loading: 1,
    ready: 0,
};

/**
 * The status to show for a view built from several fetches (a chart's schema
 * and its data): a locked fetch wins, then a failed one, then one still
 * loading; only when all are ready is the view ready.
 */
export const worst = (...statuses: FetchStatus[]): FetchStatus =>
    statuses.reduce<FetchStatus>(
        (shown, status) => (RANK[status] > RANK[shown] ? status : shown),
        'ready',
    );

/**
 * POSTs `body` to a visualization endpoint (grid, chart or metric data, or a
 * schema) through the host's adapter, and posts again whenever the body's contents or
 * the url change, so an equal but freshly built body never refetches.
 *
 * The fetch is one `status`: `loading` from the moment a request for a new
 * body or url is due, then `ready`, `failed` or `locked`. Any outcome other
 * than ok or locked (a 403, 422, 500 or network failure) is `failed`,
 * recorded against the request that failed, and every new request starts
 * clean. The response and the status are the hook's own state, set only by
 * the latest request: a request that settles after a newer one began is
 * ignored, so it can neither overwrite the newer response, nor end
 * `loading`, nor count as a failure. The response is kept while a newer
 * request loads, so a grid can keep its old rows on screen. A new request
 * also aborts the one in flight, which only saves the network; the result
 * does not depend on it. A null url is a visualization with nowhere to
 * fetch from: nothing is posted and the status is `failed`.
 * While `enabled` is false nothing is posted (a page grid waiting for its
 * views) and the status is `ready`.
 *
 * A 423 (the endpoint sits behind a step-up the person has not passed
 * lately) is `locked`, not `failed`: the request is sent with
 * `confirmsLocally`, so the host does not send the whole page to its
 * confirm page, and the caller shows a "confirm to see this" state instead.
 */
export function useVisualizationData<T>(
    url: string | null,
    body: object,
    { enabled = true }: { enabled?: boolean } = {},
): { status: FetchStatus; response: T | null; refetch: () => Promise<void> } {
    const { request: send } = useUiAdapter();
    const inFlight = useRef<AbortController | null>(null);
    const [data, setData] = useState<T | null>(null);
    /**
     * The status and the request (url and body) it belongs to. A status
     * recorded for any other request (an older one that settled before the
     * newer one was posted) reads as `ready`.
     */
    const [outcome, setOutcome] = useState<{
        status: FetchStatus;
        forKey: string | null;
    }>({ status: 'ready', forKey: null });
    const latestRequest = useRef(0);
    const key = JSON.stringify(body);
    const attemptKey = `${url} ${key}`;
    const requestKey = enabled && url !== null ? attemptKey : null;
    const [trackedKey, setTrackedKey] = useState<string | null>(null);

    /** Resetting during render, not in the effect: a request for a new key starts loading and clean. */
    if (trackedKey !== requestKey) {
        setTrackedKey(requestKey);
        setOutcome({
            status: requestKey === null ? 'ready' : 'loading',
            forKey: attemptKey,
        });
    }

    /**
     * Posts the current request. `apply` sets the response's state: a fetch
     * for a change leaves the render to React, and a refetch renders at once,
     * so its promise settles with the new response on screen.
     */
    const fetchNow = useCallback((apply: (update: () => void) => void) => {
        if (url === null) {
            return Promise.resolve();
        }

        const request = ++latestRequest.current;
        const isSuperseded = () => request !== latestRequest.current;

        inFlight.current?.abort();
        const controller = new AbortController();
        inFlight.current = controller;

        return send<T>({ url, method: 'post' }, body, {
            confirmsLocally: true,
            signal: controller.signal,
        }).then((result) => {
            if (isSuperseded()) {
                return;
            }

            apply(() => {
                if (result.status === 'ok') {
                    setData(result.data);
                }

                setOutcome({
                    status:
                        result.status === 'ok'
                            ? 'ready'
                            : result.status === 'locked'
                              ? 'locked'
                              : 'failed',
                    forKey: attemptKey,
                });
            });
        });
    }, [send, url, body, attemptKey]);

    /**
     * A manual retry or reload clears the failure and shows loading from the
     * first render. Its promise settles once its response is on screen, or
     * once a newer request has taken its place. With no url there is nothing
     * to retry, and while disabled nothing is posted (the request it waits
     * for will be fresh), so nothing changes.
     */
    const refetch = useCallback(() => {
        if (!enabled || url === null) {
            return Promise.resolve();
        }

        setOutcome({ status: 'loading', forKey: attemptKey });

        return fetchNow(flushSync);
    }, [fetchNow, enabled, url, attemptKey]);

    const fetchForChange = useEffectEvent(() => {
        void fetchNow((update) => update());
    });

    useEffect(() => {
        if (!enabled || url === null) {
            return;
        }

        fetchForChange();
    }, [key, url, enabled]);

    let status: FetchStatus = 'ready';

    if (url === null) {
        status = 'failed';
    } else if (outcome.forKey === attemptKey) {
        status = outcome.status;
    }

    return { status, response: data, refetch };
}
