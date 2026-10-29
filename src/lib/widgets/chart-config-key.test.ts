import { describe, expect, it } from 'vitest';
import { chartConfigKey } from './chart-config-key';

describe('chartConfigKey', () => {
    it('leaves a single-word field unchanged', () => {
        expect(chartConfigKey('dataset_Signups')).toBe('dataset-signups');
    });

    /*
     | Server fields are `prefix_Header` — a multi-word header like
     | `dataset_New Signups` used verbatim would emit an invalid CSS
     | custom-property name (`--color-dataset_New Signups`), which computes
     | to nothing and drops the mark's theme colour. This is the case that
     | mattered.
     */
    it('slugifies a multi-word header into a valid CSS identifier', () => {
        const key = chartConfigKey('dataset_New Signups');

        expect(key).toBe('dataset-new-signups');
        expect(key).toMatch(/^[a-z0-9-]+$/);
        expect(key).not.toContain(' ');
    });

    it('collapses punctuation and repeated separators', () => {
        expect(chartConfigKey('dataset_Monthly  Active--Users!')).toBe(
            'dataset-monthly-active-users',
        );
    });

    it('falls back to a placeholder when nothing alphanumeric survives', () => {
        expect(chartConfigKey('   ')).toBe('field');
        expect(chartConfigKey('---')).toBe('field');
    });
});
