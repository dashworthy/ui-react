/**
 * Pure helpers behind a grid cell's display: a chip's severity, and a date,
 * datetime or time value read, moved into the app's timezone and formatted.
 * Kept apart from the cell renderer so they can be tested without React.
 */

/** The severities dashworthy/visualizations' Chip column can send. */
export const SEVERITIES = [
    'success',
    'info',
    'warning',
    'danger',
    'primary',
    'secondary',
    'contrast',
] as const;

export type Severity = (typeof SEVERITIES)[number];

/**
 * A cell value as text. JSON can hold an object whose own `toString` is not
 * a function, which `String` cannot convert: that value is shown as its JSON
 * rather than breaking the grid's render.
 */
export function cellText(value: unknown): string {
    try {
        return String(value);
    } catch {
        try {
            return JSON.stringify(value) ?? '';
        } catch {
            return '';
        }
    }
}

/** A number as a database may send it as text, as a decimal column does: digits, a point and an exponent. */
const NUMBER_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/** Each column's `meta.number_format` as Intl takes it, or null for options Intl refused. */
const numberFormats = new WeakMap<object, Intl.NumberFormat | null>();

/** The formatter for a column's `meta.number_format`, or null when it is not an object of options Intl takes. */
function numberFormatOf(options: unknown): Intl.NumberFormat | null {
    if (typeof options !== 'object' || options === null || Array.isArray(options)) {
        return null;
    }

    let format = numberFormats.get(options);

    if (format === undefined) {
        try {
            format = new Intl.NumberFormat('en-US', options as Intl.NumberFormatOptions);
        } catch {
            format = null;
        }

        numberFormats.set(options, format);
    }

    return format;
}

/**
 * The text a `number` cell shows for `value`: formatted with the column's `meta.number_format`, the options
 * `Intl.NumberFormat` takes, such as `{ style: 'currency', currency: 'USD', minimumFractionDigits: 2 }` for $15.00. A
 * finite number is formatted, and so is text that reads as one, as a database sends a decimal. A value that is neither,
 * a format that is not an object of options, or options Intl refuses, show the value's plain text, as before.
 */
export function formatNumberCell(value: unknown, numberFormat: unknown): string {
    const format = numberFormatOf(numberFormat);
    const number =
        typeof value === 'number'
            ? value
            : typeof value === 'string' && NUMBER_TEXT.test(value.trim())
              ? Number(value)
              : Number.NaN;

    return format !== null && Number.isFinite(number) ? format.format(number) : cellText(value);
}

const isSeverity = (value: unknown): value is Severity =>
    typeof value === 'string' && (SEVERITIES as readonly string[]).includes(value);

/**
 * A chip value's severity, from its column's meta: the `severity` map's entry
 * for the value (JSON keys are strings, so a number is looked up by its
 * text), otherwise `default_severity`, otherwise `secondary`. A severity the
 * grid does not know counts as absent.
 */
export function chipSeverity(
    value: unknown,
    meta: Record<string, unknown>,
): Severity {
    const map = meta.severity;
    const mapped =
        typeof map === 'object' && map !== null
            ? (map as Record<string, unknown>)[cellText(value)]
            : undefined;

    if (isSeverity(mapped)) {
        return mapped;
    }

    return isSeverity(meta.default_severity) ? meta.default_severity : 'secondary';
}

/** A date or time split into what a format prints; `weekday` is 0 for Sunday. */
type DateParts = {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
    weekday: number;
};

/**
 * What a cell value holds: a calendar day, a clock time (neither is shifted
 * into a timezone), or a moment, as milliseconds since the epoch.
 */
type DateValue =
    | { kind: 'day'; year: number; month: number; day: number }
    | { kind: 'clock'; hour: number; minute: number; second: number }
    | { kind: 'moment'; epochMs: number };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const MOMENT =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * Milliseconds since the epoch of a UTC calendar time (`monthIndex` from 0).
 * Unlike `Date.UTC`, a year from 0 to 99 is that year, not 1900 to 1999.
 */
function utcMs(
    year: number,
    monthIndex: number,
    day: number,
    hour = 0,
    minute = 0,
    second = 0,
): number {
    const date = new Date(Date.UTC(2000, 0, 1, hour, minute, second));

    return date.setUTCFullYear(year, monthIndex, day);
}

const DAY_MS = 86_400_000;

const isDay = (year: number, month: number, day: number) =>
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= new Date(utcMs(year, month, 0)).getUTCDate();

const isClock = (hour: number, minute: number, second: number) =>
    hour <= 23 && minute <= 59 && second <= 59;

/**
 * Minutes east of UTC for `Z`, `+02`, `+0200` or `+02:00`; none is UTC.
 * Null for an offset no clock has (hours past 23 or minutes past 59).
 */
