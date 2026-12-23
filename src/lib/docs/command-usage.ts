/*
 * Reads a command card's usage lines, such as
 *
 *   loom start [-f <flow>] --title <title> [--input <text> | --input-file <file>] [--after <run>]... [--worktree [<branch>]]
 *
 * into the arguments and options that the command builder offers. `[…]` is
 * optional, `a | b` inside brackets is a choice of one, `...` (or `…`) may
 * repeat, `<name>` is a value and `[<name>]` an optional value. An option
 * inside another option's brackets, as in `[--runs [--details]]`, needs it.
 * Options in the same brackets, as in `[--quiet --log <file>]`, go
 * together. A word of choices, as in `gate approve|reject`, is an argument to
 * pick. Several lines of one command are its forms: the builder keeps to
 * the options and arguments that at least one form allows together.
 */

/** A record's own entry, never one it inherits: `constructor` is no entry of `{}`. */
export function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
    return Object.hasOwn(record, key) ? record[key] : undefined;
}

export type Value = {
    /** The placeholder without its brackets, such as `title` or `name=value`. */
    name: string;
    /** Whether the option can go without it, as in `--worktree [<branch>]`. */
    optional: boolean;
    /** The values to pick from, as in `<passed|failed>`, or null for free text. */
    choices: string[] | null;
};

export type OptionSpec = {
    flag: string;
    value: Value | null;
    /** Whether the form needs it: it is outside every bracket. */
    required: boolean;
    repeat: boolean;
    /** The options it cannot go with: the other choices of its `[a | b]`. */
    excludes: string[];
    /** The option it sits inside: `--details` needs `--runs`. */
    needs: string | null;
    /** The options it goes with: the others in its brackets, as in `[--quiet --log <file>]`. */
    together: string[];
};

export type ArgSpec = {
    name: string;
    required: boolean;
    repeat: boolean;
    choices: string[] | null;
    /** Whether it is a word to pick, as in `approve|reject`, not a `<value>`. */
    word: boolean;
};

/** One usage line: its arguments and options, in the order it writes them. */
export type UsageForm = {
    parts: ({ kind: 'arg'; name: string } | { kind: 'option'; flag: string })[];
    args: ArgSpec[];
    options: OptionSpec[];
};

export type CommandUsage = {
    program: string;
    /** The subcommand words, such as `start` or `batch start`. */
    command: string;
    forms: UsageForm[];
};

type Token =
    | { kind: 'open' | 'close' | 'or' | 'repeat' }
    | { kind: 'word'; text: string };

type Node =
    | { kind: 'word'; text: string; repeat: boolean }
    | { kind: 'optional'; alts: Node[][]; repeat: boolean };

const PLACEHOLDER = /^<[^<>]+>(=<[^<>]+>)?$/;

/** A word of choices, such as `approve|reject`. */
const CHOICE_WORD = /^[a-z][a-z0-9-]*(\|[a-z][a-z0-9-]*)+$/;

/** Splits a usage line into brackets, bars, repeat marks and words; a `<…>` stays whole. */
export function tokenize(line: string): Token[] | null {
    const tokens: Token[] = [];
    let word = '';
    let angle = 0;

    const flush = () => {
        if (word !== '') {
            tokens.push({ kind: 'word', text: word });
            word = '';
        }
    };

    for (let i = 0; i < line.length; i++) {
        const c = line[i] ?? '';

        if (angle > 0) {
            word += c;
            angle += c === '<' ? 1 : c === '>' ? -1 : 0;
        } else if (c === '<') {
            angle = 1;
            word += c;
        } else if (/\s/.test(c)) {
            flush();
        } else if (c === '[' || c === ']') {
            flush();
            tokens.push({ kind: c === '[' ? 'open' : 'close' });
        } else if (c === '…' || line.startsWith('...', i)) {
            flush();
            tokens.push({ kind: 'repeat' });
            i += c === '…' ? 0 : 2;
        } else if (c === '|' && word === '') {
            // A bar on its own separates choices; `approve|reject` stays one word.
            tokens.push({ kind: 'or' });
        } else {
            word += c;
        }
    }

    flush();

    return angle === 0 ? tokens : null;
}

