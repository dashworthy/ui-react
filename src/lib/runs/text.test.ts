import { describe, expect, it } from 'vitest';
import { cutText, dataText, isolate, nodeName, plainText } from './text';

/*
 | Text from a run's data is a host's, and a JSON API may send a null, a
 | number or an object where a string goes. Each helper takes whatever
 | comes and gives a string, rather than throw.
 */
describe('plainText', () => {
    it('leaves out the bidirectional controls and marks', () => {
        expect(plainText('a\u202Eb\u2067c\u200Ed\u200Fe\u061Cf')).toBe('abcdef');
    });

    it.each([
        ['a number', 42, '42'],
        ['a bigint', 42n, '42'],
        ['null', null, ''],
        ['undefined', undefined, ''],
        ['an object', { name: 'x' }, ''],
        ['an array', ['x'], ''],
        ['true', true, ''],
    ])('writes %s as text', (_case, value, written) => {
        expect(plainText(value)).toBe(written);
    });
});

describe('dataText', () => {
    it('keeps a string as it is, controls and all, and writes a number', () => {
        expect(dataText('a\u202Eb')).toBe('a\u202Eb');
        expect(dataText(7)).toBe('7');
        expect(dataText(null)).toBe('');
        expect(dataText({})).toBe('');
    });
});

describe('nodeName', () => {
    it.each([
        ['its name', { id: 'a', name: 'Build' }, 'Build'],
        ['a number as its name', { id: 'a', name: 42 }, '42'],
        ['its id for a null name', { id: 'a', name: null }, 'a'],
        ['its id for no name', { id: 'a' }, 'a'],
        ['its id for a name of only controls', { id: 'a', name: '\u202E' }, 'a'],
        ['nothing with neither', {}, ''],
    ])('gives %s', (_case, node, name) => {
        expect(nodeName(node)).toBe(name);
    });
});

describe('isolate', () => {
    it('sets text apart between U+2068 and U+2069', () => {
        expect(isolate('\u05D1\u05E0\u05D9\u05D4')).toBe('\u2068\u05D1\u05E0\u05D9\u05D4\u2069');
    });
});

describe('cutText', () => {
    it('cuts text to the length given, the ellipsis the last character', () => {
        expect(cutText('abcdef', 4)).toBe('abc…');
        expect(cutText('abc', 4)).toBe('abc');
    });
});
