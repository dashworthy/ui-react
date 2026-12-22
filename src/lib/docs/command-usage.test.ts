import { describe, expect, it } from 'vitest';

import {
    allOptions,
    canAdd,
    chosenOptions,
    commandLine,
    emptyForm,
    fieldNote,
    parseUsage,
    problems,
    requiredOptions,
    shellQuote,
    stateOf,
    tokenize,
    VALUE_CHECKS,
    valueProblem,
} from './command-usage';
import type {
    CommandUsage,
    FormState,
} from './command-usage';

const START =
    'loom start [-f <flow>] --title <title> [--input <text> | --input-file <file>] [--link <url>] [--batch <id>] [--after <run>]... [--worktree [<branch>]]';

/** Made up: no Loom command has an option inside another, or two usage lines. */
const NESTED = [
    'loom example [-f <flow>] [--runs [--details]] [--out <file>]',
    'loom example [-f <flow>] [--runs [--details]] --watch',
].join('\n');

const GATE =
    'loom gate approve|reject <run> --reason <text> [--extra <n> | --to <stage>]';

/** Made up: no Loom command has options that go together. */
const TOGETHER = 'loom example <run> --reason <text> [--quiet --log <file>]';

/** Loom's check of a run id, added to the checks every CLI gets. */
const checks = {
    ...VALUE_CHECKS,
    run: { test: /^r-\d+$/, want: 'a run id, such as r-0001' },
};

const start = parseUsage(START)!;
const nested = parseUsage(NESTED)!;
const gate = parseUsage(GATE)!;
const together = parseUsage(TOGETHER)!;

const option = (flag: string) =>
    allOptions(start).find((o) => o.flag === flag)!;

/** Fills in one field, as the builder does. */
const fill = (
    form: FormState,
    flag: string,
    value: string,
    n = 0,
): FormState => {
    const values = [...(form.values[flag] ?? [''])];
    values[n] = value;

    return { ...form, values: { ...form.values, [flag]: values } };
};

/** Ticks or unticks one box. */
const tick = (form: FormState, flag: string, on = true): FormState => ({
    ...form,
    ticked: { ...form.ticked, [flag]: on },
});

const built = (usage: CommandUsage, form: FormState) =>
    commandLine(usage, stateOf(usage, form));

describe('parseUsage', () => {
    it('keeps a placeholder whole, bars inside it too', () => {
        expect(tokenize('--result <passed|failed>')).toEqual([
            { kind: 'word', text: '--result' },
            { kind: 'word', text: '<passed|failed>' },
        ]);
        expect(tokenize('[--after <run>]...')?.map((t) => t.kind)).toEqual([
            'open',
            'word',
            'word',
            'close',
            'repeat',
        ]);
    });

    it('reads loom start: the program, its command, and each option', () => {
        expect(start.program).toBe('loom');
        expect(start.command).toBe('start');
        expect(allOptions(start).map((o) => o.flag)).toEqual([
            '-f',
            '--title',
            '--input',
            '--input-file',
            '--link',
            '--batch',
            '--after',
            '--worktree',
        ]);
    });

    it('marks --title required, and the others optional', () => {
        expect(option('--title').required).toBe(true);
        expect(option('-f').required).toBe(false);
    });

    it('reads a choice of one, a repeat and an optional value', () => {
        expect(option('--input').excludes).toEqual(['--input-file']);
        expect(option('--input-file').excludes).toEqual(['--input']);
        expect(option('--after').repeat).toBe(true);
        expect(option('--worktree').value).toEqual({
            name: 'branch',
            optional: true,
            choices: null,
        });
    });

    it('reads an option inside another as needing it', () => {
        const details = allOptions(nested).find((o) => o.flag === '--details');

        expect(details?.needs).toBe('--runs');
        expect(allOptions(nested).find((o) => o.flag === '--runs')?.needs).toBe(
            null,
        );
    });

    it('reads a list of values and an argument', () => {
        const advance = parseUsage(
            'loom advance <run> [--to <stage>] --reason <text> [--record <name>=<value>]... [--result <passed|failed>]',
        )!;

        expect(advance.forms[0]!.args).toEqual([
            {
                name: 'run',
                required: true,
                repeat: false,
                choices: null,
                word: false,
            },
        ]);
        expect(
            allOptions(advance).find((o) => o.flag === '--result')?.value
                ?.choices,
        ).toEqual(['passed', 'failed']);
        expect(
            allOptions(advance).find((o) => o.flag === '--record')?.value?.name,
        ).toBe('name=value');
    });

    it('refuses an example, lines of several commands, and broken brackets', () => {
        expect(
            parseUsage(
                'loom advance r-0001 --to implement --reason "small fix"',
            ),
        ).toBeNull();
        expect(parseUsage('loom next <run>\nloom status [--json]')).toBeNull();
        expect(parseUsage('loom start [--title <title>')).toBeNull();
        expect(parseUsage('loom status')).toBeNull();
    });

    it('reads a word of choices as an argument to pick', () => {
        expect(gate.command).toBe('gate');
        expect(gate.forms[0]!.args[0]).toEqual({
            name: 'approve|reject',
            required: true,
            repeat: false,
            choices: ['approve', 'reject'],
            word: true,
        });
    });

    it('reads the options in one pair of brackets as going together', () => {
        const flag = (usage: CommandUsage, f: string) =>
            allOptions(usage).find((o) => o.flag === f)!;

        expect(flag(together, '--quiet').together).toEqual(['--log']);
        expect(flag(together, '--log').together).toEqual(['--quiet']);
        expect(flag(gate, '--extra').together).toEqual([]);
        expect(flag(nested, '--runs').together).toEqual([]);
    });
});