/** The choices inside brackets, up to the bracket that closes them. */
function parseAlts(tokens: Token[], from: number): [Node[][], number] | null {
    const alts: Node[][] = [[]];
    let i = from;

    while (i < tokens.length) {
        const token = tokens[i]!;
        const seq = alts[alts.length - 1]!;

        if (token.kind === 'close') {
            break;
        }

        if (token.kind === 'or') {
            alts.push([]);
            i++;
        } else if (token.kind === 'repeat') {
            const last = seq[seq.length - 1];

            if (!last) {
                return null;
            }

            last.repeat = true;
            i++;
        } else if (token.kind === 'open') {
            const inner = parseAlts(tokens, i + 1);

            if (!inner || tokens[inner[1]]?.kind !== 'close') {
                return null;
            }

            seq.push({ kind: 'optional', alts: inner[0], repeat: false });
            i = inner[1] + 1;
        } else if (token.kind === 'word') {
            seq.push({ kind: 'word', text: token.text, repeat: false });
            i++;
        }
    }

    return [alts, i];
}

/**
 * Whether a placeholder is a choice of values, as `<passed|failed>`: one
 * `<…>` with a bar inside, between other characters, and no `=`. Found by
 * index, in time linear in the placeholder; a pattern took time quadratic in
 * its bars.
 */
function isChoice(text: string): boolean {
    if (!text.startsWith('<') || !text.endsWith('>') || text.length < 2) {
        return false;
    }

    const inner = text.slice(1, -1);
    const bar = inner.indexOf('|', 1);

    return !/[<>=]/.test(inner) && bar !== -1 && bar <= inner.length - 2;
}

function valueOf(text: string, optional: boolean): Value {
    const name = text.replace(/[<>]/g, '');
    const choices = isChoice(text) ? name.split('|') : null;

    return { name, optional, choices };
}

/** The lone placeholder of `[<name>]`, the optional value of the option before it. */
function optionalValue(node: Node | undefined): string | null {
    if (node?.kind !== 'optional' || node.alts.length !== 1) {
        return null;
    }

    const [only, ...rest] = node.alts[0]!;

    return rest.length === 0 &&
        only?.kind === 'word' &&
        PLACEHOLDER.test(only.text)
        ? only.text
        : null;
}

/**
 * Reads a run of nodes into the form. Null when it holds a word that is not
 * an option or a value, such as a real run id: the line is an example, not
 * a usage.
 */
function read(
    seq: Node[],
    form: UsageForm,
    context: {
        required: boolean;
        repeat: boolean;
        needs: string | null;
        inside: boolean;
    },
): boolean {
    let first: string | null = null;
    // The options at this level of the brackets, not inside others.
    const level: OptionSpec[] = [];

    for (let i = 0; i < seq.length; i++) {
        const node = seq[i]!;

        if (node.kind === 'optional') {
            const needs = context.inside && first ? first : context.needs;
            const groups: string[][] = [];

            for (const alt of node.alts) {
                const start = form.options.length;
                const ok = read(alt, form, {
                    required: false,
                    repeat: context.repeat || node.repeat,
                    needs,
                    inside: true,
                });

                if (!ok) {
                    return false;
                }

                groups.push(form.options.slice(start).map((o) => o.flag));
            }

            // `[a | b]`: each choice's options cannot go with the others'.
            if (groups.length > 1) {
                groups.forEach((flags, n) => {
                    const others = groups.filter((_, m) => m !== n).flat();

                    for (const option of form.options) {
                        if (flags.includes(option.flag)) {
                            option.excludes.push(...others);
                        }
                    }
                });
            }

            continue;
        }

        if (node.text.startsWith('-')) {
            const next = seq[i + 1];
            let value: Value | null = null;
            let repeat = node.repeat;

            if (next?.kind === 'word' && PLACEHOLDER.test(next.text)) {
                value = valueOf(next.text, false);
                repeat ||= next.repeat;
                i++;
            } else if (next && optionalValue(next) !== null) {
                value = valueOf(optionalValue(next)!, true);
                repeat ||= next.repeat;
                i++;
            }

            const spec: OptionSpec = {
                flag: node.text,
                value,
                required: context.required,
                repeat: context.repeat || repeat,
                excludes: [],
                needs: context.needs,
                together: [],
            };

            form.options.push(spec);
            level.push(spec);
            form.parts.push({ kind: 'option', flag: node.text });
            first ??= node.text;
        } else if (PLACEHOLDER.test(node.text)) {
            const value = valueOf(node.text, false);

            form.args.push({
                name: value.name,
                required: context.required,
                repeat: context.repeat || node.repeat,
                choices: value.choices,
                word: false,
            });
            form.parts.push({ kind: 'arg', name: value.name });
        } else if (CHOICE_WORD.test(node.text)) {
            form.args.push({
                name: node.text,
                required: context.required,
                repeat: context.repeat || node.repeat,
                choices: node.text.split('|'),
                word: true,
            });
            form.parts.push({ kind: 'arg', name: node.text });
        } else {
            return false;
        }
    }

    // `[--quiet --log <file>]`: inside brackets, the options of
    // one level go together. Outside every bracket each is required anyway.
    if (context.inside) {
        for (const spec of level) {
            spec.together = level
                .filter((other) => other !== spec)
                .map((other) => other.flag);
        }
    }

    return true;
}

