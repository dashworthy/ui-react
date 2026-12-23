import { describe, expect, it } from 'vitest';
import { momentMs } from '../../lib/grid/cell-format';
import { manyVersions } from './version-fixtures';

describe('manyVersions', () => {
    it('gives the older versions a story loads earlier times than the versions it already lists', () => {
        const listed = manyVersions(20, 31);
        const loaded = manyVersions(10, 21);
        const times = [...loaded, ...listed].map((version) => momentMs(version.savedAt) ?? Number.NaN);

        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(new Set(times).size).toBe(times.length);
    });
});
