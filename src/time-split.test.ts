import { describe, expect, it } from 'vitest';
import * as api from './time-split';

describe('time-split entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the time split', () => {
        expect(Object.keys(api).sort()).toEqual(['TimeSplit']);
        expect(typeof api.TimeSplit).toBe('function');
    });
});