/** One usage line, or null when it does not read as a usage. */
export function parseLine(
    line: string,
): { program: string; command: string; form: UsageForm } | null {
    const tokens = tokenize(line.trim());
    const parsed = tokens ? parseAlts(tokens, 0) : null;

    if (
        !tokens ||
        !parsed ||
        parsed[1] !== tokens.length ||
        parsed[0].length !== 1
    ) {
        return null;
    }

    const seq = parsed[0][0]!;
    const words: string[] = [];

    // The program and its subcommand: the plain words at the start.
    while (
        seq[0]?.kind === 'word' &&
        !seq[0].repeat &&
        /^[a-z][a-z0-9-]*$/.test(seq[0].text)
    ) {
        words.push((seq.shift() as { text: string }).text);
    }

    const [program, ...command] = words;
    const form: UsageForm = { parts: [], args: [], options: [] };

    if (
        !program ||
        command.length === 0 ||
        !read(seq, form, {
            required: true,
            repeat: false,
            needs: null,
            inside: false,
        })
    ) {
        return null;
    }

    return { program, command: command.join(' '), form };
}

/**
 * A usage block's command, or null when it is not one command's usage: an
 * example run, lines of several commands, or a command with nothing to set.
 */
export function parseUsage(code: string): CommandUsage | null {
    const lines = code
        .split(/\r\n?|\n/)
        .map((line) => line.trim())
        .filter((line) => line !== '' && !line.startsWith('#'));
    const parsed = lines.map(parseLine);
    const [first] = parsed;

    if (
        !first ||
        parsed.some(
            (line) =>
                !line ||
                line.program !== first.program ||
                line.command !== first.command,
        )
    ) {
        return null;
    }

    const forms = parsed.map((line) => line!.form);

    if (forms.every((form) => form.parts.length === 0)) {
        return null;
    }

    return { program: first.program, command: first.command, forms };
}

/* The builder's state, and what follows from it. */

/** Each argument's and each chosen option's values: one entry for each time it is given. */
export type BuildState = {
    args: Record<string, string[]>;
    options: Record<string, string[]>;
};

/** Every option of the command, once, in the order the forms first write them. */
export function allOptions(usage: CommandUsage): OptionSpec[] {
    const seen = new Map<string, OptionSpec>();

    for (const form of usage.forms) {
        for (const option of form.options) {
            if (!seen.has(option.flag)) {
                seen.set(option.flag, option);
            }
        }
    }

    return [...seen.values()];
}

/** Every argument of the command, once. */
export function allArgs(usage: CommandUsage): ArgSpec[] {
    const seen = new Map<string, ArgSpec>();

    for (const form of usage.forms) {
        for (const arg of form.args) {
            if (!seen.has(arg.name)) {
                seen.set(arg.name, arg);
            }
        }
    }

    return [...seen.values()];
}

/**
 * The forms that allow every one of these options together, and have every
 * one of these arguments: `loom status --all` has no `<run>`.
 */
export function formsFor(
    usage: CommandUsage,
    flags: string[],
    args: string[] = [],
): UsageForm[] {
    return usage.forms.filter((form) => {
        const options = flags.map((flag) =>
            form.options.find((o) => o.flag === flag),
        );

        return (
            options.every(
                (option) =>
                    option !== undefined &&
                    !option.excludes.some((other) => flags.includes(other)),
            ) && args.every((name) => form.args.some((arg) => arg.name === name))
        );
    });
}

