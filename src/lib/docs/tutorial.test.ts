import { describe, expect, it } from 'vitest';

import { parseProgress, progressKey } from './tutorial';

describe('progressKey', () => {
    it('keeps each version and page apart under a docs- key', () => {
        expect(progressKey('0.x', 'getting-started')).toBe('docs-progress:0.x:getting-started');
        expect(progressKey('1.x', 'getting-started')).not.toBe(progressKey('0.x', 'getting-started'));
    });

    it('keeps two sites on one origin apart when each names itself', () => {
        expect(progressKey('0.x', 'getting-started', 'loom')).toBe('docs-progress:loom:0.x:getting-started');
        expect(progressKey('0.x', 'getting-started', 'loom')).not.toBe(progressKey('0.x', 'getting-started', 'weft'));
        expect(progressKey('0.x', 'getting-started', 'loom')).not.toBe(progressKey('0.x', 'getting-started'));
    });
});

describe('parseProgress', () => {
    it('reads a list of ids, and nothing else', () => {
        expect(parseProgress('["a","b"]')).toEqual(['a', 'b']);
        expect(parseProgress('["a",1]')).toEqual(['a']);
        expect(parseProgress('{"a":true}')).toEqual([]);
        expect(parseProgress('not json')).toEqual([]);
        expect(parseProgress(null)).toEqual([]);
    });
});
