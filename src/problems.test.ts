import { describe, expect, it } from 'vitest';
import * as api from './problems';

describe('problems entry', () => {
    it('exports the list and the helpers a host needs to fill it and mark lines', () => {
        expect(Object.keys(api).sort()).toEqual(['ProblemsList', 'problemLineMarkers', 'problemsFromErrors']);
        expect(typeof api.ProblemsList).toBe('function');
    });
});
