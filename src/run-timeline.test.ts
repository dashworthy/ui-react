import { describe, expect, it } from 'vitest';
import * as api from './run-timeline';

describe('run-timeline entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the run timeline', () => {
        expect(Object.keys(api).sort()).toEqual(['RunTimeline']);
        expect(typeof api.RunTimeline).toBe('function');
    });
});