function offsetMinutes(offset: string | undefined): number | null {
    if (offset === undefined || offset.toUpperCase() === 'Z') {
        return 0;
    }

    const digits = offset.slice(1).replace(':', '');
    const hours = Number(digits.slice(0, 2));
    const minutes = Number(digits.slice(2) || 0);

    if (hours > 23 || minutes > 59) {
        return null;
    }

    return (offset.startsWith('-') ? -1 : 1) * (hours * 60 + minutes);
}

/**
 * Reads a value the way the database sends it. A moment with no offset is
 * UTC, as Laravel stores timestamps. Null when the value is not a date or
 * time this grid can read, including an impossible one (`2026-02-30`).
 */
function readDateValue(value: unknown): DateValue | null {
    if (typeof value !== 'string') {
        return null;
    }

    const text = value.trim();
    const day = DAY.exec(text);

    if (day) {
        const [year, month, date] = day.slice(1, 4).map(Number);

        return isDay(year, month, date)
            ? { kind: 'day', year, month, day: date }
            : null;
    }

    const clock = CLOCK.exec(text);

    if (clock) {
        const [hour, minute] = clock.slice(1, 3).map(Number);
        const second = Number(clock[3] ?? 0);

        return isClock(hour, minute, second)
            ? { kind: 'clock', hour, minute, second }
            : null;
    }

    const moment = MOMENT.exec(text);

    if (moment) {
        const [year, month, date, hour, minute] = moment.slice(1, 6).map(Number);
        const second = Number(moment[6] ?? 0);
        // A fraction of a second to the millisecond: Laravel can send microseconds.
        const millisecond = Number((moment[7] ?? '').slice(0, 3).padEnd(3, '0'));
        const offset = offsetMinutes(moment[8]);

        if (
            !isDay(year, month, date) ||
            !isClock(hour, minute, second) ||
            offset === null
        ) {
            return null;
        }

        return {
            kind: 'moment',
            epochMs:
                utcMs(year, month - 1, date, hour, minute, second) -
                offset * 60_000 +
                millisecond,
        };
    }

    return null;
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

/** A formatter that splits a moment into its parts in `timeZone`, or in UTC when the zone is unknown. */
function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
    let formatter = zoneFormatters.get(timeZone);

    if (formatter === undefined) {
        const options: Intl.DateTimeFormatOptions = {
            hourCycle: 'h23',
            era: 'short',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        };

        try {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
        } catch {
            formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
        }

        zoneFormatters.set(timeZone, formatter);
    }

    return formatter;
}

const weekdayOf = (year: number, month: number, day: number) =>
    new Date(utcMs(year, month - 1, day)).getUTCDay();

/** A moment's parts as a clock and calendar in `timeZone` show it. */
function partsIn(epochMs: number, timeZone: string): DateParts {
    const parts = Object.fromEntries(
        zoneFormatter(timeZone)
            .formatToParts(new Date(epochMs))
            .map((part) => [part.type, part.value]),
    );
    const [month, day] = [parts.month, parts.day].map(Number);
    // The year before 1 AD is 1 BC: as PHP counts years, year 0, then -1.
    const year =
        parts.era === 'BC' ? 1 - Number(parts.year) : Number(parts.year);

    return {
        year,
        month,
        day,
        hour: Number(parts.hour),
        minute: Number(parts.minute),
        second: Number(parts.second),
        weekday: weekdayOf(year, month, day),
    };
}

const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad2 = (value: number) => String(value).padStart(2, '0');

/** English ordinal suffix of a day of the month, as PHP's `S`. */
function ordinalSuffix(day: number): string {
    if (day >= 11 && day <= 13) {
        return 'th';
    }

    return ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th';
}

/** What one PHP `date()` format character prints, or undefined for one printed as written. */
function formatCharacter(character: string, parts: DateParts): string | undefined {
    const hour12 = parts.hour % 12 || 12;

    switch (character) {
        case 'd':
            return pad2(parts.day);
        case 'D':
            return WEEKDAYS[parts.weekday].slice(0, 3);
        case 'j':
            return String(parts.day);
        case 'l':
            return WEEKDAYS[parts.weekday];
        case 'N':
            return String(parts.weekday || 7);
        case 'S':
            return ordinalSuffix(parts.day);
        case 'w':
            return String(parts.weekday);
        case 'F':
            return MONTHS[parts.month - 1];
        case 'M':
            return MONTHS[parts.month - 1].slice(0, 3);
        case 'm':
            return pad2(parts.month);
        case 'n':
            return String(parts.month);
        case 'Y':
            return (
                (parts.year < 0 ? '-' : '') +
                String(Math.abs(parts.year)).padStart(4, '0')
            );
        case 'y':
            return pad2(Math.abs(parts.year) % 100);
        case 'a':
            return parts.hour < 12 ? 'am' : 'pm';
        case 'A':
            return parts.hour < 12 ? 'AM' : 'PM';
        case 'g':
            return String(hour12);
        case 'G':
            return String(parts.hour);
        case 'h':
            return pad2(hour12);
        case 'H':
            return pad2(parts.hour);
        case 'i':
            return pad2(parts.minute);
        case 's':
            return pad2(parts.second);
        default:
            return undefined;
    }
}

