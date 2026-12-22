import { useEffect, useState } from 'react';
import { toMs } from './time';
import type { RunMoment } from './types';

/**
 * Now, in epoch milliseconds, for a view's live times: it ticks each second
 * while `live` (pass `runsLive(run)`), and sets no timer otherwise. Going
 * live takes the clock up at once. A `clock` the app passes (its server's
 * time, or a story's fixed moment) is used as it is and never ticks; one
 * that cannot be read is ignored.
 */
export function useNow(live: boolean, clock?: RunMoment | null): number {
    const fixed = toMs(clock);
    const ticking = live && fixed === null;
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!ticking) {
            return;
        }

        setNow(Date.now());

        const timer = setInterval(() => setNow(Date.now()), 1_000);

        return () => clearInterval(timer);
    }, [ticking]);

    return fixed ?? now;
}
