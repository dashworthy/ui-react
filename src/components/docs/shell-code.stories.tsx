import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { ShellCliProvider, ShellCode, ShellCommandLine, ShellInline } from './shell-code';
import type { ShellCli } from './shell-code';
import { TerminalWindow } from './terminal';

/** Loom's CLI, as a Loom docs site names it to colour its subcommands. */
const loom: ShellCli = {
    name: 'loom',
    subcommands: ['help', 'validate', 'flows', 'start', 'next', 'advance', 'status', 'end', 'init', 'update'],
    groups: { gate: ['approve', 'reject'], batch: ['start'] },
    pairFlags: ['--record', '--rename'],
};

const meta = {
    title: 'Docs/ShellCode',
    component: ShellCode,
    decorators: [
        (Story) => (
            <ShellCliProvider cli={loom}>
                <Story />
            </ShellCliProvider>
        ),
        docsPage,
    ],
    parameters: docsStoryParameters,
    render: (args) => (
        <TerminalWindow title="terminal" label="terminal">
            <ShellCode {...args} className="px-4 py-4 text-[13px] sm:px-5" />
        </TerminalWindow>
    ),
    args: {
        code: '$ loom validate\nloom/flows/default.yaml: no problems',
    },
} satisfies Meta<typeof ShellCode>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A command and its output: the output is muted, with run ids, stages and status words coloured. */
export const CommandWithOutput: Story = {
    args: {
        code: '$ loom status\nr-0001 · Add a --version flag that prints the package version · loom/flows/default.yaml · waiting at gate plan-ok on plan for 0s',
    },
};

/** A long command wraps between its flags, with a hanging indent, and never inside one. */
export const LongCommand: Story = {
    args: {
        code: '$ loom advance r-0001 --to end --record result=pass --record risky=false --record notes="Looks good" --reason ok --handoff ok\nr-0001 ended: done',
    },
};

/** A console block of several commands, each with its output. It types its commands when it comes into view. */
export const ConsoleBlock: Story = {
    args: {
        animate: true,
        code: [
            '$ loom start --title "Add the store" --batch stry123',
            'r-0001',
            '$ loom start --title "Add the API" --batch stry123 --after r-0001',
            'r-0002',
            '$ loom status',
            'r-0001 · Add the store · loom/flows/default.yaml · batch stry123 · waiting at plan for 0s',
            'r-0002 · Add the API · loom/flows/default.yaml · batch stry123 · waiting on r-0001 to reach open-pr at build for 0s',
        ].join('\n'),
    },
};

/** Shell without prompts: every line is a command, and comments are muted. */
export const Script: Story = {
    args: {
        code: [
            'git clone https://github.com/workflowable/loom.git && cd loom',
            'npm ci                                            # also builds Loom',
            'ln -s "$PWD/dist/bin/cli.js" ~/.local/bin/loom    # any folder on your PATH',
        ].join('\n'),
    },
};

/** Without a CLI, the word after a command is an argument, not a subcommand. */
export const WithoutCli: Story = {
    args: { ...CommandWithOutput.args, cli: null },
};

/** One command in a sentence, as a small dark chip. */
export const Inline: Story = {
    render: () => (
        <p className="text-[15px] leading-7 text-docs-body">
            For Claude Code, run <ShellInline code="loom init --tools claude" /> instead. It also installs
            the skills in <code>.claude/skills/</code>. To approve the plan, run{' '}
            <ShellInline code={'loom gate approve r-0001 --reason "plan looks right"'} />.
        </p>
    ),
};

/** One command as a line of a terminal a figure draws, wrapping at its flags. */
export const CommandLine: Story = {
    render: () => (
        <TerminalWindow title="terminal" label="terminal">
            <pre className="px-4 py-4 font-mono text-[13px] leading-[1.75] text-slate-200">
                <ShellCommandLine
                    text={'loom advance r-0001 --from code-review --visit 1 --reason "reviewed" --handoff "No findings." --record changed=false'}
                />
            </pre>
        </TerminalWindow>
    ),
};
