import { describe, expect, it } from 'vitest';

import { argWords, filterWords, matches, matchingOptions } from './command-filter';
import { cpuMs } from '../../test-timing';

const row = (command: string, args: string, about: string, options: string[] = []) => ({
    program: 'loom',
    command,
    args,
    about,
    options,
});

const advance = row('advance', '<run> --reason <text> …', 'Move a run on', [
    '--reason <text>',
    '--record <name>=<value>',
]);
const all = [
    row('flows', '[--json]', 'List the flows', ['--json']),
    row('validate', '[-f <flow>]', 'Check a flow', ['-f, --file <flow>']),
    advance,
    row('next', '<run> [--json]', 'Carry a run on', ['--json']),
    row('export', '<run>', "Print a run's history as JSON"),
];

describe('matches', () => {
    it('matches the command, its arguments, its description and its options', () => {
        for (const query of ['advance', '<run>', 'move a run', 'record']) {
            expect(matches(advance, query)).toBe(true);
        }

        expect(matches(advance, 'export')).toBe(false);
    });

    it('finds the commands that take --json', () => {
        expect(all.filter((r) => matches(r, '--json')).map((r) => r.command)).toEqual(['flows', 'next']);
        expect(all.filter((r) => matches(r, 'json')).map((r) => r.command)).toEqual(['flows', 'next', 'export']);
    });
});

describe('filterWords', () => {
    it('drops a leading -- and the case', () => {
        expect(filterWords('  --Json  ')).toEqual(['json']);
        expect(filterWords('move  A run')).toEqual(['move', 'a', 'run']);
        expect(filterWords('   ')).toEqual([]);
    });
});

describe('matchingOptions', () => {
    it('gives the options that hold every word, and none for an empty filter', () => {
        expect(matchingOptions(advance, '--record')).toEqual(['--record <name>=<value>']);
        expect(matchingOptions(advance, 'text')).toEqual(['--reason <text>']);
        expect(matchingOptions(advance, '')).toEqual([]);
    });
});

describe('argWords', () => {
    it('keeps an option with its value, and a closing … with the word before it', () => {
        expect(argWords('<run> --reason <text> …')).toEqual(['<run>', '--reason <text> …']);
        expect(argWords('[-f <flow> | --pack <dir>] [--strict]')).toEqual([
            '[-f <flow>',
            '|',
            '--pack <dir>]',
            '[--strict]',
        ]);
    });
});

describe('long or odd input', () => {
    it('splits a usage on any space, such as a tab, a no-break space or a Windows line end', () => {
        expect(argWords('<run>\t--reason\u00a0<text>  …')).toEqual(['<run>', '--reason <text> …']);
        expect(argWords('<run>\r\n[--json]\r\n')).toEqual(['<run>', '[--json]']);
        expect(argWords('  ')).toEqual([]);
    });

    it('reads long hostile usages and filters in linear time', () => {
        const long = row('start', `<${'a'.repeat(100_000)} ${'<'.repeat(100_000)} ${'<a>'.repeat(30_000)}x`, 'a'.repeat(100_000), [
            `--${'a '.repeat(50_000)}`,
        ]);
        const took = cpuMs(() => {
            expect(argWords(long.args)).toHaveLength(3);
            expect(matches(long, `${'a'.repeat(50_000)}b`)).toBe(false);
            expect(matches(long, `--${'a'.repeat(50_000)}b`)).toBe(false);
            expect(matchingOptions(long, 'a '.repeat(50_000))).toHaveLength(1);
            expect(filterWords(`--${' \u00a0\t\r\n'.repeat(50_000)}x`)).toEqual(['x']);
        });

        expect(took).toBeLessThan(1000);
    });
});
