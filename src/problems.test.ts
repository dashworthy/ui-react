import { describe, expect, it } from 'vitest';
import * as api from './problems';

describe('problems entry', () => {
    it('exports the list and the helpers a host needs to fill it, mark lines and show hidden characters', () => {
        expect(Object.keys(api).sort()).toEqual(['ProblemsList', 'markHiddenCharacters', 'problemLineMarkers', 'problemsFromErrors']);
        expect(typeof api.ProblemsList).toBe('function');
    });
});
