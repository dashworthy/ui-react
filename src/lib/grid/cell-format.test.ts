import { describe, expect, it } from 'vitest';
import { chipSeverity, formatDateCell, momentMs } from './cell-format';

describe('chipSeverity', () => {
    it("takes a mapped value's severity", () => {
        expect(chipSeverity('owner', { severity: { owner: 'danger' } })).toBe(
            'danger',
        );
    });

    it('takes the default severity for an unmapped value', () => {
        expect(
            chipSeverity('member', {
                severity: { owner: 'danger' },
                default_severity: 'info',
            }),
        ).toBe('info');
    });

    it('is secondary with no severities', () => {
        expect(chipSeverity('member', {})).toBe('secondary');
    });

    it('treats an unknown severity as absent', () => {
        expect(chipSeverity('owner', { severity: { owner: 'loud' } })).toBe(
            'secondary',
        );
    });

    it('falls back for a value that cannot be read as text', () => {
        // JSON can hold an object whose own toString is not a function.
        expect(
            chipSeverity(
                { toString: 'owner' },
                { severity: { owner: 'danger' } },
            ),
        ).toBe('secondary');
    });

    it('looks a number up by its text', () => {
        expect(chipSeverity(2, { severity: { 2: 'success' } })).toBe('success');
    });
});

describe('formatDateCell', () => {
    it('shows a UTC timestamp in London summer time', () => {
        expect(
            formatDateCell('2026-07-01 13:30:00', 'datetime', {
                timeZone: 'Europe/London',
            }),
        ).toBe('Jul 1, 2026, 2:30 PM');
    });

    it("keeps a value's own offset", () => {
        expect(
            formatDateCell('2026-07-01T13:30:00+02:00', 'datetime', {
                timeZone: 'UTC',
            }),
        ).toBe('Jul 1, 2026, 11:30 AM');
    });

    it('reads a Z timestamp with microseconds as UTC', () => {
        expect(
            formatDateCell('2026-07-01T13:30:00.000000Z', 'datetime', {
                timeZone: 'Europe/London',
            }),
        ).toBe('Jul 1, 2026, 2:30 PM');
    });

    it("shows a date column's timestamp as its day in the zone", () => {
        expect(
            formatDateCell('2026-03-02 02:00:00', 'date', {
                timeZone: 'America/New_York',
            }),
        ).toBe('Mar 1, 2026');
    });

    it('keeps a calendar date on its day', () => {
        expect(
            formatDateCell('2026-03-01', 'date', {
                timeZone: 'America/New_York',
            }),
        ).toBe('Mar 1, 2026');
    });

    it('keeps a clock time at its time', () => {
        expect(
            formatDateCell('14:30:00', 'time', { timeZone: 'Asia/Tokyo' }),
        ).toBe('2:30 PM');
    });

    it("shows a clock time's seconds when they are not zero", () => {
        expect(formatDateCell('14:30:15', 'time')).toBe('2:30:15 PM');
    });

    it('formats with a day-first PHP format', () => {
        expect(
            formatDateCell('2026-07-01 13:05:00', 'datetime', {
                timeZone: 'UTC',
                format: 'd/m/Y H:i',
            }),
        ).toBe('01/07/2026 13:05');
    });

    it('prints an escaped letter as written', () => {
        expect(
            formatDateCell('2026-03-01', 'date', { format: 'jS \\o\\f F' }),
        ).toBe('1st of March');
    });

    it("reads PHP's day, month, year and time characters", () => {
        expect(
            formatDateCell('2026-03-02 09:05:07', 'datetime', {
                format: 'D l N w | M n m F | Y y | g G h H i s a A',
            }),
        ).toBe('Mon Monday 1 1 | Mar 3 03 March | 2026 26 | 9 9 09 09 05 07 am AM');
    });

    it('gives each day its ordinal suffix', () => {
        const days = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31];

        expect(
            days.map((day) =>
                formatDateCell(`2026-01-${String(day).padStart(2, '0')}`, 'date', {
                    format: 'jS',
                }),
            ),
        ).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st']);
    });

    it('fills the day characters of a clock time with today in the zone', () => {
        expect(
            formatDateCell('14:30:00', 'time', {
                timeZone: 'Asia/Tokyo',
                format: 'Y-m-d H:i',
                now: new Date('2026-07-01T23:30:00Z'),
            }),
        ).toBe('2026-07-02 14:30');
    });

    it('shows an unreadable value as written', () => {
        expect(formatDateCell('soon', 'datetime')).toBe('soon');
    });

    it('shows an impossible date as written', () => {
        expect(formatDateCell('2026-02-30', 'date')).toBe('2026-02-30');
    });

    it('shows a number as written', () => {
        expect(formatDateCell(1751376600, 'datetime')).toBe('1751376600');
    });

    it('falls back to UTC for a timezone it does not know', () => {
        expect(
            formatDateCell('2026-07-01 13:30:00', 'datetime', {
                timeZone: 'Not/A_Zone',
            }),
        ).toBe('Jul 1, 2026, 1:30 PM');
    });

    it('uses the default for a format that is not text', () => {
        expect(formatDateCell('2026-03-01', 'date', { format: 5 })).toBe(
            'Mar 1, 2026',
        );
    });

    it("shows a date column's midnight UTC as its calendar day", () => {
        // Laravel's date cast sends 2026-03-01 as midnight UTC.
        expect(
            formatDateCell('2026-03-01T00:00:00.000000Z', 'date', {
                timeZone: 'America/New_York',
            }),
        ).toBe('Mar 1, 2026');
    });

    it("still moves a datetime column's midnight UTC into the zone", () => {
        expect(
            formatDateCell('2026-03-01T00:00:00.000000Z', 'datetime', {
                timeZone: 'America/New_York',
            }),
        ).toBe('Feb 28, 2026, 7:00 PM');
    });

    it('reads a year before 100 as written', () => {
        expect(formatDateCell('0050-06-15 08:00:00', 'datetime')).toBe(
            'Jun 15, 0050, 8:00 AM',
        );
        expect(formatDateCell('0050-06-15', 'date', { format: 'l' })).toBe(
            'Wednesday',
        );
        expect(formatDateCell('0000-02-29', 'date')).toBe('Feb 29, 0000');
        expect(formatDateCell('0000-06-15 12:00:00', 'datetime')).toBe(
            'Jun 15, 0000, 12:00 PM',
        );
    });

    it('shows a value with an impossible offset as written', () => {
        expect(formatDateCell('2026-07-01T13:30:00+99:99', 'datetime')).toBe(
            '2026-07-01T13:30:00+99:99',
        );
        expect(formatDateCell('2026-07-01T13:30:00+24:00', 'datetime')).toBe(
            '2026-07-01T13:30:00+24:00',
        );
    });

    it('shows a value that cannot be read as text as its JSON', () => {
        expect(formatDateCell({ toString: 'soon' }, 'datetime')).toBe(
            '{"toString":"soon"}',
        );
    });
});