/** The arguments given a value, by name. */
export function filledArgs(state: Pick<BuildState, 'args'>): string[] {
    return Object.keys(state.args).filter((name) =>
        (own(state.args, name) ?? []).some((value) => value.trim() !== ''),
    );
}

/** The options that every form still open needs. */
export function requiredOptions(
    usage: CommandUsage,
    flags: string[],
    args: string[] = [],
): string[] {
    const forms = formsFor(usage, flags, args);

    return allOptions(usage)
        .map((option) => option.flag)
        .filter(
            (flag) =>
                forms.length > 0 &&
                forms.every((form) =>
                    form.options.some((o) => o.flag === flag && o.required),
                ),
        );
}

/**
 * What the usage says of one option, for a list of the options: whether the
 * command needs it, and the options that no form allows with it.
 */
export function optionRules(
    usage: CommandUsage,
    flag: string,
): { required: boolean; notWith: string[] } {
    return {
        required: requiredOptions(usage, []).includes(flag),
        notWith: allOptions(usage)
            .map((option) => option.flag)
            .filter(
                (other) =>
                    other !== flag &&
                    formsFor(usage, [flag, other]).length === 0,
            ),
    };
}

/**
 * An option with the options it sits inside and the options it goes with,
 * and theirs in turn, outermost last.
 */
function withNeeds(usage: CommandUsage, flag: string): string[] {
    const options = allOptions(usage);
    const chain = [flag];

    for (let n = 0; n < chain.length; n++) {
        const option = options.find((o) => o.flag === chain[n]);

        for (const other of [...(option?.together ?? []), option?.needs]) {
            if (other && !chain.includes(other)) {
                chain.push(other);
            }
        }
    }

    return chain;
}

/**
 * Whether an option can be added to the chosen ones, with the options it
 * needs, or why not.
 */
export function canAdd(
    usage: CommandUsage,
    state: BuildState,
    flag: string,
): { ok: true; adds: string[] } | { ok: false; reason: string } {
    const chosen = Object.keys(state.options);
    const args = filledArgs(state);
    const adds = withNeeds(usage, flag).filter((f) => !chosen.includes(f));

    if (formsFor(usage, [...chosen, ...adds], args).length > 0) {
        return { ok: true, adds };
    }

    const clash =
        chosen.find((other) => formsFor(usage, [other, ...adds]).length === 0) ??
        args
            .filter((name) => formsFor(usage, adds, [name]).length === 0)
            .map((name) => `<${name}>`)[0];

    return {
        ok: false,
        reason: clash ? `Not with ${clash}` : 'Not with these options',
    };
}

/**
 * How an argument's field stands, or null when it is free: off, with why,
 * when the options and other arguments put in leave no form that has it,
 * as `--all` leaves `loom status` without a `<run>`. A field with a value
 * is never off, so the reader can always take the value back.
 */
export function argNote(
    usage: CommandUsage,
    form: FormState,
    name: string,
): { off: true; note: string } | null {
    const chosen = Object.keys(stateOf(usage, form).options);
    const others = filledArgs(form).filter((other) => other !== name);

    if (
        filledArgs(form).includes(name) ||
        formsFor(usage, chosen, [...others, name]).length > 0
    ) {
        return null;
    }

    const clash =
        chosen.find((flag) => formsFor(usage, [flag], [name]).length === 0) ??
        others
            .filter((other) => formsFor(usage, [], [other, name]).length === 0)
            .map((other) => `<${other}>`)[0];

    return { off: true, note: clash ? `Not with ${clash}` : 'Not with these options' };
}

/* The form: every option is a field, in the command once filled in or ticked. */

/**
 * What a reader typed and ticked. Every option has its fields whether or not
 * it is in the command: an option is in once it is filled in or ticked.
 */
export type FormState = {
    args: Record<string, string[]>;
    /** Each option that takes a value: one field for each time it is given. */
    values: Record<string, string[]>;
    /** The options ticked: those that take no value, or an optional one. */
    ticked: Record<string, boolean>;
};

/** The empty form: a field for each argument and each option with a value. */
export function emptyForm(usage: CommandUsage): FormState {
    return {
        args: Object.fromEntries(allArgs(usage).map((arg) => [arg.name, ['']])),
        values: Object.fromEntries(
            allOptions(usage)
                .filter((option) => option.value)
                .map((option) => [option.flag, ['']]),
        ),
        ticked: {},
    };
}

