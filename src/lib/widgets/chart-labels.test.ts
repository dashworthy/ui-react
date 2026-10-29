import { describe, expect, it } from 'vitest';
import { formatAxisLabel, formatTooltipLabel } from './chart-labels';

describe('formatAxisLabel', () => {
    /*
     | Full ISO dates ("2026-10-03") as x-axis ticks crowded each other off
     | the axis. A date tick is short: month and day.
     */
    it('shortens an ISO date to month and day', () => {
        expect(formatAxisLabel('2026-10-03')).toBe('Oct 3');
    });

    /*
     | `new Date('2026-10-03')` is UTC midnight, which is still Oct 2 west of
     | Greenwich. The label must show the day the server wrote.
     */
    it('keeps the written day rather than shifting it by the timezone', () => {
        expect(formatAxisLabel('2026-01-01')).toBe('Jan 1');
        expect(formatAxisLabel('2026-12-31')).toBe('Dec 31');
    });

    it('shortens a midnight datetime to month and day', () => {
        expect(formatAxisLabel('2026-10-03T00:00:00.000000Z')).toBe('Oct 3');
        expect(formatAxisLabel('2026-10-03 00:00:00')).toBe('Oct 3');
    });

    /*
     | Hourly buckets would all read "Oct 3" without their time, so a
     | datetime that is not midnight keeps it, as written (no zone shift).
     */
    it('keeps the time of a datetime that is not midnight', () => {
        expect(formatAxisLabel('2026-10-03T14:30:00Z')).toBe('Oct 3, 2:30 PM');
        expect(formatAxisLabel('2026-10-03T09:05:00+02:00')).toBe(
            'Oct 3, 9:05 AM',
        );
    });

    it.each([
        ['a plain word', 'Pro', 'Pro'],
        ['a year-month', '2026-10', '2026-10'],
        ['an impossible date', '2026-02-30', '2026-02-30'],
        ['an impossible month', '2026-13-01', '2026-13-01'],
        [
            'a date inside other text',
            'Week of 2026-10-03',
            'Week of 2026-10-03',
        ],
        ['a number', 42, '42'],
    ])('leaves %s as written', (_case, value, expected) => {
        expect(formatAxisLabel(value)).toBe(expected);
    });

    it('renders a missing label as an empty string', () => {
        expect(formatAxisLabel(null)).toBe('');
        expect(formatAxisLabel(undefined)).toBe('');
    });
});

describe('formatTooltipLabel', () => {
    /*
     | Axis ticks drop the year to stay short; the tooltip is where a
     | reader checks exactly which day a point is, so it carries the year.
     */
    it('shows an ISO date with its year', () => {
        expect(formatTooltipLabel('2026-10-03')).toBe('Oct 3, 2026');
    });

    it('shows a datetime with its year and time', () => {
        expect(formatTooltipLabel('2026-10-03T14:30:00Z')).toBe(
            'Oct 3, 2026, 2:30 PM',
        );
        expect(formatTooltipLabel('2026-10-03T00:00:00Z')).toBe('Oct 3, 2026');
    });

    it('leaves a label that is not a date as written', () => {
        expect(formatTooltipLabel('Pro')).toBe('Pro');
    });
});
