import { describe, expect, it } from 'vitest';
import {
    FilterOperator,
    serializeFilterSets,
} from '@dashworthy/visualizations-react';

describe('grid wiring', () => {
    it('imports the visualizations-react package via the alias', () => {
        expect(FilterOperator.Contains).toBe('contains');
        expect(typeof serializeFilterSets).toBe('function');
    });
});
