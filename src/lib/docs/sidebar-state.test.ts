import { describe, expect, it } from 'vitest';

import { parseOpenGroups, sidebarKey } from './sidebar-state';

describe('sidebarKey', () => {
    it('keeps each version apart under a docs- key', () => {
        expect(sidebarKey('0.x')).toBe('docs-sidebar:0.x');
    });
});

describe('parseOpenGroups', () => {
    it('reads each group kept open or closed, and nothing else', () => {
        expect(parseOpenGroups('{"Reference":false,"Run work":true}')).toEqual({
            Reference: false,
            'Run work': true,
        });
        expect(parseOpenGroups('{"Reference":false,"Run work":"no"}')).toEqual({ Reference: false });
        expect(parseOpenGroups('["Reference"]')).toEqual({});
        expect(parseOpenGroups('null')).toEqual({});
        expect(parseOpenGroups('{not json')).toEqual({});
        expect(parseOpenGroups(null)).toEqual({});
    });
});
