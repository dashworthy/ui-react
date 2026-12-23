import { describe, expect, it } from 'vitest';
import * as api from './timeline';

describe('timeline entry', () => {
    /*
     | The entry holds the Gantt and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the timeline', () => {
        expect(Object.keys(api).sort()).toEqual(['Timeline']);
        expect(typeof api.Timeline).toBe('function');
    });
});
