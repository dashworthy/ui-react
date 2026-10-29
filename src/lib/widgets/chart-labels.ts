/**
 * An ISO date, optionally followed by a time ("T" or a space) and a zone.
 * Anchored at both ends, so a date inside other text is not a date label.
 */
const ISO_DATE =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

type ParsedLabel = { date: Date; hasTime: boolean };

/**
 * Reads a chart label as a date only when it is an ISO date or datetime,
 * taking the wall-clock fields as written. `new Date('2026-10-03')` would be
 * UTC midnight, which is still Oct 2 west of Greenwich; building the Date
 * from the written fields keeps the day (and hour) the server wrote. An
 * impossible date such as 2026-02-30 rolls over in the Date constructor, so
 * it is rejected rather than shown as March 2.
 */
function parseDateLabel(value: string): ParsedLabel | null {
    const match = ISO_DATE.exec(value);

    if (!match) {
        return null;
    }

    const [, year, month, day, hours = '0', minutes = '0', seconds = '0'] =
        match;
    const date = new Date(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hours),
        Number(minutes),
        Number(seconds),
    );

    if (
        date.getFullYear() !== Number(year) ||
        date.getMonth() !== Number(month) - 1 ||
        date.getDate() !== Number(day)
    ) {
        return null;
    }

    return {
        date,
        hasTime: date.getHours() !== 0 || date.getMinutes() !== 0,
    };
}

function formatLabel(value: unknown, withYear: boolean): string {
    if (value === null || value === undefined) {
        return '';
    }

    const text = String(value);
    const parsed = parseDateLabel(text);

    if (!parsed) {
        return text;
    }

    // Newer ICU versions put a narrow no-break space before AM/PM; a plain
    // space reads the same and keeps the output stable across runtimes.
    return parsed.date
        .toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            ...(withYear ? { year: 'numeric' } : {}),
            ...(parsed.hasTime ? { hour: 'numeric', minute: '2-digit' } : {}),
        })
        .replace(/\u202f/g, ' ');
}

/**
 * Formats a chart's x-axis tick: an ISO date becomes "Oct 3", a datetime
 * that is not midnight "Oct 3, 2:30 PM". Any other label is shown as
 * written.
 */
export function formatAxisLabel(value: unknown): string {
    return formatLabel(value, false);
}

/**
 * Formats the label heading a chart tooltip: like `formatAxisLabel`, with
 * the year, since the tooltip is where a reader checks exactly which day a
 * point is.
 */
export function formatTooltipLabel(value: unknown): string {
    return formatLabel(value, true);
}
