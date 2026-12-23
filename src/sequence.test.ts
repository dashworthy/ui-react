import { describe, expect, it } from 'vitest';
import * as api from './sequence';

describe('sequence entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the sequence diagram', () => {
        expect(Object.keys(api).sort()).toEqual(['SequenceDiagram']);
        expect(typeof api.SequenceDiagram).toBe('function');
    });
});
