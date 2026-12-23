import { describe, expect, it } from 'vitest';
import { FilterOperator } from '../../headless';
import { describeValue, parseValue, showsValue, toRaw } from './filter-value';
import type { GridColumnSchema } from './types';

describe('parseValue', () => {
    it('coerces a boolean column value of "1" to the boolean true', () => {
        const value = parseValue('1', FilterOperator.Equals, 'boolean');
        expect(value).toBe(true);
        expect(typeof value).toBe('boolean');
    });

    it('coerces a boolean column value of "0" to the boolean false', () => {
        const value = parseValue('0', FilterOperator.Equals, 'boolean');
        expect(value).toBe(false);
        expect(typeof value).toBe('boolean');
    });

    it('coerces a number column value to a number', () => {
        expect(parseValue('42', FilterOperator.Equals, 'number')).toBe(42);
    });

    it('splits, trims, and drops empty entries for the `in` operator', () => {
        expect(parseValue('a, b , c', FilterOperator.In, 'text')).toEqual([
            'a',
            'b',
            'c',
        ]);
    });

    it('leaves a text value unchanged', () => {
        expect(parseValue('x', FilterOperator.Contains, 'text')).toBe('x');
    });
});

describe('toRaw', () => {
    it('returns an empty string for an undefined filter value', () => {
        expect(toRaw(undefined)).toBe('');
    });

    it('serializes a boolean true value to "1"', () => {
        expect(toRaw({ operator: FilterOperator.Equals, value: true })).toBe(
            '1',
        );
    });

    it('serializes a boolean false value to "0"', () => {
        expect(toRaw({ operator: FilterOperator.Equals, value: false })).toBe(
            '0',
        );
    });

    it('serializes a number value to its string form', () => {
        expect(toRaw({ operator: FilterOperator.Equals, value: 42 })).toBe(
            '42',
        );
    });

    it('serializes an array value (`in` operator) to a comma-joined string', () => {
        expect(
            toRaw({ operator: FilterOperator.In, value: ['a', 'b', 'c'] }),
        ).toBe('a,b,c');
    });

    it('round-trips through parseValue for boolean, number, text, and `in` array values', () => {
        const cases: Array<{
            operator: FilterOperator;
            value: unknown;
            type: GridColumnSchema['type'];
        }> = [
            { operator: FilterOperator.Equals, value: true, type: 'boolean' },
            {
                operator: FilterOperator.Equals,
                value: false,
                type: 'boolean',
            },
            { operator: FilterOperator.Equals, value: 42, type: 'number' },
            { operator: FilterOperator.Contains, value: 'x', type: 'text' },
            {
                operator: FilterOperator.In,
                value: ['a', 'b', 'c'],
                type: 'text',
            },
        ];

        for (const { operator, value, type } of cases) {
            const raw = toRaw({ operator, value });
            expect(parseValue(raw, operator, type)).toEqual(value);
        }
    });
});

describe('showsValue', () => {
    it.each([
        ['an in list of text', { operator: FilterOperator.In, value: ['admin', 'member'] }, 'chip'],
        ['text', { operator: FilterOperator.Contains, value: 'Ada' }, 'text'],
        ['a number', { operator: FilterOperator.GreaterThan, value: 10 }, 'number'],
        ['a boolean', { operator: FilterOperator.Equals, value: true }, 'boolean'],
    ] as const)('is true for %s, which its raw text sends back', (_label, value, type) => {
        expect(showsValue(value, type)).toBe(true);
    });

    it.each([
        ['an in list holding null', { operator: FilterOperator.In, value: [null] }],
        ['a notIn list holding null', { operator: FilterOperator.NotIn, value: [null] }],
        ['a list with null beside text', { operator: FilterOperator.In, value: ['admin', null] }],
        ['an entry holding a comma', { operator: FilterOperator.In, value: ['a,b'] }],
    ] as const)('is false for %s, which its raw text cannot send back', (_label, value) => {
        expect(showsValue(value, 'chip')).toBe(false);
    });

    it('reads a field with no column type, a floating one, as its trimmed text', () => {
        expect(showsValue({ operator: FilterOperator.GreaterThanOrEqualTo, value: '2026-01-01' }, undefined)).toBe(true);
        expect(showsValue({ operator: FilterOperator.In, value: [null] }, undefined)).toBe(false);
    });
});

describe('describeValue', () => {
    it('names null "(none)", and joins a list with commas', () => {
        expect(describeValue([null])).toBe('(none)');
        expect(describeValue(['admin', null])).toBe('admin, (none)');
        expect(describeValue('Ada')).toBe('Ada');
        expect(describeValue(null)).toBe('(none)');
    });
});
