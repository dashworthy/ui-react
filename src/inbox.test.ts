import { describe, expect, it } from 'vitest';
import * as api from './inbox';

describe('inbox entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the inbox', () => {
        expect(Object.keys(api).sort()).toEqual(['RunInbox']);
        expect(typeof api.RunInbox).toBe('function');
    });
});