describe('momentMs', () => {
    it('reads a moment with an offset, or none as UTC, as the cells do', () => {
        expect(momentMs('2026-12-22T14:03:07.000000Z')).toBe(Date.UTC(2026, 11, 22, 14, 3, 7));
        expect(momentMs('2026-12-22 14:03:07')).toBe(Date.UTC(2026, 11, 22, 14, 3, 7));
        expect(momentMs('2026-12-22T09:03:07-05:00')).toBe(Date.UTC(2026, 11, 22, 14, 3, 7));
    });

    it('reads a calendar day as its midnight in UTC', () => {
        expect(momentMs('2026-12-22')).toBe(Date.UTC(2026, 11, 22));
    });

    it('takes epoch milliseconds and dates as they are', () => {
        expect(momentMs(1_797_948_000_000)).toBe(1_797_948_000_000);
        expect(momentMs(new Date(1_797_948_000_000))).toBe(1_797_948_000_000);
    });

    it('keeps the milliseconds of a fraction of a second, as Laravel can send microseconds', () => {
        expect(momentMs('2026-12-22T14:03:07.250Z')).toBe(Date.UTC(2026, 11, 22, 14, 3, 7, 250));
        expect(momentMs('2026-12-22 14:03:07.123456')).toBe(Date.UTC(2026, 11, 22, 14, 3, 7, 123));
        expect(momentMs('2026-12-22T14:03:07.5+01:00')).toBe(Date.UTC(2026, 11, 22, 13, 3, 7, 500));
    });

    it('is null for epoch milliseconds a Date cannot hold', () => {
        expect(momentMs(8.64e15)).toBe(8.64e15);
        expect(momentMs(8.64e15 + 1)).toBeNull();
        expect(momentMs(-8.64e15 - 1)).toBeNull();
    });

    it('is null for what is not a moment', () => {
        expect(momentMs('14:30')).toBeNull();
        expect(momentMs('2026-02-30T10:00:00Z')).toBeNull();
        expect(momentMs('soon')).toBeNull();
        expect(momentMs(Number.NaN)).toBeNull();
        expect(momentMs(new Date(Number.NaN))).toBeNull();
        expect(momentMs(null)).toBeNull();
    });
});
