import type { Meta, StoryObj } from '@storybook/react-vite';

import { CommandFilter } from './command-filter';
import type { CommandFilterGroup, CommandFilterRow } from './command-filter';
import { docsPage, docsStoryParameters } from './docs-story';

/** A command of Loom's list: `loom`, its words and arguments, its section, what it does and its options. */
const loom = (command: string, args: string, href: string, about: string, options: string[] = []): CommandFilterRow => ({
    program: 'loom',
    command,
    args,
    href,
    about,
    options,
});

/** Every command of Loom, from its Commands page. */
const LOOM: CommandFilterGroup[] = [
    {
        name: 'Set up',
        rows: [
            loom('init', '[--tools <ids>]', '#loom-init', "Write a starter flow and install Loom's skills", [
                '--tools <ids>',
            ]),
            loom('update', '[--tools <ids>]', '#loom-update', "Install Loom's skills again for the tools set up", [
                '--tools <ids>',
            ]),
            loom('help', '', '#all-commands', 'Print this usage'),
        ],
    },
    {
        name: 'Check',
        rows: [
            loom(
                'validate',
                '[-f <flow> | --pack <dir>] [--strict]',
                '#check-a-flow',
                "Check a flow, or a pack's folder, and list every problem",
                ['-f, --file <flow>', '--pack <dir>', '--strict'],
            ),
            loom('flows', '[--json]', '#list-the-flows-in-a-project', 'List the flows, with names and descriptions', [
                '--json',
            ]),
        ],
    },
    {
        name: 'Run',
        rows: [
            loom(
                'start',
                '[-f <flow>] --title <title> …',
                '#loom-start',
                "Check a flow and start a run on it; prints the run's id",
                [
                    '-f, --file <flow>',
                    '--title <title>',
                    '--input <text>',
                    '--input-file <file>',
                    '--link <url>',
                    '--batch <id>',
                    '--after <run>',
                    '--worktree [<branch>]',
                ],
            ),
            loom(
                'batch start',
                '[<file>] [-f <flow>] [--dry-run]',
                '#batches-and-runs-that-wait-on-others',
                'Start one run per slice of a slices file',
                ['-f, --file <flow>', '--dry-run'],
            ),
            loom('next', '<run> [--json] [--peek]', '#loom-next', 'Carry a run on and print the stage it waits at', [
                '--json',
                '--peek',
            ]),
            loom(
                'advance',
                '<run> --reason <text> …',
                '#loom-advance',
                "Move a run on by one of its stage's routes",
                [
                    '--from <stage>',
                    '--visit <n>',
                    '--to <stage>',
                    '--reason <text>',
                    '--handoff <text>',
                    '--handoff-file <file>',
                    '--route <n>',
                    '--record <name>=<value>',
                    '--record-file <name>=<file>',
                    '--result <passed|failed>',
                ],
            ),
        ],
    },
    {
        name: 'Approve',
        rows: [
            loom('gate approve|reject', '<run> --reason <text> …', '#gates', 'Answer the gate a run waits at', [
                '--reason <text>',
                '--extra <n>',
                '--to <stage>',
            ]),
        ],
    },
    {
        name: 'Manage',
        rows: [
            loom(
                'status',
                '[--json]',
                '#loom-status',
                'List the unfinished runs, where each waits and for how long',
                ['--json'],
            ),
            loom(
                'end',
                '<run> --reason <text>',
                '#loom-end',
                "End a run that will never finish, as abandoned, after its groups' finally steps",
                ['--reason <text>'],
            ),
        ],
    },
];

/** Types into the filter as a reader does, so React sees the change. */
function typeInto(canvas: HTMLElement, text: string) {
    const input = canvas.querySelector<HTMLInputElement>('input[type="search"]');

    if (input) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }
}

const meta = {
    title: 'Docs/CommandFilter',
    component: CommandFilter,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: { groups: LOOM },
} satisfies Meta<typeof CommandFilter>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Every command, by group. */
export const AllCommands: Story = {};

/** `--record` is only in `loom advance`'s options: the row shows the option it matched. */
export const FilteredByOption: Story = {
    play: async ({ canvasElement }) => typeInto(canvasElement, '--record'),
};

/** The Run group's toggle pressed. */
export const OneGroup: Story = {
    play: async ({ canvasElement }) => {
        [...canvasElement.querySelectorAll('button')].find((button) => button.textContent === 'Run')?.click();
    },
};

export const NoMatch: Story = {
    play: async ({ canvasElement }) => typeInto(canvasElement, 'deploy'),
};
