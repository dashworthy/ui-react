import { describe, expect, it } from 'vitest';
import * as api from './run-tree';

describe('run-tree entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the run tree', () => {
        expect(Object.keys(api).sort()).toEqual(['RunTree']);
        expect(typeof api.RunTree).toBe('function');
    });
});
