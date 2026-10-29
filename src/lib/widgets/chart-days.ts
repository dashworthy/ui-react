import type { FloatingRange } from '../grid/saved-state';
import {
    FLOATING_FIELD_PREFIX,
    isIsoDate,
    parseRelativeDays,
    splitFilterSets,
} from '../grid/saved-state';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';

/** The days a chart's date axis spans; a missing bound is taken from the data. */
export type DayRange = { from: string | null; to: string | null };

type Row = Record<string, unknown>;

/** Mirrors Label::getFieldPrefix() in dashworthy/visualizations. */
const LABEL_FIELD_PREFIX = 'label_';

const DAY_MS = 86_400_000;

/**
 * Past this many days a fill is skipped rather than drawing tens of
 * thousands of zero points: a little over the longest rolling range.
 */
const MAX_FILLED_DAYS = 3660;

/**
 * Days are stepped as UTC calendar days, never as local midnight plus 24
 * hours: across a daylight saving change that lands an hour off and
 * repeats or skips a day.
 */
function dayNumber(day: string): number {
    const [year, month, date] = day.split('-').map(Number);

    return Date.UTC(year, month - 1, date) / DAY_MS;
}

function dayFromNumber(number: number): string {
    return new Date(number * DAY_MS).toISOString().slice(0, 10);
}

function addDays(day: string, days: number): string {
    return dayFromNumber(dayNumber(day) + days);
}

/** True for a plain YYYY-MM-DD day that exists (2026-02-30 does not). */
export function isCalendarDay(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        isIsoDate(value) &&
        dayFromNumber(dayNumber(value)) === value
    );
}

/**
 * Today's calendar day in `timeZone`, as YYYY-MM-DD. Pass the app's
 * timezone: the server resolves a rolling range and groups its rows by day
 * there, so a viewer whose own day differs (a New York evening is already
 * tomorrow in UTC) still counts the same days. Without a zone, the
 * viewer's own day.
 */
export function todayIn(
    timeZone: string | undefined,
    now: Date = new Date(),
): string {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        })
            .formatToParts(now)
            .map((part) => [part.type, part.value]),
    );

    return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The name a field carries after its `label_` or `floating_filter_` prefix. */
function fieldName(field: string, prefix: string): string {
    return field.startsWith(prefix) ? field.slice(prefix.length) : field;
}

/** The range's days, or null when neither bound is one. */
function resolveRange(range: FloatingRange, today: string): DayRange | null {
    const rollingDays = parseRelativeDays(range.from);
    const from =
        rollingDays !== null
            ? addDays(today, 1 - rollingDays)
            : isCalendarDay(range.from)
              ? range.from
              : null;
    const to = isCalendarDay(range.to) ? range.to : null;

    if (from === null && to === null) {
        return null;
    }

    return { from, to: to ?? (from !== null ? today : null) };
}

/**
 * The days a chart's date axis spans, from its floating date range, or
 * null without one. A rolling `-N days` start counts today as day 1, as the
 * server resolves it, and a range with only a start runs to today. `today`
 * must be the app's (see `todayIn`), not the viewer's.
 *
 * The schema names a date filter but not the column it reads, so the range
 * is matched to the axis by name: the filter named like the label
 * (`floating_filter_Date` for `label_Date`) sets the span. Without one, a
 * lone date range is taken as the axis', as on every date chart today; of
 * several named unlike the label, none is guessed at, and the days run from
 * the first row to the last.
 */
export function dayRangeFromFilterSets(
    filterSets: FilterSetPayload[] | null,
    today: string,
    labelField: string,
): DayRange | null {
    const ranges = splitFilterSets(filterSets)
        .floating.map((range) => ({
            name: fieldName(range.field, FLOATING_FIELD_PREFIX),
            days: resolveRange(range, today),
        }))
        .filter(
            (range): range is { name: string; days: DayRange } =>
                range.days !== null,
        );
    const labelName = fieldName(labelField, LABEL_FIELD_PREFIX);
    const named = ranges.find((range) => range.name === labelName);

    if (named) {
        return named.days;
    }

    return ranges.length === 1 ? ranges[0].days : null;
}

/**
 * Gives a date chart one row per calendar day. A chart only gets the days
 * that have rows, and its x axis is a category axis, so a skipped day
 * vanished from the axis and the labels were spaced unevenly. Each missing
 * day between the range's bounds (each bound defaulting to the first or
 * last row) gets a row of zeros.
 *
 * Only plain days are filled: words, datetimes or a mix are returned as
 * given. Rows outside the range are kept as they are, in date order; the
 * fill does not reach out to them.
 */
export function fillMissingDays(
    rows: Row[],
    labelField: string,
    datasetFields: string[],
    range: DayRange | null,
): Row[] {
    const labels = rows.map((row) => row[labelField]);

    if (rows.length === 0 || !labels.every(isCalendarDay)) {
        return rows;
    }

    const days = (labels as string[]).map(dayNumber);
    const start = range?.from ? dayNumber(range.from) : Math.min(...days);
    const end = range?.to ? dayNumber(range.to) : Math.max(...days);

    if (end < start || end - start > MAX_FILLED_DAYS) {
        return rows;
    }

    const present = new Set(days);
    const zeros = Object.fromEntries(datasetFields.map((field) => [field, 0]));
    const filled: Row[] = [];

    for (let day = start; day <= end; day++) {
        if (!present.has(day)) {
            filled.push({ [labelField]: dayFromNumber(day), ...zeros });
        }
    }

    return [...rows, ...filled].sort((first, second) =>
        String(first[labelField]).localeCompare(String(second[labelField])),
    );
}
