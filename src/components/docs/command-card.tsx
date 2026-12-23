import { Fragment, useEffect, useMemo, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';

import {
    allOptions,
    optionRules,
    parseUsage,
    VALUE_CHECKS,
} from '../../lib/docs/command-usage';
import type { CommandUsage, ValueCheck } from '../../lib/docs/command-usage';
import { FOCUS } from '../../lib/docs/tokens';
import { useStored } from '../../lib/docs/stored';
import { cn } from '../../lib/utils';
import { CodeBlock, CopyButton } from './code-block';
import {
    CommandBuilder,
    CommandPanel,
    DESCRIPTION_CONTENT,
    OPTION_COLUMNS,
} from './command-builder';
import { isShell, ShellCode, shellCopyText } from './shell-code';
import { TerminalWindow } from './terminal';

export type { ValueCheck } from '../../lib/docs/command-usage';

/** One option of a command card: its syntax and what it does. */
export type CommandCardOption = {
    /**
     * The option's syntax as `--help` writes it, such as `--title <title>` or
     * `-f, --file <flow>`. Leave it out for a flag written as prose: the card
     * then lists every entry as written, and labels none from the usage.
     */
    syntax?: string;
    /** What it does: inline content, such as text with `<code>` and links. */
    description: ReactNode;
};

export type CommandCardProps = {
    /**
     * The command's syntax, as `--help` writes it, one line for each form:
     * `loom status [--json]`. A usage the builder cannot read, such as a run
     * of the command, shows as written.
     */
    usage: string;
    /** What the command does: paragraphs, above the card. */
    children?: ReactNode;
    /** The options, in the order the card lists them. */
    options?: CommandCardOption[];
    /** A run of the command and its output, such as `$ loom status\nr-0001 …`, shown in place of the usage. */
    example?: string | null;
    /**
     * Checks for the values of placeholders, by name, added to the checks of
     * `<url>` and `<n>`: `{ run: { test: /^r-\d+$/, want: 'a run id, such as r-0001' } }`
     * makes the builder say "Give a run id, such as r-0001" for a `<run>`.
     */
    valueChecks?: Readonly<Record<string, ValueCheck>>;
};

/** Where the command cards keep the reader's mode: "build" when they build commands. */
export const COMMAND_MODE_KEY = 'docs-command-mode';

/**
 * CommandCard: one command, what it does, and its options. When the usage
 * reads as one command's syntax, the card shows a run of the command and its
 * options, labelled from the syntax, and a toggle turns it into a command
 * builder. The reader's choice holds for every card, and on their next visit.
 * A usage the builder cannot read shows as written, with its example.
 */
export function CommandCard({
    usage,
    children,
    options = [],
    example = null,
    valueChecks,
}: CommandCardProps) {
    const [mode, setMode] = useStored(COMMAND_MODE_KEY);
    const parsed = useMemo(() => parseUsage(usage), [usage]);
    const checks = useMemo(
        () => ({ ...VALUE_CHECKS, ...valueChecks }),
        [valueChecks],
    );
    const building = parsed !== null && mode === 'build';
    // The mode tabs are drawn again in the other mode's terminal: after a
    // switch from this card, the pressed tab takes the focus back.
    const refocus = useRef(false);
    const toggle = parsed && (
        <ModeTabs
            first={example ? 'Example' : 'Usage'}
            building={building}
            refocus={refocus}
            onChange={(build) => {
                if (build !== building) {
                    refocus.current = true;
                    setMode(build ? 'build' : null);
                }
            }}
        />
    );

    // No box: the section's heading names the command, and what it does is
    // a paragraph of the page. The terminal stays in one place and shows a
    // run of the command, or the command being built; under it go the
    // options, or the form that sets them.
    return (
        <>
            {children && (
                <div className="[&>p:first-child]:mt-0">{children}</div>
            )}
            <div className="not-prose my-6 space-y-4">
                {building ? (
                    <CommandBuilder
                        // A new usage starts an empty form.
                        key={usage}
                        usage={parsed}
                        options={options}
                        tabs={toggle}
                        checks={checks}
                    />
                ) : parsed ? (
                    <div>
                        <CommandTerminal
                            code={example ?? usage}
                            lang={example ? 'text' : 'sh'}
                            label={example ? 'Example' : 'Usage'}
                            tabs={toggle}
                            joined={options.length > 0}
                        />
                        {options.length > 0 && (
                            <CommandPanel>
                                <OptionList usage={parsed} options={options} />
                            </CommandPanel>
                        )}
                    </div>
                ) : (
                    // A usage the builder cannot read: the card as written.
                    <>
                        <div className="[&>*]:my-0">
                            <CodeBlock lang="sh" code={usage} />
                        </div>
                        <FlagList flags={options} />
                        {example && (
                            <div className="[&>*]:my-0">
                                <CodeBlock lang="text" code={example} />
                            </div>
                        )}
                    </>
                )}
            </div>
        </>
    );
}

/**
 * The card's two modes as tabs in the terminal's title bar, as a tabbed code
 * block has them: a run of the command, or the command being built.
 */
function ModeTabs({
    first,
    building,
    refocus,
    onChange,
}: {
    first: string;
    building: boolean;
    /** Set when a tab was pressed: the pressed tab takes the focus once drawn. */
    refocus: RefObject<boolean>;
    onChange: (build: boolean) => void;
}) {
    const pressed = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (refocus.current) {
            refocus.current = false;
            pressed.current?.focus();
        }
    }, [building, refocus]);

    return (
        <div
            role="group"
            aria-label="Show the command as"
            className="flex items-center"
        >
            {(
                [
                    [false, first],
                    [true, 'Build it'],
                ] as const
            ).map(([build, label]) => (
                <button
                    key={label}
                    ref={building === build ? pressed : undefined}
                    type="button"
                    aria-pressed={building === build}
                    onClick={() => onChange(build)}
                    className={cn(
                        'h-7 rounded-[2px] px-2.5 font-mono text-[11px] font-medium whitespace-nowrap text-slate-400 motion-safe:transition-[color,background-color] hover:text-slate-200 aria-pressed:bg-white/10 aria-pressed:text-white',
                        FOCUS.ring,
                    )}
                >
                    {label}
                </button>
            ))}
        </div>
    );
}