function filled(values: string[] | undefined): string[] {
    return (values ?? []).filter((value) => value.trim() !== '');
}

/** The options the reader put in: filled in, or ticked. */
function putIn(usage: CommandUsage, form: FormState): string[] {
    return allOptions(usage)
        .filter((option) =>
            option.value && !option.value.optional
                ? filled(own(form.values, option.flag)).length > 0
                : own(form.ticked, option.flag) === true ||
                  filled(own(form.values, option.flag)).length > 0,
        )
        .map((option) => option.flag);
}

/**
 * The options in the command, in the usage's order: those put in, with the
 * options they need or go with, and those the command needs.
 */
export function chosenOptions(usage: CommandUsage, form: FormState): string[] {
    const chosen = new Set(
        putIn(usage, form).flatMap((flag) => withNeeds(usage, flag)),
    );

    for (const flag of requiredOptions(usage, [...chosen], filledArgs(form))) {
        for (const needed of withNeeds(usage, flag)) {
            chosen.add(needed);
        }
    }

    return allOptions(usage)
        .map((option) => option.flag)
        .filter((flag) => chosen.has(flag));
}

/** The form as the state the command is built from: each chosen option with its filled-in values. */
export function stateOf(usage: CommandUsage, form: FormState): BuildState {
    return {
        args: form.args,
        options: Object.fromEntries(
            chosenOptions(usage, form).map((flag) => {
                const values = filled(own(form.values, flag));

                return [flag, values.length > 0 ? values : ['']];
            }),
        ),
    };
}

/**
 * How an option's field stands, or null when it is free: off, with why, when
 * the options put in rule it out; in, with why, when another option needs it.
 */
export function fieldNote(
    usage: CommandUsage,
    form: FormState,
    flag: string,
): { off: boolean; note: string } | null {
    const state = stateOf(usage, form);
    const mine = putIn(usage, form);

    if (!own(state.options, flag)) {
        const check = canAdd(usage, state, flag);

        return check.ok ? null : { off: true, note: check.reason };
    }

    if (mine.includes(flag)) {
        return null;
    }

    const by = mine.find(
        (other) => other !== flag && withNeeds(usage, other).includes(flag),
    );

    return by ? { off: false, note: `Needed by ${by}` } : null;
}

/** What a value of a placeholder must look like: a test, and what to give, as in "Give a number from 1". */
export type ValueCheck = { test: RegExp; want: string };

/**
 * The checks of the placeholders every CLI writes, by name. A host adds its
 * own, such as `run` for a run id, with a command card's `valueChecks`.
 */
export const VALUE_CHECKS: Readonly<Record<string, ValueCheck>> = {
    url: { test: /^https?:\/\/\S+$/, want: 'an http or https link' },
    n: { test: /^[1-9]\d*$/, want: 'a number from 1' },
};

/** Why a value does not fit its placeholder, or null when it fits. */
export function valueProblem(
    name: string,
    value: string,
    checks: Readonly<Record<string, ValueCheck>> = VALUE_CHECKS,
): string | null {
    if (value === '') {
        return null;
    }

    if (name.includes('=')) {
        return /^[^=\s]+=/.test(value) ? null : `Write it as ${name}`;
    }

    const check = own(checks, name);

    if (!check) {
        return null;
    }

    // A pattern with the g or y flag keeps where it last matched, and would
    // answer the same value differently each time: start it from 0.
    check.test.lastIndex = 0;

    return check.test.test(value) ? null : `Give ${check.want}`;
}

/**
 * Why a value of an argument does not fit, or null when it fits: as a value
 * of its placeholder, and not starting with `-`, which the command would
 * read as an option, as it would `--help`.
 */
export function argProblem(
    name: string,
    value: string,
    checks: Readonly<Record<string, ValueCheck>> = VALUE_CHECKS,
): string | null {
    return value.startsWith('-')
        ? 'Give a value that does not start with -'
        : valueProblem(name, value, checks);
}

