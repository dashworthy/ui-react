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

// Always a number: "yesterday" or "last week" names a calendar day or week, which whole
// 24-hour blocks do not, so it could contradict the date shown beside it.
const format = new Intl.RelativeTimeFormat('en', { numeric: 'always' });

/**
 * How long before `nowMs` the moment `thenMs` was, in the largest whole unit
 * it reaches: "just now" within a minute, then "5 minutes ago", "1 day ago",
 * "3 months ago" and "2 years ago". A day is 24 hours, a month 30 days and a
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

/**
 * The time relative times count from: `now` when given, otherwise the time
 * read once the component mounts and again each minute. Null until then, so
 * a server render and its hydration read no clock and agree. A client-only
 * app's first paint gets null too, and relative times a moment later. Taking
 * `now` away reads the time again at once.
 */
export function useMinuteClock(now?: Date): number | null {
    const [tick, setTick] = useState<number | null>(null);
    // Reading the clock: no fixed time was given.
    const live = now === undefined;

    useEffect(() => {
        if (!live) {
            return;
        }

        setTick(Date.now());
        const timer = setInterval(() => setTick(Date.now()), MINUTE);

        return () => clearInterval(timer);
    }, [live]);

    return now?.getTime() ?? tick;
}
