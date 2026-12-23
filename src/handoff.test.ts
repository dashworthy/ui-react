import { describe, expect, it } from 'vitest';
import * as api from './handoff';

describe('handoff entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the handoff relay', () => {
        expect(Object.keys(api).sort()).toEqual(['HandoffRelay']);
        expect(typeof api.HandoffRelay).toBe('function');
    });
});
