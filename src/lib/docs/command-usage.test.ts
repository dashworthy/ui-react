import { execFileSync, spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import {
    allOptions,
    argNote,
    argProblem,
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
import { cpuMs } from '../../test-timing';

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
            "loom start -f bugfix --title 'Add a --version flag'",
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
            "loom start --title 'Fix it' --after r-0001 --after r-0002",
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
            "loom start --title 'Fix it' --worktree",
        );
        expect(
            problems(start, stateOf(start, tick(form, '--worktree'))),
        ).toEqual([]);
        expect(built(start, fill(form, '--worktree', 'fix/login'))).toBe(
            "loom start --title 'Fix it' --worktree fix/login",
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

/**
 * Values a reader might be asked to paste into the builder: each hides a
 * command, a history expansion or a quote that would end the quoting.
 */
/** What a shell reads outside single quotes, an escaped character left out. */
function outsideQuotes(quoted: string): string {
    let outside = '';
    let inside = false;

    for (let n = 0; n < quoted.length; n++) {
        const char = quoted[n]!;

        if (char === "'") {
            inside = !inside;
        } else if (!inside && char === '\\') {
            n++;
        } else if (!inside) {
            outside += char;
        }
    }

    return outside;
}

const HOSTILE = [
    '; echo INJECTED-RAN; !# #',
    'fix it!now',
    'https://a.example/;{echo,INJECTED-RAN};!##',
    '$(echo INJECTED-RAN)',
    '`echo INJECTED-RAN`',
    "it's; echo INJECTED-RAN",
    '"; echo INJECTED-RAN #',
    'a\\b',
    '=foo',
    '~root',
    '!!',
    "'",
    'line one\nline two',
];

describe('shellQuote', () => {
    it('leaves a plain word, and puts the rest in single quotes', () => {
        expect(shellQuote('r-0001')).toBe('r-0001');
        expect(shellQuote('result=pass')).toBe('result=pass');
        expect(shellQuote('https://example.com/a?b=1')).toBe("'https://example.com/a?b=1'");
        expect(shellQuote('say "hi" for $5 `now`')).toBe("'say \"hi\" for $5 `now`'");
        expect(shellQuote("it's")).toBe("'it'\\''s'");
        expect(shellQuote('')).toBe("''");
    });

    it('quotes a value that starts with =, which zsh would expand', () => {
        expect(shellQuote('=foo')).toBe("'=foo'");
    });

    it('leaves no ! outside single quotes, where history expansion would read it', () => {
        for (const value of HOSTILE) {
            expect(outsideQuotes(shellQuote(value)), value).toMatch(/^[A-Za-z0-9_./:@%+=,-]*$/);
        }
    });

    it('gives each hostile value back whole through sh, and runs nothing else', () => {
        for (const value of HOSTILE) {
            const out = execFileSync('/bin/sh', ['-c', `printf '[%s]' ${shellQuote(value)}`], { encoding: 'utf8' });

            expect(out, value).toBe(`[${value}]`);
        }
    });

    it('runs no command hidden in a value when pasted into an interactive bash', () => {
        const lines = HOSTILE.filter((value) => !value.includes('\n'))
            .map((value) => `printf '[%s]\\n' ${shellQuote(value)}`)
            .join('\n');
        const run = spawnSync('bash', ['--norc', '--noprofile', '-i'], {
            input: `set -o histexpand\n${lines}\nexit\n`,
            encoding: 'utf8',
            // Only for a bash that hangs: the wall clock, which a busy machine stretches, as long as testTimeout.
            timeout: 120_000,
        });

        // printf shows each value whole, INJECTED-RAN within it; a line of
        // its own is an echo that ran.
        expect(run.stdout.split('\n')).not.toContain('INJECTED-RAN');
        expect(run.stderr).not.toContain('event not found');

        for (const value of HOSTILE.filter((each) => !each.includes('\n'))) {
            expect(run.stdout, value).toContain(`[${value}]`);
        }
    });
});


/** Made up: one command, two usage lines with different arguments. */
const STATUS = 'loom status <run> [--json]\nloom status --all [--json]';

describe('a command of several usage lines with different arguments', () => {
    const status = parseUsage(STATUS)!;
    const typed = (form: FormState, run: string): FormState => ({ ...form, args: { ...form.args, run: [run] } });

    it('needs <run> only on the line that has it, so --all alone is ready', () => {
        const form = tick(emptyForm(status), '--all');

        expect(problems(status, stateOf(status, form))).toEqual([]);
        expect(built(status, form)).toBe('loom status --all');
        expect(built(status, tick(form, '--json'))).toBe('loom status --all --json');
    });

    it('reads usage lines that end in \\r\\n as those that end in \\n', () => {
        expect(parseUsage(STATUS.replace('\n', '\r\n'))).toEqual(status);
    });

    it('still needs <run> when no option says otherwise', () => {
        const form = emptyForm(status);

        expect(problems(status, stateOf(status, form))).toEqual(['Fill in <run>.']);
        expect(built(status, form)).toBe('loom status <run>');
    });

    it('turns --all off once <run> is filled in, so a typed run is never dropped', () => {
        const form = typed(emptyForm(status), 'r-1');

        expect(fieldNote(status, form, '--all')).toEqual({ off: true, note: 'Not with <run>' });
        expect(fieldNote(status, form, '--json')).toBeNull();
        expect(built(status, form)).toBe('loom status r-1');
    });

    it('turns <run> off once --all is ticked, and says why', () => {
        const form = tick(emptyForm(status), '--all');

        expect(argNote(status, form, 'run')).toEqual({ off: true, note: 'Not with --all' });
        expect(argNote(status, emptyForm(status), 'run')).toBeNull();
    });

    it('says when a run and --all are both given, and keeps both in the command', () => {
        const form = tick(typed(emptyForm(status), 'r-1'), '--all');
        const state = stateOf(status, form);

        expect(problems(status, state)).toEqual(['<run> does not go with --all.']);
        expect(commandLine(status, state)).toContain('r-1');
    });
});

describe('the values a reader gives', () => {
    it('says a value of an argument cannot start with -, which the command would read as an option', () => {
        const next = parseUsage('loom next <run> [--json]')!;
        const form: FormState = { ...emptyForm(next), args: { run: ['--help'] } };

        expect(problems(next, stateOf(next, form))).toEqual([
            '<run>: Give a value that does not start with -.',
        ]);
        expect(argProblem('run', '--help')).toBe('Give a value that does not start with -');
        expect(argProblem('run', 'r-1')).toBeNull();
    });

    it("checks a value the same way each time, with a host's check that has the g flag", () => {
        const global = { run: { test: /^r-\d+$/g, want: 'a run id' } };

        expect(valueProblem('run', 'r-1', global)).toBeNull();
        expect(valueProblem('run', 'r-1', global)).toBeNull();
        expect(valueProblem('run', 'r-1', global)).toBeNull();
    });

    it('reads a state without a field for an argument named like an Object method', () => {
        const usage = parseUsage('loom x <constructor> [--json]')!;

        expect(() => problems(usage, { args: {}, options: {} })).not.toThrow();
        expect(problems(usage, { args: {}, options: {} })).toEqual(['Fill in <constructor>.']);
        expect(commandLine(usage, { args: {}, options: {} })).toBe('loom x <constructor>');
    });
});

describe('parseUsage on a long hostile placeholder', () => {
    it('reads a value of 40,000 choices in linear time', () => {
        const usage = `loom x --a <${'a|'.repeat(20_000)}a>=<v>`;
        let parsed!: ReturnType<typeof parseUsage>;

        expect(cpuMs(() => (parsed = parseUsage(usage)))).toBeLessThan(1000);
        expect(parsed?.forms[0]?.options[0]?.value?.choices).toBeNull();
    });
});
