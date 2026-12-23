import { describe, expect, it } from 'vitest';
import * as api from './crew';

describe('crew entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the crew', () => {
        expect(Object.keys(api).sort()).toEqual(['RunCrew']);
        expect(typeof api.RunCrew).toBe('function');
    });
});
