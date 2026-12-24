import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { readFields, rowMatches } from './field-table';
import { cpuMs } from '../../test-timing';

const code = (text: string) => createElement('code', null, text);

const head = ['Field', 'Required', 'Meaning'];

describe('readFields', () => {
    it('turns a Required column into a badge, and keeps the others', () => {
        const read = readFields(head, [
            [code('type'), 'no', 'agent, the default.'],
            [code('worker'), 'yes', 'A name under workers.'],
            [code('prompt'), 'Yes', 'The instructions.'],
            [code('gates'), 'no', 'The gates, by name.'],
        ]);

        expect(read.columns).toEqual([0, 2]);
        expect(read.rows.map((row) => row.required)).toEqual([false, true, true, false]);
        expect(read.hasRequired).toBe(true);
    });

    it('turns a Default column into a line, with required and none as no default', () => {
        const enter = code('enter');
        const read = readFields(
            ['Field', 'Default', 'What it does'],
            [
                [code('prompt'), 'required', 'The question.'],
                [code('at'), enter, 'When.'],
                [code('when'), 'none', 'A condition.'],
                [code('since'), '—', 'A stage before the gate.'],
                [code('skillsScope'), 'not set', 'Loom no longer reads it.'],
            ],
        );

        expect(read.columns).toEqual([0, 2]);
        expect(read.rows.map((row) => [row.required, row.fallback])).toEqual([
            [true, null],
            [false, enter],
            [false, null],
            [false, null],
            [false, 'not set'],
        ]);
    });

    it('reads a table with neither column as it is', () => {
        const read = readFields(['Field', 'What it holds'], [[code('launch'), 'A command.']]);

        expect(read.columns).toEqual([0, 1]);
        expect(read.rows).toEqual([{ required: false, fallback: null }]);
        expect(read.hasRequired).toBe(false);
    });
});

describe('rowMatches', () => {
    const worker = 'worker A name under workers.';

    it('matches every word of the filter, in any case', () => {
        expect(rowMatches(worker, 'worker')).toBe(true);
        expect(rowMatches(worker, 'NAME workers')).toBe(true);
        expect(rowMatches(worker, 'prompt')).toBe(false);
        expect(rowMatches(worker, '  ')).toBe(true);
    });
});

describe('long or odd input', () => {
    it('reads cells with Windows line ends, or in a long run of spaces', () => {
        const spaces = ' '.repeat(100_000);
        const read = readFields(
            ['Field', 'Required', 'Default', 'Meaning'],
            [
                [code('a'), 'yes\r\n', 'none\r\n', 'A field.'],
                [code('b'), `${spaces}no${spaces}`, `${spaces}—`, 'Another.'],
            ],
        );

        expect(read.rows.map((row) => [row.required, row.fallback])).toEqual([
            [true, null],
            [false, null],
        ]);
    });

    it('matches a long hostile filter against a long row in linear time', () => {
        const text = `${'a'.repeat(200_000)}\r\n${'a '.repeat(50_000)}`;
        const took = cpuMs(() => {
            expect(rowMatches(text, `${'a'.repeat(100_000)}b ${'a '.repeat(50_000)}`)).toBe(false);
            expect(rowMatches(text, ` ${' \t\r\n'.repeat(50_000)} `)).toBe(true);
        });

        expect(took).toBeLessThan(1000);
    });
});
