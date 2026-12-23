import { describe, expect, it } from 'vitest';
import * as api from './fleet';

describe('fleet entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the fleet', () => {
        expect(Object.keys(api).sort()).toEqual(['RunFleet']);
        expect(typeof api.RunFleet).toBe('function');
    });
});
