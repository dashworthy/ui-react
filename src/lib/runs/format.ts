import type { RunContext } from './types';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * A length of time in its two largest units: `45s`, `1m 05s`, `1h 02m`,
 * `3d 4h`; `<1s` for under a second. Rounded down, so a ticking clock never
 * runs ahead of itself. A negative or unreadable length is `0s`.
 */
export function formatDuration(ms: number): string {
    const length = Number.isFinite(ms) && ms > 0 ? ms : 0;

    if (length === 0) {
        return '0s';
    }

    if (length < SECOND) {
        return '<1s';
    }

    if (length < MINUTE) {
        return `${Math.floor(length / SECOND)}s`;
    }

    if (length < HOUR) {
        return `${Math.floor(length / MINUTE)}m ${pad(Math.floor((length % MINUTE) / SECOND))}s`;
    }

    if (length < DAY) {
        return `${Math.floor(length / HOUR)}h ${pad(Math.floor((length % HOUR) / MINUTE))}m`;
    }

    return `${Math.floor(length / DAY)}d ${Math.floor((length % DAY) / HOUR)}h`;
}

/** The formatters made so far, by zone; `undefined` keys the viewer's own, apart from an empty zone. */
const clockFormatters = new Map<string | undefined, Intl.DateTimeFormat>();

function clockFormatter(timeZone: string | undefined): Intl.DateTimeFormat {
    let formatter = clockFormatters.get(timeZone);

    if (!formatter) {
        const options: Intl.DateTimeFormatOptions = {
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
        };

        try {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
        } catch {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
        }

        clockFormatters.set(timeZone, formatter);
    }

    return formatter;
}

/**
 * The time of day of an epoch moment, with seconds (`2:03:07 PM`), in
 * `timeZone` (pass the adapter's `timezone`), the viewer's own zone without
 * one, and UTC for an empty zone or one the browser does not know, as the
 * grid shows its moments.
 */
export function formatClockTime(ms: number, timeZone?: string): string {
    // Some ICU versions put a narrow no-break space before AM or PM.
    return clockFormatter(timeZone).format(ms).replace(/ /g, ' ');
}

/** One decimal place below ten of a unit, none above, rounded down: never more than were used. */
function abbreviate(value: number, unit: string): string {
    const shown = value < 10 ? Math.floor(value * 10) / 10 : Math.floor(value);

    return `${shown}${unit}`;
}

/** A token count, short: `950`, `1.2k`, `12k`, `1.5M`. */
export function formatTokens(tokens: number): string {
    if (tokens < 1_000) {
        return String(Math.floor(tokens));
    }

    if (tokens < 1_000_000) {
        return abbreviate(tokens / 1_000, 'k');
    }

    return abbreviate(tokens / 1_000_000, 'M');
}

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/**
 * A cost in US dollars, to the cent: `$0.42`, and `<$0.01` for a cost too
 * small to show. A view takes a `formatCost` of the app's for another
 * currency.
 */
export function formatCost(amount: number): string {
    if (amount > 0 && amount < 0.005) {
        return '<$0.01';
    }

    return dollars.format(amount);
}

/** How full a context window is, from 0 to 1. */
export function contextShare({ used, limit }: RunContext): number {
    if (limit <= 0) {
        return 1;
    }

    return Math.min(1, Math.max(0, used / limit));
}

/** How tight a context window is: `high` from 80% full, `full` from 95%. */
export function contextLevel(context: RunContext): 'ok' | 'high' | 'full' {
    const share = contextShare(context);

    return share >= 0.95 ? 'full' : share >= 0.8 ? 'high' : 'ok';
}