/**
 * Formats `parts` with a PHP `date()` format, for the characters listed in
 * the README; `\` prints the next character as written, as does any other
 * character.
 */
function formatPhp(format: string, parts: DateParts): string {
    let text = '';

    for (let index = 0; index < format.length; index++) {
        const character = format[index];

        if (character === '\\') {
            index++;
            text += format[index] ?? '';
        } else {
            text += formatCharacter(character, parts) ?? character;
        }
    }

    return text;
}

/** The furthest a `Date` reaches either side of the epoch, in milliseconds. */
const DATE_LIMIT_MS = 8.64e15;

/**
 * Milliseconds since the epoch of `value`, read as a cell reads it: an ISO
 * 8601 moment with its offset (none is UTC) and its fraction of a second to
 * the millisecond, or a calendar day at its midnight in UTC. A number is
 * epoch milliseconds, never seconds, and a `Date` is taken as it is. Null for
 * anything else: a clock time, as it names no day, and a number a `Date`
 * cannot hold.
 */
export function momentMs(value: unknown): number | null {
    if (value instanceof Date || typeof value === 'number') {
        const ms = value instanceof Date ? value.getTime() : value;

        return Number.isFinite(ms) && Math.abs(ms) <= DATE_LIMIT_MS ? ms : null;
    }

    const read = readDateValue(value);

    if (read?.kind === 'moment') {
        return read.epochMs;
    }

    return read?.kind === 'day' ? utcMs(read.year, read.month - 1, read.day) : null;
}

export type DateColumnType = 'date' | 'datetime' | 'time';

export type DateCellOptions = {
    /** The IANA zone moments are shown in (the adapter's `timezone`); UTC when absent. */
    timeZone?: string;
    /** The column's `meta.format`: a PHP `date()` format; anything but text is ignored. */
    format?: unknown;
    /** Now, for a clock time's day characters; the real now when absent. */
    now?: Date;
};

/**
 * The text a `date`, `datetime` or `time` cell shows for `value`. A moment is
 * moved into `timeZone`; a calendar day or a clock time is shown as written.
 * In a `date` column a moment at exactly midnight UTC is a calendar day, as
 * Laravel's `date` cast sends one, so it is not moved to the day before in a
 * zone west of UTC.
 * The column's PHP `format` is used when given, otherwise `Mar 1, 2026`,
 * `Mar 1, 2026, 2:30 PM` or `2:30 PM` (seconds when not zero), by what the
 * value holds and the column's type. A value that is not a readable date or
 * time is shown as written.
 */
export function formatDateCell(
    value: unknown,
    type: DateColumnType,
    { timeZone = 'UTC', format, now = new Date() }: DateCellOptions = {},
): string {
    let read = readDateValue(value);

    if (read === null) {
        return cellText(value);
    }

    if (
        type === 'date' &&
        read.kind === 'moment' &&
        ((read.epochMs % DAY_MS) + DAY_MS) % DAY_MS === 0
    ) {
        const day = new Date(read.epochMs);

        read = {
            kind: 'day',
            year: day.getUTCFullYear(),
            month: day.getUTCMonth() + 1,
            day: day.getUTCDate(),
        };
    }

    let parts: DateParts;
    let defaultFormat: string;

    if (read.kind === 'day') {
        parts = {
            ...read,
            hour: 0,
            minute: 0,
            second: 0,
            weekday: weekdayOf(read.year, read.month, read.day),
        };
        defaultFormat = 'M j, Y';
    } else if (read.kind === 'clock') {
        parts = { ...partsIn(now.getTime(), timeZone), ...read };
        defaultFormat = read.second === 0 ? 'g:i A' : 'g:i:s A';
    } else {
        parts = partsIn(read.epochMs, timeZone);
        defaultFormat =
            type === 'date'
                ? 'M j, Y'
                : type === 'time'
                  ? parts.second === 0
                      ? 'g:i A'
                      : 'g:i:s A'
                  : 'M j, Y, g:i A';
    }

    return formatPhp(typeof format === 'string' ? format : defaultFormat, parts);
}
