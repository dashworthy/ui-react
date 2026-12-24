import { describe, expect, it } from 'vitest';
import * as api from './versions';
import * as main from './index';

describe('versions entry', () => {
    it('exports exactly the version history, the version timeline and the version compare', () => {
        expect(Object.keys(api).sort()).toEqual(['VersionCompare', 'VersionHistory', 'VersionTimeline']);
        expect(typeof api.VersionHistory).toBe('function');
        expect(typeof api.VersionTimeline).toBe('function');
        expect(typeof api.VersionCompare).toBe('function');
    });

    it('leaves the reason dialog, which other screens use too, in the main entry', () => {
        expect(typeof main.ReasonDialog).toBe('function');
        expect(typeof main.Textarea).toBe('function');
    });
});
