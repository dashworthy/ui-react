import { useEffect, useState } from 'react';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

const UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', YEAR],
    ['month', MONTH],
    ['week', WEEK],
    ['day', DAY],
    ['hour', HOUR],
    ['minute', MINUTE],
];

const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/**
 * How long before `nowMs` the moment `thenMs` was, in the largest whole unit
 * it reaches: "just now" within a minute, then "5 minutes ago", "yesterday",
 * "last week", "3 months ago" and "2 years ago". A month is 30 days and a
 * year 365. A moment after now reads ahead ("in 5 minutes"), as a skewed
 * clock can give.
 */
export function relativeTime(thenMs: number, nowMs: number): string {
    const past = nowMs - thenMs;
    const size = Math.abs(past);

    for (const [unit, length] of UNITS) {
        if (size >= length) {
            const count = Math.floor(size / length);

            return format.format(past >= 0 ? -count : count, unit);
        }
    }

    return 'just now';
}

/** `now` when given, otherwise the time, read again each minute so relative times stay true. */
export function useMinuteClock(now?: Date): number {
    const [tick, setTick] = useState(() => Date.now());

    useEffect(() => {
        if (now !== undefined) {
            return;
        }

        const timer = setInterval(() => setTick(Date.now()), MINUTE);

        return () => clearInterval(timer);
    }, [now]);

    return now?.getTime() ?? tick;
}
