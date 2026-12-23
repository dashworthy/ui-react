import { describe, expect, it } from 'vitest';
import * as api from './lanes';

describe('lanes entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the lanes', () => {
        expect(Object.keys(api).sort()).toEqual(['RunLanes']);
        expect(typeof api.RunLanes).toBe('function');
    });
});
