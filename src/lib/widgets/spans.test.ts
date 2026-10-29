import { describe, expect, it } from 'vitest';
import { widgetSpanClass } from './spans';

describe('widgetSpanClass', () => {
    it('maps a valid span to its grid class', () => {
        expect(widgetSpanClass(6)).toBe('col-span-12 md:col-span-6');
        expect(widgetSpanClass(12)).toBe('col-span-12 md:col-span-12');
    });

    /*
     | column_span is a tinyInteger with no database constraint, so nothing
     | stops a 40 or a 0 reaching here. Both must render rather than break
     | the grid.
     */
    it('clamps out-of-range spans into 1..12', () => {
        expect(widgetSpanClass(40)).toBe('col-span-12 md:col-span-12');
        expect(widgetSpanClass(0)).toBe('col-span-12 md:col-span-1');
        expect(widgetSpanClass(-3)).toBe('col-span-12 md:col-span-1');
    });

    it('rounds a fractional span rather than emitting a broken class', () => {
        expect(widgetSpanClass(6.7)).toBe('col-span-12 md:col-span-7');
    });
});
