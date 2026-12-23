import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { writeStored } from '../../lib/docs/stored';
import { CommandCard, COMMAND_MODE_KEY } from './command-card';
import { docsPage, docsStoryParameters } from './docs-story';
import { ShellCliProvider } from './shell-code';
import type { ShellCli } from './shell-code';

/** Loom's CLI, so the terminal colours its subcommands. */
const loom: ShellCli = {
    name: 'loom',
    subcommands: ['help', 'validate', 'flows', 'start', 'next', 'advance', 'status', 'end', 'init', 'update'],
    groups: { gate: ['approve', 'reject'], batch: ['start'] },
    pairFlags: ['--record', '--rename'],
};

/** Loom's check of a run id, for the builder. */
const run = { test: /^r-\d+$/, want: 'a run id, such as r-0001' };

/** Sets the reader's mode for every card before the story draws: building, or not. */
function Mode({ build, children }: { build: boolean; children: ReactNode }) {
    useState(() => writeStored(COMMAND_MODE_KEY, build ? 'build' : null));

    return children;
}

/** Draws the story in the mode its `commandMode` parameter names: `'build'`, or the example. */
const mode: Decorator = (Story, { parameters }) => (
    <Mode build={parameters.commandMode === 'build'}>
        <Story />
    </Mode>
);

const meta = {
    title: 'Docs/CommandCard',
    component: CommandCard,
    decorators: [
        (Story) => (
            <ShellCliProvider cli={loom}>
                <Story />
            </ShellCliProvider>
        ),
        docsPage,
        mode,
    ],
    parameters: docsStoryParameters,
    args: {
        valueChecks: { run },
        usage: 'loom start [-f <flow>] --title <title> [--input <text> | --input-file <file>] [--link <url>] [--batch <id>] [--after <run>]... [--worktree [<branch>]]',
        children: (
            <p>
                <code>loom start</code> checks a flow and starts a run on it. It shows the run&apos;s id.
            </p>
        ),
        options: [
            {
                syntax: '-f <flow>',
                description: (
                    <>
                        The flow: a name in <code>loom/flows/</code>, or a path.
                    </>
                ),
            },
            { syntax: '--title <title>', description: "The run's title." },
            { syntax: '--input <text>', description: "The run's input." },
            { syntax: '--input-file <file>', description: 'Reads the input from a file.' },
            { syntax: '--link <url>', description: 'An http or https link to the work, such as its issue.' },
            {
                syntax: '--batch <id>',
                description: (
                    <>
                        The batch, such as <code>stry123</code>.
                    </>
                ),
            },
            { syntax: '--after <run>', description: 'A run to wait for. Give one for each run.' },
            {
                syntax: '--worktree [<branch>]',
                description: (
                    <>
                        Gives the run its own git worktree, on <code>&lt;branch&gt;</code> or{' '}
                        <code>loom/&lt;run&gt;</code>. See <a href="#worktrees">Work in a worktree</a>.
                    </>
                ),
            },
        ],
        example: '$ loom start --title "Add a --version flag"\nr-0001',
    },
} satisfies Meta<typeof CommandCard>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A command with options: a run of it, and its options labelled from the syntax (Required, Not with). */
export const WithOptions: Story = {};

/** The builder: a field for each option, the command in the terminal, and what is missing. */
export const Building: Story = {
    parameters: { commandMode: 'build' },
};

/** A command with flags only: the builder lists its boxes to tick, short, without columns. */
export const FlagsOnly: Story = {
    args: {
        usage: 'loom next <run> [--json] [--peek]',
        children: (
            <p>
                <code>loom next</code> shows the stage where the run waits: the worker, the prompt with its
                placeholders filled, the handoffs, the values to record and the routes out.
            </p>
        ),
        options: [
            { syntax: '--json', description: 'Shows the same as one JSON object.' },
            { syntax: '--peek', description: 'Shows the stage and records nothing, as when a person looks at a run.' },
        ],
        example: [
            '$ loom next r-0001 --peek',
            'r-0001 · Add the login page · build (agent, visit 1)',
            'worker dev:',
            '  You write code.',
            'prompt:',
            '  Make the change Add the login page, with tests.',
            'routes:',
            '  1 → tests',
        ].join('\n'),
    },
};

/** Only boxes to tick, built: the short list. */
export const FlagsOnlyBuilding: Story = {
    parameters: { commandMode: 'build' },
    args: {
        usage: 'loom status [--json]',
        children: (
            <p>
                <code>loom status</code> lists the unfinished runs, where each waits and for how long.
            </p>
        ),
        options: [{ syntax: '--json', description: 'Shows the same as JSON.' }],
        example: [
            '$ loom status',
            'r-0001 · Add the login page · loom/flows/ship.yaml · waiting at build for 16s',
            'r-0002 · Fix the login redirect · loom/flows/bugfix.yaml · waiting at gate loop-limit on triage for 1s',
        ].join('\n'),
    },
};

/** A word to pick and choices of one: `approve|reject`, and `--extra` or `--to`. */
export const Gate: Story = {
    args: {
        usage: 'loom gate approve|reject <run> --reason <text> [--extra <n> | --to <stage>]',
        children: (
            <p>
                <code>loom gate approve</code> or <code>loom gate reject</code> answers the gate where the run
                waits. Loom shows the gate, and asks you to type the run id.
            </p>
        ),
        options: [
            { syntax: '--reason <text>', description: 'Why you approve or reject.' },
            {
                syntax: '--extra <n>',
                description: (
                    <>
                        With <code>approve</code>, at Loom&apos;s <code>loop-limit</code> gate: lets the stage start{' '}
                        <code>n</code> more times. Without it, Loom allows one.
                    </>
                ),
            },
            {
                syntax: '--to <stage>',
                description: (
                    <>
                        With <code>reject</code>, at Loom&apos;s <code>loop-limit</code> gate: sends the run to this
                        stage.
                    </>
                ),
            },
        ],
        example: [
            '$ loom gate approve r-0001 --reason "The plan is good"',
            'r-0001 · Add a --version flag',
            'gate plan-ok (on leaving plan):',
            '  Build to this plan?',
            '✔ Type r-0001 to approve it: r-0001',
            'r-0001 waits at build (visit 1)',
        ].join('\n'),
    },
};

/** A usage the builder cannot read, a run of the command: the card as written, with no tabs. */
export const UnreadableUsage: Story = {
    args: {
        usage: 'loom end r-0002 --reason "superseded by r-0001"',
        children: (
            <p>
                <code>loom end</code> ends a run that will not finish, as <code>abandoned</code>.{' '}
                <code>loom status</code> no longer lists it.
            </p>
        ),
        options: [
            {
                syntax: '--reason <text>',
                description: 'Why the run ends. Loom keeps it, and who ended the run.',
            },
        ],
        example: '$ loom end r-0002 --reason "superseded by r-0001"\nr-0002 ended: abandoned',
    },
};
