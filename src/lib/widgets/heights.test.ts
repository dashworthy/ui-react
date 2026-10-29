import { describe, expect, it } from 'vitest';
import { widgetHeightClass } from './heights';

describe('widgetHeightClass', () => {
    /*
     | One height per setting, for the whole card, whatever the widget is, so
     | a metric, a chart and a grid set to the same height line up in a row.
     | The class takes no widget type, so it cannot drift per type again.
     */
    it.each([
        ['xs', 'h-48'],
        ['short', 'h-72'],
        ['medium', 'h-96'],
        ['tall', 'h-128'],
        ['xl', 'h-160'],
    ] as const)('maps %s to one whole-card height, %s', (height, expected) => {
        expect(widgetHeightClass(height)).toBe(expected);
    });

    it('grows from extra short to extra tall', () => {
        const heights = (['xs', 'short', 'medium', 'tall', 'xl'] as const).map(
            (h) => widgetHeightClass(h),
        );
        expect(new Set(heights).size).toBe(5);
    });

    /*
     | Auto is not content-sized on purpose. A datagrid sized to its content
     | grows without bound as rows load. This pins the fallback so a later
     | "let's just make auto work" change has to delete a test to land.
     */
    it('falls auto back to medium', () => {
        expect(widgetHeightClass('auto')).toBe(widgetHeightClass('medium'));
    });
});
