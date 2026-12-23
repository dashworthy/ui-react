import { describe, expect, it } from 'vitest';
import * as api from './versions';
import * as main from './index';

describe('versions entry', () => {
    it('exports exactly the version history', () => {
        expect(Object.keys(api).sort()).toEqual(['VersionHistory']);
        expect(typeof api.VersionHistory).toBe('function');
    });

    it('leaves the reason dialog, which other screens use too, in the main entry', () => {
        expect(typeof main.ReasonDialog).toBe('function');
        expect(typeof main.Textarea).toBe('function');
    });
});
