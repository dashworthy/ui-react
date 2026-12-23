import { useCallback, useState, useSyncExternalStore } from 'react';
import { toMs } from './time';
import type { RunMoment } from './types';

/** No now: what a server draws without the app's clock. */
const NO_NOW = () => null;

/**
 * Now, in epoch milliseconds, for a view's live times: it ticks each second
 * while `live` (pass `runsLive(run)`), and sets no timer otherwise. Going
 * live takes the clock up at once. A `clock` the app passes (its server's
 * time, or a story's fixed moment) is used as it is and never ticks; one
 * that cannot be read is ignored.
 *
 * Null on a server, and in the browser while it hydrates what a server
 * drew, unless the app passes its clock: the server's clock is not the
 * viewer's, so a live time drawn from it would not match the one hydration
 * draws. A view draws no running time while it is null; once the page has
 * hydrated, the viewer's clock takes over.
 */
export function useNow(live: boolean, clock?: RunMoment | null): number | null {
    const fixed = toMs(clock);
    const ticking = live && fixed === null;
    const [store] = useState(() => ({ now: Date.now() }));
    const subscribe = useCallback(
        (changed: () => void) => {
            if (!ticking) {
                return () => undefined;
            }

            const tick = () => {
                store.now = Date.now();
                changed();
            };

            tick();

            const timer = setInterval(tick, 1_000);

            return () => clearInterval(timer);
        },
        [store, ticking],
    );
    const now = useSyncExternalStore(subscribe, () => store.now, NO_NOW);

    return fixed ?? now;
}
