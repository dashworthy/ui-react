/**
 * Pure date-range formatting and presets for the floating-filter date picker
 * in `FloatingFilterSidebar` (the filter panel beside a grid page's table),
 * kept apart from that chrome so it can be tested on its own.
 *
 * A date filter's value: fixed dates, or `days` for a rolling "last N days"
 * that counts today as day 1 and has no upper bound (saved as `-N days`, the
 * token dashboard widgets save and the server resolves each request).
 */
export type FloatingRangeValue = { from?: string; to?: string; days?: number };

const dateFormatter = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
});

/** Parse an ISO YYYY-MM-DD string as a LOCAL date (new Date('YYYY-MM-DD') would be UTC). */
export function parseIsoDate(value: string): Date {
    const [year, month, day] = value.split('-').map(Number);

    return new Date(year, month - 1, day);
}

/** Format a local Date as ISO YYYY-MM-DD. */
export function formatIsoDate(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${date.getFullYear()}-${month}-${day}`;
}

export function formatRangeLabel(value: FloatingRangeValue): string {
    if (value.days !== undefined) {
        return value.days === 1 ? 'Today' : `Last ${value.days} days`;
    }

    if (!value.from && !value.to) {
        return 'Any date';
    }

    const from = value.from
        ? dateFormatter.format(parseIsoDate(value.from))
        : '…';
    const to = value.to ? dateFormatter.format(parseIsoDate(value.to)) : '…';

    return `${from} – ${to}`;
}

/** True when the range has either bound set, or rolls. */
export function hasRangeValue(value: FloatingRangeValue): boolean {
    return Boolean(value.from || value.to || value.days);
}

/** How many of the floating filters have a value. */
export function activeRangeCount(
    values: Record<string, FloatingRangeValue>,
): number {
    return Object.values(values).filter(hasRangeValue).length;
}

/** The quick ranges offered beside the date picker, in display order. */
export const DATE_RANGE_PRESETS = [
    { key: 'today', label: 'Today' },
    { key: 'last7', label: 'Last 7 days' },
    { key: 'last30', label: 'Last 30 days' },
    { key: 'thisMonth', label: 'This month' },
    { key: 'thisYear', label: 'This year' },
] as const;

export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number]['key'];

/** `today` stepped back by `days - 1` calendar days: today counts as day 1. */
function lastDaysFrom(today: string, days: number): string {
    const date = parseIsoDate(today);
    date.setDate(date.getDate() - (days - 1));

    return formatIsoDate(date);
}

/** The dates a value covers on `today`: a rolling range runs from its first day to today. */
export function datesOn(
    value: FloatingRangeValue,
    today: string,
): { from?: string; to?: string } {
    if (value.days !== undefined) {
        return { from: lastDaysFrom(today, value.days), to: today };
    }

    return {
        ...(value.from ? { from: value.from } : {}),
        ...(value.to ? { to: value.to } : {}),
    };
}

/**
 * What a preset stands for. Today, Last 7 days and Last 30 days roll: a view
 * saved with one shows the same window on any day. This month and This year
 * are fixed at the day they are picked (`today`, the app's day; see
 * `todayIn`), because the server has no token for a calendar period.
 */
export function presetRange(
    preset: DateRangePreset,
    today: string,
): FloatingRangeValue {
    switch (preset) {
        case 'today':
            return { days: 1 };
        case 'last7':
            return { days: 7 };
        case 'last30':
            return { days: 30 };
        case 'thisMonth':
            return { from: `${today.slice(0, 7)}-01`, to: today };
        case 'thisYear':
            return { from: `${today.slice(0, 4)}-01-01`, to: today };
    }
}

/** The preset the value is, or null: a rolling value matches by days, a fixed one by dates. */
export function matchingPreset(
    value: FloatingRangeValue,
    today: string,
): DateRangePreset | null {
    const match = DATE_RANGE_PRESETS.find(({ key }) => {
        const range = presetRange(key, today);

        return (
            range.days === value.days &&
            range.from === value.from &&
            range.to === value.to
        );
    });

    return match?.key ?? null;
}
