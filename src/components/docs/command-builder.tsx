import { Check, Plus, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';

import {
    allArgs,
    allOptions,
    commandLine,
    emptyForm,
    fieldNote,
    problems,
    requiredOptions,
    stateOf,
    VALUE_CHECKS,
    valueProblem,
} from '../../lib/docs/command-usage';
import type {
    CommandUsage,
    FormState,
    OptionSpec,
    Value,
    ValueCheck,
} from '../../lib/docs/command-usage';
import { cn } from '../../lib/utils';
import { CopyButton } from './code-block';
import type { CommandCardOption } from './command-card';
import { ShellCode } from './shell-code';
import { TerminalWindow } from './terminal';

/*
 * The command builder: a command card's usage as a form. Each argument and
 * each option has its field from the start, with its description from the
 * card's options. An option is in the command once it is filled in or
 * ticked, with the options it needs; an option that those rule out turns off
 * and says why. The command line follows each change, and Copy turns on when
 * nothing is missing.
 */

const INPUT =
    'h-9 w-full min-w-0 rounded-[2px] border border-docs-line bg-white px-2.5 font-mono text-[13px] text-docs-ink placeholder:text-slate-400 focus-visible:border-docs-accent focus-visible:outline-none aria-invalid:border-rose-400 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-docs-surface disabled:placeholder:text-slate-300';

const CHECK =
    'mt-[3px] size-4 flex-none accent-docs-accent disabled:cursor-not-allowed';

const ABOUT = 'text-[13.5px] leading-[1.55] text-slate-600';

const CODE =
    '[&_code]:rounded-[2px] [&_code]:bg-[#f1f2f4] [&_code]:px-[2px] [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-docs-ink [&_a]:text-docs-accent [&_a]:underline-offset-2 hover:[&_a]:underline';

/** The description of an option, by any of the names its syntax gives it. */
export function describeOption(
    options: readonly CommandCardOption[],
    flag: string,
): ReactNode {
    const found = options.find((option) =>
        option.syntax
            ?.split(/,\s*/)
            .some((name) => name.split(/[\s=]/)[0] === flag),
    );

    return found?.description ?? null;
}

function ValueInput({
    id,
    value,
    spec,
    onChange,
    label,
    off = false,
    about,
    clears = spec.optional,
    checks,
}: {
    id: string;
    value: string;
    spec: Value;
    onChange: (value: string) => void;
    label: string;
    off?: boolean;
    /** The checks a value must pass, by its placeholder's name. */
    checks: Readonly<Record<string, ValueCheck>>;
    /** Whether a choice can be taken back: true for an option the command does not need. */
    clears?: boolean;
    /** The id of the text that describes the field. */
    about?: string;
}) {
    const problem = valueProblem(spec.name, value.trim(), checks);

    if (spec.choices) {
        return (
            <select
                id={id}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                disabled={off}
                aria-label={label}
                aria-describedby={about}
                className={INPUT}
            >
                {clears && <option value="">(none)</option>}
                {!clears && value === '' && (
                    <option value="" disabled>
                        Choose…
                    </option>
                )}
                {spec.choices.map((choice) => (
                    <option key={choice} value={choice}>
                        {choice}
                    </option>
                ))}
            </select>
        );
    }

    return (
        <input
            id={id}
            type="text"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={`<${spec.name}>${spec.optional ? ' (optional)' : ''}`}
            disabled={off}
            aria-label={label}
            aria-describedby={about}
            aria-invalid={problem !== null || undefined}
            spellCheck={false}
            autoComplete="off"
            className={INPUT}
        />
    );
}

/** The columns of an option and what goes beside it, shared with the card's list of options. */
export const OPTION_COLUMNS = 'sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]';

/**
 * A light panel that hangs from a terminal, its top edge the terminal's
 * bottom: the terminal and the panel read as one object.
 */
export function CommandPanel({ children }: { children: ReactNode }) {
    return (
        <div className="rounded-b-[3px] border border-t-0 border-docs-line bg-white px-4 py-4 sm:px-5">
            {children}
        </div>
    );
}

function Row({
    id,
    name,
    required,
    note = null,
    off = false,
    children,
}: {
    id: string;
    name: string;
    required: boolean;
    /** Why the option is in or off, when the reader did not put it there. */
    note?: string | null;
    off?: boolean;
    children: ReactNode;
}) {
    return (
        <div className={cn('grid gap-x-6 gap-y-1.5', OPTION_COLUMNS)}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:flex-col sm:pt-2">
                <label
                    htmlFor={id}
                    className={cn(
                        'font-mono text-[13.5px] font-medium',
                        off ? 'text-slate-400' : 'text-docs-ink',
                    )}
                >
                    {name}
                </label>
                {required && (
                    <span className="text-[12px] font-medium text-docs-accent">
                        Required
                    </span>
                )}
                {note && (
                    <span
                        className={cn(
                            'text-[12px] font-medium',
                            off ? 'text-slate-500' : 'text-docs-accent',
                        )}
                    >
                        {note}
                    </span>
                )}
            </div>
            <div className="min-w-0">{children}</div>
        </div>
    );
}

/** An option's description, as the text beside or under its field. */
function About({
    id,
    description,
    htmlFor,
    className,
}: {
    id: string;
    description: ReactNode;
    /** The checkbox the text labels, when it sits beside one. */
    htmlFor?: string;
    className?: string;
}) {
    if (!hasContent(description)) {
        return null;
    }

    const props = { id, className: cn(ABOUT, CODE, className) };

    return htmlFor ? (
        <label htmlFor={htmlFor} {...props}>
            {description}
        </label>
    ) : (
        <p {...props}>{description}</p>
    );
}

/** Whether a description has something to show. */
function hasContent(node: ReactNode): boolean {
    return node !== null && node !== undefined && node !== false && node !== '';
}

/** One option's fields: a box to tick, a field for each value, or both. */
function OptionField({
    spec,
    id,
    values,
    on,
    fixed,
    off,
    required,
    description,
    checks,
    onTick,
    onValue,
    onAnother,
    onDrop,
}: {
    spec: OptionSpec;
    id: (n?: number) => string;
    values: string[];
    /** Whether the option is in the command. */
    on: boolean;
    /** Whether the option is in only because the command or another option needs it. */
    fixed: boolean;
    off: boolean;
    required: boolean;
    description: ReactNode;
    checks: Readonly<Record<string, ValueCheck>>;
    onTick: (on: boolean) => void;
    onValue: (index: number, value: string) => void;
    onAnother: () => void;
    onDrop: (index: number) => void;
}) {
    const about = `${id()}-about`;
    const described = hasContent(description);
    const value = spec.value;

    if (!value || value.optional) {
        // A box to tick, its description beside it; an optional value under both.
        return (
            <div className="space-y-1.5">
                <div className="flex items-start gap-2.5 sm:pt-2">
                    <input
                        id={id()}
                        type="checkbox"
                        checked={on}
                        disabled={off || fixed}
                        onChange={(event) => onTick(event.target.checked)}
                        aria-label={spec.flag}
                        aria-describedby={described ? about : undefined}
                        className={CHECK}
                    />
                    <About
                        id={about}
                        description={description}
                        htmlFor={id()}
                    />
                </div>
                {value && (
                    <div className="pl-[26px]">
                        <ValueInput
                            id={`${id()}-value`}
                            value={values[0] ?? ''}
                            spec={value}
                            onChange={(next) => onValue(0, next)}
                            label={`${spec.flag} <${value.name}>`}
                            off={off}
                            checks={checks}
                        />
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-1.5">
            {values.map((entry, n) => (
                <div key={n} className="flex items-center gap-2">
                    <ValueInput
                        id={id(n)}
                        value={entry}
                        spec={value}
                        onChange={(next) => onValue(n, next)}
                        label={n > 0 ? `${spec.flag} ${n + 1}` : spec.flag}
                        off={off}
                        clears={!required}
                        about={described ? about : undefined}
                        checks={checks}
                    />
                    {n > 0 && (
                        <button
                            type="button"
                            onClick={() => onDrop(n)}
                            aria-label={`Remove ${spec.flag} ${n + 1}`}
                            className="flex size-9 flex-none items-center justify-center rounded-[2px] text-slate-400 hover:bg-docs-surface hover:text-docs-ink"
                        >
                            <X className="size-4" aria-hidden="true" />
                        </button>
                    )}
                </div>
            ))}
            <About id={about} description={description} />
            {spec.repeat && (
                <button
                    type="button"
                    onClick={onAnother}
                    disabled={off}
                    className="inline-flex w-fit items-center gap-1 text-[12.5px] font-medium text-docs-accent hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
                >
                    <Plus className="size-3.5" aria-hidden="true" />
                    Another {spec.flag}
                </button>
            )}
        </div>
    );
}

/**
 * One option of a command that has only boxes to tick: the box, the flag and
 * what it does on one line, as a short list in place of the columns.
 */
function Switch({
    id,
    flag,
    on,
    fixed,
    off,
    note,
    description,
    onTick,
}: {
    id: string;
    flag: string;
    on: boolean;
    fixed: boolean;
    off: boolean;
    note: string | null;
    description: ReactNode;
    onTick: (on: boolean) => void;
}) {
    const about = `${id}-about`;

    return (
        <div className="flex items-start gap-2.5">
            <input
                id={id}
                type="checkbox"
                checked={on}
                disabled={off || fixed}
                onChange={(event) => onTick(event.target.checked)}
                aria-label={flag}
                aria-describedby={hasContent(description) ? about : undefined}
                className={CHECK}
            />
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <label
                    htmlFor={id}
                    className={cn(
                        'font-mono text-[13.5px] font-medium',
                        off ? 'text-slate-400' : 'text-docs-ink',
                    )}
                >
                    {flag}
                </label>
                {note && (
                    <span
                        className={cn(
                            'text-[12px] font-medium',
                            off ? 'text-slate-500' : 'text-docs-accent',
                        )}
                    >
                        {note}
                    </span>
                )}
                <About id={about} description={description} htmlFor={id} />
            </div>
        </div>
    );
}

/**
 * A command's usage as a form, with the command it builds in a terminal
 * above. `options` gives each field its description.
 */
export function CommandBuilder({
    usage,
    options,
    tabs = null,
    checks = VALUE_CHECKS,
}: {
    usage: CommandUsage;
    options: readonly CommandCardOption[];
    /** What the terminal's title bar holds, such as the card's mode tabs. */
    tabs?: ReactNode;
    /** The checks a value must pass, by its placeholder's name, such as `url`. */
    checks?: Readonly<Record<string, ValueCheck>>;
}) {
    const [form, setForm] = useState<FormState>(() => emptyForm(usage));
    const base = useId();
    const state = stateOf(usage, form);
    const required = requiredOptions(usage, Object.keys(state.options));
    const missing = problems(usage, state, checks);
    const line = commandLine(usage, state);
    const entered =
        [...Object.values(form.args), ...Object.values(form.values)].some(
            (values) => values.some((value) => value.trim() !== ''),
        ) || Object.values(form.ticked).some(Boolean);
    // A command with only boxes to tick lists them short, without columns.
    const checklist =
        allArgs(usage).length === 0 &&
        allOptions(usage).every((option) => !option.value);

    const setValues = (flag: string, change: (values: string[]) => string[]) =>
        setForm((was) => ({
            ...was,
            values: { ...was.values, [flag]: change(was.values[flag] ?? ['']) },
        }));

    // Untick an option with an optional value, and its value goes too.
    const tick = (flag: string, on: boolean) =>
        setForm((was) => ({
            ...was,
            ticked: { ...was.ticked, [flag]: on },
            values:
                on || !(flag in was.values)
                    ? was.values
                    : { ...was.values, [flag]: [''] },
        }));

    const idOf = (name: string, n = 0) =>
        `${base}-${name.replace(/[^a-z0-9]+/gi, '-')}-${n}`;

    // The command in the terminal, and the form in the panel that hangs
    // from it: what stops the command, or that it is ready, then a row for
    // each argument and each option.
    return (
        <div>
            <TerminalWindow
                label="The command"
                tabs={tabs}
                actions={
                    <CopyButton code={line} disabled={missing.length > 0} />
                }
                className="rounded-b-none"
            >
                <ShellCode
                    code={line}
                    className="px-4 py-4 text-[13px] sm:px-5"
                />
            </TerminalWindow>
            <CommandPanel>
                <div aria-live="polite" className="mb-4">
                    {missing.length > 0 ? (
                        <ul className="space-y-0.5">
                            {missing.map((problem) => (
                                <li
                                    key={problem}
                                    className="text-[13px] text-[#9f1239]"
                                >
                                    {problem}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="flex items-center gap-1.5 text-[13px] font-medium text-emerald-800">
                            <Check className="size-3.5" aria-hidden="true" />
                            {entered
                                ? 'Ready to run.'
                                : 'Ready to run as it is.'}
                        </p>
                    )}
                </div>
                <div className={checklist ? 'space-y-2.5' : 'space-y-4'}>
                    {allArgs(usage).map((arg) => {
                        const label = arg.word ? arg.name : `<${arg.name}>`;

                        return (
                            <Row
                                key={`arg:${arg.name}`}
                                id={idOf(arg.name)}
                                name={label}
                                required={arg.required}
                            >
                                <ValueInput
                                    id={idOf(arg.name)}
                                    value={form.args[arg.name]?.[0] ?? ''}
                                    spec={{
                                        name: arg.name,
                                        optional: !arg.required,
                                        choices: arg.choices,
                                    }}
                                    onChange={(value) =>
                                        setForm((was) => ({
                                            ...was,
                                            args: {
                                                ...was.args,
                                                [arg.name]: [value],
                                            },
                                        }))
                                    }
                                    label={label}
                                    checks={checks}
                                />
                            </Row>
                        );
                    })}
                    {allOptions(usage).map((spec) => {
                        const values = form.values[spec.flag] ?? [''];
                        const on = state.options[spec.flag] !== undefined;
                        const mine =
                            form.ticked[spec.flag] === true ||
                            values.some((value) => value.trim() !== '');
                        const status = fieldNote(usage, form, spec.flag);
                        const off = status?.off === true;
                        const needed = required.includes(spec.flag);

                        if (checklist) {
                            return (
                                <Switch
                                    key={spec.flag}
                                    id={idOf(spec.flag)}
                                    flag={spec.flag}
                                    on={on}
                                    fixed={on && !mine}
                                    off={off}
                                    note={status?.note ?? null}
                                    description={describeOption(
                                        options,
                                        spec.flag,
                                    )}
                                    onTick={(next) => tick(spec.flag, next)}
                                />
                            );
                        }

                        return (
                            <Row
                                key={spec.flag}
                                id={idOf(spec.flag)}
                                name={spec.flag}
                                required={needed}
                                note={status?.note}
                                off={off}
                            >
                                <OptionField
                                    spec={spec}
                                    id={(n = 0) => idOf(spec.flag, n)}
                                    values={values}
                                    on={on}
                                    fixed={on && !mine}
                                    off={off}
                                    required={needed}
                                    description={describeOption(
                                        options,
                                        spec.flag,
                                    )}
                                    checks={checks}
                                    onTick={(next) => tick(spec.flag, next)}
                                    onValue={(index, value) =>
                                        setValues(spec.flag, (was) =>
                                            was.map((v, n) =>
                                                n === index ? value : v,
                                            ),
                                        )
                                    }
                                    onAnother={() =>
                                        setValues(spec.flag, (was) => [
                                            ...was,
                                            '',
                                        ])
                                    }
                                    onDrop={(index) =>
                                        setValues(spec.flag, (was) =>
                                            was.filter((_, n) => n !== index),
                                        )
                                    }
                                />
                            </Row>
                        );
                    })}
                </div>
            </CommandPanel>
        </div>
    );
}
