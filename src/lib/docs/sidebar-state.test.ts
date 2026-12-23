import { describe, expect, it } from 'vitest';

import { parseOpenGroups, sidebarKey } from './sidebar-state';

describe('sidebarKey', () => {
    it('keeps each version apart under a docs- key', () => {
        expect(sidebarKey('0.x')).toBe('docs-sidebar:0.x');
    });

    it('keeps two sites on one origin apart when each names itself', () => {
        expect(sidebarKey('0.x', 'loom')).toBe('docs-sidebar:loom:0.x');
        expect(sidebarKey('0.x', 'loom')).not.toBe(sidebarKey('0.x', 'weft'));
        expect(sidebarKey('0.x', 'loom')).not.toBe(sidebarKey('0.x'));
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

    it('keeps a group named like a key every object has as its own, and no other', () => {
        const groups = parseOpenGroups('{"constructor":false,"__proto__":false}');

        expect(Object.hasOwn(groups, 'constructor')).toBe(true);
        expect(Object.hasOwn(groups, '__proto__')).toBe(true);
        expect(Object.getPrototypeOf(groups)).toBe(Object.prototype);
        expect(Object.hasOwn(groups, 'toString')).toBe(false);
    });
});
