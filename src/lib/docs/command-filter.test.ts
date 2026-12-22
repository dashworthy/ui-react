import { describe, expect, it } from 'vitest';

import { argWords, filterWords, matches, matchingOptions } from './command-filter';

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
