import { describe, expect, it } from 'vitest';
import * as api from './branch-graph';

describe('branch-graph entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the branch graph', () => {
        expect(Object.keys(api).sort()).toEqual(['BranchGraph']);
        expect(typeof api.BranchGraph).toBe('function');
    });
});
