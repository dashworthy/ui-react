import { describe, expect, it } from 'vitest';
import { chartFamilyFor, datasetFamily } from './dataset-series';

describe('datasetFamily', () => {
    it('groups the cartesian types together', () => {
        for (const type of [
            'line',
            'bar',
            'area',
            'scatter',
            'bubble',
        ] as const) {
            expect(datasetFamily(type)).toBe('cartesian');
        }
    });

    it('groups pie and doughnut as radial', () => {
        expect(datasetFamily('pie')).toBe('radial');
        expect(datasetFamily('doughnut')).toBe('radial');
    });

    it('keeps radar in its own family', () => {
        expect(datasetFamily('radar')).toBe('radar');
    });
});

describe('chartFamilyFor', () => {
    it('accepts a set of cartesian types', () => {
        expect(chartFamilyFor(['line', 'bar'])).toEqual({
            family: 'cartesian',
        });
    });

    /*
     | A chart mixing a pie with a line is a definition error, not something to
     | render badly. Recharts cannot compose them, so this is caught here and
     | surfaced as the frame's error state rather than throwing mid-render.
     */
    it('rejects a chart mixing families', () => {
        expect(chartFamilyFor(['pie', 'line'])).toEqual({
            error: 'mixed-families',
        });
        expect(chartFamilyFor(['radar', 'bar'])).toEqual({
            error: 'mixed-families',
        });
    });
});