/** Everything that stops the command from running as built, in order. */
export function problems(
    usage: CommandUsage,
    state: BuildState,
    checks: Readonly<Record<string, ValueCheck>> = VALUE_CHECKS,
): string[] {
    const found: string[] = [];
    const chosen = Object.keys(state.options);
    const args = filledArgs(state);
    const fitting = formsFor(usage, chosen, args);
    // The line the command is built from: its arguments are the ones needed.
    const form = formOf(usage, state);

    for (const arg of allArgs(usage)) {
        const values = own(state.args, arg.name) ?? [];
        const given = values.some((v) => v.trim() !== '');
        const required = form.args.some((each) => each.name === arg.name && each.required);

        if (required && !given) {
            found.push(
                arg.word
                    ? `Choose ${arg.choices!.join(' or ')}.`
                    : `Fill in <${arg.name}>.`,
            );
        }

        if (given && fitting.length === 0) {
            const clash =
                chosen.find((flag) => formsFor(usage, [flag], [arg.name]).length === 0) ??
                args
                    .filter((other) => other !== arg.name && formsFor(usage, [], [other, arg.name]).length === 0)
                    .map((other) => `<${other}>`)[0];

            if (clash !== undefined && !found.some((each) => each.startsWith(`${clash} does not go with <${arg.name}>`))) {
                found.push(`<${arg.name}> does not go with ${clash}.`);
            }
        }

        for (const value of values) {
            const problem = arg.word
                ? valueProblem(arg.name, value.trim(), checks)
                : argProblem(arg.name, value.trim(), checks);

            if (problem) {
                found.push(`<${arg.name}>: ${problem}.`);
            }
        }
    }

    for (const flag of requiredOptions(usage, chosen, args)) {
        if (!chosen.includes(flag)) {
            found.push(`Add ${flag}.`);
        }
    }

    for (const option of allOptions(usage)) {
        const values = own(state.options, option.flag);

        if (!values || !option.value) {
            continue;
        }

        if (!option.value.optional && values.some((v) => v.trim() === '')) {
            found.push(`Give ${option.flag} a value.`);
        }

        for (const value of values) {
            const problem = valueProblem(
                option.value.name,
                value.trim(),
                checks,
            );

            if (problem) {
                found.push(`${option.flag}: ${problem}.`);
            }
        }
    }

    return found;
}

/**
 * A value as a shell reads it: as it is when it is safe, else in single
 * quotes, with a `'` in it written `'\''`. Inside single quotes nothing
 * expands, `!` too, which bash and zsh read for history even inside double
 * quotes. A value that starts with `=` is quoted, as zsh would expand it.
 */
export function shellQuote(value: string): string {
    if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value) && !value.startsWith('=')) {
        return value;
    }

    return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * The usage line a command is built from: the first that allows the options
 * and has the arguments given; else the first that allows the options; else
 * the first.
 */
export function formOf(usage: CommandUsage, state: BuildState): UsageForm {
    const chosen = Object.keys(state.options);

    return (
        formsFor(usage, chosen, filledArgs(state))[0] ??
        formsFor(usage, chosen)[0] ??
        usage.forms[0]!
    );
}

/** The command as built, in the order of the form it is built from (see formOf). */
export function commandLine(usage: CommandUsage, state: BuildState): string {
    const form = formOf(usage, state);
    const words = [usage.program, usage.command];

    for (const part of form.parts) {
        if (part.kind === 'arg') {
            const values = (own(state.args, part.name) ?? [])
                .map((value) => value.trim())
                .filter((value) => value !== '');
            const arg = form.args.find((a) => a.name === part.name);

            words.push(...values.map(shellQuote));

            // A missing argument the command needs shows as its placeholder.
            if (values.length === 0 && arg?.required) {
                words.push(`<${part.name}>`);
            }

            continue;
        }

        const option = form.options.find((o) => o.flag === part.flag);

        for (const value of own(state.options, part.flag) ?? []) {
            words.push(part.flag);

            if (option?.value && value.trim() !== '') {
                words.push(shellQuote(value.trim()));
            } else if (option?.value && !option.value.optional) {
                words.push(`<${option.value.name}>`);
            }
        }
    }

    // An argument given that this form has no place for still shows, at the
    // end, so nothing typed is dropped: problems() says it does not fit.
    for (const name of filledArgs(state)) {
        if (!form.parts.some((part) => part.kind === 'arg' && part.name === name)) {
            words.push(
                ...(own(state.args, name) ?? [])
                    .map((value) => value.trim())
                    .filter((value) => value !== '')
                    .map(shellQuote),
            );
        }
    }

    return words.join(' ');
}
