import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { relativeTime, useMinuteClock } from './relative-time';

const NOW = Date.UTC(2026, 11, 22, 14, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('relativeTime', () => {
    it('is "just now" within a minute either way', () => {
        expect(relativeTime(NOW, NOW)).toBe('just now');
        expect(relativeTime(NOW - 59_000, NOW)).toBe('just now');
        expect(relativeTime(NOW + 30_000, NOW)).toBe('just now');
    });

    it('counts whole minutes, then hours, then days', () => {
        expect(relativeTime(NOW - MINUTE, NOW)).toBe('1 minute ago');
        expect(relativeTime(NOW - 59 * MINUTE - 59_000, NOW)).toBe('59 minutes ago');
        expect(relativeTime(NOW - HOUR, NOW)).toBe('1 hour ago');
        expect(relativeTime(NOW - 23 * HOUR - 59 * MINUTE, NOW)).toBe('23 hours ago');
        expect(relativeTime(NOW - DAY, NOW)).toBe('1 day ago');
        expect(relativeTime(NOW - 6 * DAY, NOW)).toBe('6 days ago');
    });

    it('says a count of one as a number, as "yesterday" can be the wrong calendar day', () => {
        // 23:30 to 00:10 the next day is under an hour, and 00:10 to 23:50 the same day is under a day.
        expect(relativeTime(NOW - 25 * HOUR, NOW)).toBe('1 day ago');
        expect(relativeTime(NOW - 8 * DAY, NOW)).toBe('1 week ago');
    });

    it('counts weeks, then months, then years', () => {
        expect(relativeTime(NOW - 7 * DAY, NOW)).toBe('1 week ago');
        expect(relativeTime(NOW - 29 * DAY, NOW)).toBe('4 weeks ago');
        expect(relativeTime(NOW - 30 * DAY, NOW)).toBe('1 month ago');
        expect(relativeTime(NOW - 364 * DAY, NOW)).toBe('12 months ago');
        expect(relativeTime(NOW - 365 * DAY, NOW)).toBe('1 year ago');
        expect(relativeTime(NOW - 3 * 365 * DAY, NOW)).toBe('3 years ago');
    });

    it('says a moment past now is ahead, as a skewed clock gives', () => {
        expect(relativeTime(NOW + 5 * MINUTE, NOW)).toBe('in 5 minutes');
    });
});

describe('useMinuteClock', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('reads the time again each minute', () => {
        vi.useFakeTimers({ now: NOW });
        const { result } = renderHook(() => useMinuteClock());

        expect(result.current).toBe(NOW);

        act(() => vi.advanceTimersByTime(MINUTE));
        expect(result.current).toBe(NOW + MINUTE);
    });

    it('reads the time again at once when its fixed time is taken away', () => {
        vi.useFakeTimers({ now: NOW });
        const { result, rerender } = renderHook(({ now }: { now?: Date }) => useMinuteClock(now), {
            initialProps: { now: new Date(NOW - HOUR) } as { now?: Date },
        });

        act(() => vi.advanceTimersByTime(5 * MINUTE));
        rerender({ now: undefined });

        expect(result.current).toBe(NOW + 5 * MINUTE);
    });

    it('reads no time while rendering, so a server render and its hydration agree', () => {
        const read = vi.spyOn(Date, 'now');
        const Probe = () => String(useMinuteClock());

        try {
            expect(renderToString(createElement(Probe))).toBe('null');
            expect(read).not.toHaveBeenCalled();
        } finally {
            read.mockRestore();
        }
    });

    it('keeps to the moment it is given, and stops reading the time', () => {
        vi.useFakeTimers({ now: NOW });
        const given = new Date(NOW - HOUR);
        const { result, unmount } = renderHook(() => useMinuteClock(given));

        act(() => vi.advanceTimersByTime(5 * MINUTE));
        expect(result.current).toBe(NOW - HOUR);
        expect(vi.getTimerCount()).toBe(0);
        unmount();
    });
});