/** A run of the command, in a terminal whose title bar holds the mode tabs. */
function CommandTerminal({
    code,
    lang,
    label,
    tabs,
    joined,
}: {
    code: string;
    lang: string;
    label: string;
    tabs: ReactNode;
    /** Whether a panel hangs from it, so its bottom corners are square. */
    joined: boolean;
}) {
    const shell = isShell(lang, code);
    const text = code.replace(/\r\n?/g, '\n');

    return (
        <TerminalWindow
            label={label}
            tabs={tabs}
            className={joined ? 'rounded-b-none' : undefined}
            actions={<CopyButton code={shell ? shellCopyText(code) : text} />}
        >
            {shell ? (
                <ShellCode
                    code={code}
                    className="px-4 py-4 text-[13px] sm:px-5"
                    animate
                />
            ) : (
                <pre className="overflow-x-auto px-4 py-4 font-mono text-[13px] leading-[1.75] text-slate-200 sm:px-5">
                    <code>{text}</code>
                </pre>
            )}
        </TerminalWindow>
    );
}

const CELL = DESCRIPTION_CONTENT;

/** The card's flags as written, each one's code first. */
function FlagList({ flags }: { flags: readonly CommandCardOption[] }) {
    if (flags.length === 0) {
        return null;
    }

    return (
        // Each border sets its own style and width: border-y and divide-y read --tw-border-style, which a shadow root never sets.
        <ul className="border-solid [border-width:1px_0] border-docs-line [&>li+li]:[border-top-style:solid] [&>li+li]:[border-top-width:1px] [&>li+li]:border-docs-line">
            {flags.map(({ syntax, description }, n) => (
                <li
                    key={n}
                    className={cn(
                        'py-2 text-[14px] leading-[1.6] text-docs-body [&>code:first-child]:mr-2 [&>code:first-child]:font-medium',
                        CELL,
                    )}
                >
                    {syntax !== undefined && (
                        <>
                            <code>{syntax}</code>{' '}
                        </>
                    )}
                    {description}
                </li>
            ))}
        </ul>
    );
}

/** An option's syntax: the flags in ink, the values they take muted. */
function OptionSyntax({ syntax }: { syntax: string }) {
    return (
        <>
            {syntax.split(/(\s+)/).map((piece, n) =>
                /^-[\w-]/.test(piece) ? (
                    <span key={n} className="font-medium text-docs-ink">
                        {piece}
                    </span>
                ) : (
                    <span key={n} className="text-slate-500">
                        {piece}
                    </span>
                ),
            )}
        </>
    );
}

/**
 * The options, each with what it does beside it. What the usage says of an
 * option leads and ends its text: Required, and the options it cannot go
 * with. The syntax line is not on the card, so these carry it. Flags that
 * are not all options show as written.
 */
function OptionList({
    usage,
    options,
}: {
    usage: CommandUsage;
    options: readonly CommandCardOption[];
}) {
    if (options.some((option) => option.syntax === undefined)) {
        return <FlagList flags={options} />;
    }

    const flagOf = (syntax: string) =>
        allOptions(usage).find((option) =>
            syntax
                .split(/,\s*/)
                .some((name) => name.split(/[\s=]/)[0] === option.flag),
        )?.flag ?? null;

    return (
        <dl className="space-y-3">
            {options.map(({ syntax = '', description }) => {
                const flag = flagOf(syntax);
                const rules = flag ? optionRules(usage, flag) : null;

                return (
                    <div
                        key={syntax}
                        className={cn(
                            'grid items-baseline gap-x-6 gap-y-0.5',
                            OPTION_COLUMNS,
                        )}
                    >
                        <dt className="font-mono text-[13.5px] leading-[1.6] break-words">
                            <OptionSyntax syntax={syntax} />
                        </dt>
                        <dd
                            className={cn(
                                'text-[14.5px] leading-[1.6] text-docs-body',
                                CELL,
                            )}
                        >
                            {rules?.required && (
                                <strong className="font-semibold text-docs-ink">
                                    Required.{' '}
                                </strong>
                            )}
                            <span>{description}</span>
                            {rules && rules.notWith.length > 0 && (
                                <span className="text-slate-500">
                                    {' '}
                                    Not with{' '}
                                    {rules.notWith.map((other, n) => (
                                        <Fragment key={other}>
                                            {n > 0 && ', '}
                                            <code>{other}</code>
                                        </Fragment>
                                    ))}
                                    .
                                </span>
                            )}
                        </dd>
                    </div>
                );
            })}
        </dl>
    );
}