describe('the builder form', () => {
    it('has a field for each option with a value, and puts in what every form needs', () => {
        expect(Object.keys(emptyForm(start).values)).toEqual([
            '-f',
            '--title',
            '--input',
            '--input-file',
            '--link',
            '--batch',
            '--after',
            '--worktree',
        ]);
        expect(chosenOptions(start, emptyForm(start))).toEqual(['--title']);
        expect(chosenOptions(nested, emptyForm(nested))).toEqual([]);
    });

    it('builds the command in the usage order, quoting where the shell needs it', () => {
        let form = fill(emptyForm(start), '--title', 'Add a --version flag');
        form = fill(form, '-f', 'bugfix');

        expect(built(start, form)).toBe(
            'loom start -f bugfix --title "Add a --version flag"',
        );
    });

    it('shows a missing value as its placeholder, and says what is missing', () => {
        const state = stateOf(start, emptyForm(start));

        expect(commandLine(start, state)).toBe('loom start --title <title>');
        expect(problems(start, state)).toEqual(['Give --title a value.']);
    });

    it('turns off --input-file once --input is filled in, and says why', () => {
        const form = fill(emptyForm(start), '--input', 'Fix the login');

        expect(fieldNote(start, form, '--input-file')).toEqual({
            off: true,
            note: 'Not with --input',
        });
        expect(fieldNote(start, form, '--input')).toBeNull();
        expect(fieldNote(start, form, '--link')).toBeNull();
        expect(
            fieldNote(start, fill(form, '--input', ''), '--input-file'),
        ).toBeNull();
    });

    it('repeats --after, once for each field filled in', () => {
        let form = fill(emptyForm(start), '--title', 'Fix it');
        form = fill(fill(form, '--after', 'r-0001'), '--after', '', 1);
        form = fill(form, '--after', 'r-0002', 2);

        expect(built(start, form)).toBe(
            'loom start --title "Fix it" --after r-0001 --after r-0002',
        );
    });

    it('checks a run id and a link', () => {
        let form = fill(emptyForm(start), '--title', 'Fix it');
        form = fill(fill(form, '--after', '12'), '--link', 'example.com');

        expect(problems(start, stateOf(start, form), checks)).toEqual([
            '--link: Give an http or https link.',
            '--after: Give a run id, such as r-0001.',
        ]);
    });

    it("checks only a link and a number without the host's checks", () => {
        let form = fill(emptyForm(start), '--title', 'Fix it');
        form = fill(fill(form, '--after', '12'), '--link', 'example.com');

        expect(problems(start, stateOf(start, form))).toEqual([
            '--link: Give an http or https link.',
        ]);
        expect(valueProblem('n', '0')).toBe('Give a number from 1');
        expect(valueProblem('constructor', 'x')).toBeNull();
    });

    it('takes --worktree ticked, or with a branch', () => {
        const form = fill(emptyForm(start), '--title', 'Fix it');

        expect(built(start, tick(form, '--worktree'))).toBe(
            'loom start --title "Fix it" --worktree',
        );
        expect(
            problems(start, stateOf(start, tick(form, '--worktree'))),
        ).toEqual([]);
        expect(built(start, fill(form, '--worktree', 'fix/login'))).toBe(
            'loom start --title "Fix it" --worktree fix/login',
        );
    });

    it('puts in the option that another needs, and says which needs it', () => {
        const form = tick(emptyForm(nested), '--details');

        expect(chosenOptions(nested, form)).toEqual(['--runs', '--details']);
        expect(built(nested, form)).toBe('loom example --runs --details');
        expect(fieldNote(nested, form, '--runs')).toEqual({
            off: false,
            note: 'Needed by --details',
        });
        expect(chosenOptions(nested, tick(form, '--details', false))).toEqual(
            [],
        );
    });

    it('keeps to a form: --watch and --out never go together', () => {
        const watching = tick(emptyForm(nested), '--watch');

        expect(fieldNote(nested, watching, '--out')).toEqual({
            off: true,
            note: 'Not with --watch',
        });
        expect(requiredOptions(nested, ['--watch'])).toEqual(['--watch']);
        expect(requiredOptions(nested, [])).toEqual([]);
    });

    it('keeps one line to its choice too: [--out <file> | --watch]', () => {
        const oneLine = parseUsage(
            'loom example [-f <flow>] [--runs [--details]] [--out <file> | --watch]',
        )!;
        const watching = stateOf(oneLine, tick(emptyForm(oneLine), '--watch'));

        expect(canAdd(oneLine, watching, '--out')).toEqual({
            ok: false,
            reason: 'Not with --watch',
        });
        expect(canAdd(oneLine, watching, '--details')).toEqual({
            ok: true,
            adds: ['--details', '--runs'],
        });
    });

    it('puts in the options that go together, either way round', () => {
        const named = fill(emptyForm(together), '--log', 'out.txt');

        expect(chosenOptions(together, named)).toEqual([
            '--reason',
            '--quiet',
            '--log',
        ]);
        expect(fieldNote(together, named, '--quiet')).toEqual({
            off: false,
            note: 'Needed by --log',
        });

        const ticked = tick(emptyForm(together), '--quiet');

        expect(fieldNote(together, ticked, '--log')).toEqual({
            off: false,
            note: 'Needed by --quiet',
        });
        expect(problems(together, stateOf(together, ticked))).toContain(
            'Give --log a value.',
        );
    });

    it('asks for the word to pick, and puts it after the command', () => {
        const form = fill(emptyForm(gate), '--reason', 'reviewed');

        expect(problems(gate, stateOf(gate, form))).toEqual([
            'Choose approve or reject.',
            'Fill in <run>.',
        ]);
        expect(built(gate, form)).toBe(
            'loom gate <approve|reject> <run> --reason reviewed',
        );

        const answered = {
            ...form,
            args: { 'approve|reject': ['reject'], run: ['r-0001'] },
        };

        expect(problems(gate, stateOf(gate, answered))).toEqual([]);
        expect(built(gate, answered)).toBe(
            'loom gate reject r-0001 --reason reviewed',
        );
    });
});

describe('shellQuote', () => {
    it('leaves a plain word, and quotes the rest', () => {
        expect(shellQuote('r-0001')).toBe('r-0001');
        expect(shellQuote('https://example.com/a?b=1')).toBe(
            '"https://example.com/a?b=1"',
        );
        expect(shellQuote('say "hi" for $5 `now`')).toBe(
            '"say \\"hi\\" for \\$5 \\`now\\`"',
        );
        expect(shellQuote('')).toBe('""');
    });
});
