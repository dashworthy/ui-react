import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { TerminalFigure } from './terminal-figure';

/*
 * Agent sessions from Loom's docs. A session of 20 lines or fewer types in
 * when it comes into view.
 */

const meta = {
    title: 'Docs/TerminalFigure',
    component: TerminalFigure,
    decorators: [docsPage],
    parameters: docsStoryParameters,
} satisfies Meta<typeof TerminalFigure>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The user, commands, output, the agent and a stop, in one window. */
export const Default: Story = {
    args: {
        source: [
            'caption: fig. 2 — the run stops at the gate',
            '--- agent — my-app',
            '> Run the factory on "Add a --version flag"',
            '$ loom next r-0001',
            '⏺ planner › wrote a plan in PLAN.md',
            '$ loom advance r-0001 --to build --reason "plan written" --handoff-file PLAN.md',
            '⎿ r-0001 waits at the gate plan-ok on plan',
            '$ loom next r-0001',
            'r-0001 · Add a --version flag · plan (agent, visit 1)',
            'gate plan-ok (on leaving plan):',
            '  Build to this plan?',
            'a person answers it in a terminal: loom gate approve|reject r-0001 --reason <text>',
            '! Stopped at gate plan-ok.',
            '⏺ Build to this plan? Run this in your own terminal:',
            '⏺ loom gate approve r-0001 --reason "<why>"',
            '⏺ or: loom gate reject r-0001 --reason "<why>"',
        ].join('\n'),
    },
};

/** A question in a prompt box, with numbered choices: the first is chosen. */
export const Choices: Story = {
    args: {
        source: [
            'caption: fig. 2 — the run stops at the gate',
            '--- agent — my-app',
            '> Run the factory on "Add a --version flag"',
            '$ loom next r-0001',
            '⏺ planner › wrote a plan in PLAN.md',
            '$ loom advance r-0001 --to build --reason "plan written" --handoff-file plan.md',
            '⎿ r-0001 waits at the gate plan-ok on plan',
            '! Stopped at gate plan-ok.',
            '? Build to this plan?',
            '1. Approve',
            '2. Reject, back to plan',
        ].join('\n'),
    },
};

/** `❯` marks the choice made. */
export const ChoiceMade: Story = {
    args: {
        source: ['--- agent — my-app', '! Stopped at gate plan-ok.', '? Build to this plan?', '1. Approve', '❯ 2. Reject, back to plan'].join(
            '\n',
        ),
    },
};

/** Two windows: the agent stops at the gate, and the person answers it in their own terminal. */
export const TwoWindows: Story = {
    args: {
        source: [
            '--- agent — my-app',
            '$ loom next r-0001',
            '! Stopped at gate plan-ok.',
            '⏺ loom gate approve r-0001 --reason "<why>"',
            '--- you — my-app',
            'you $ loom gate approve r-0001 --reason "The plan is good"',
            'r-0001 · Add a --version flag',
            'gate plan-ok (on leaving plan):',
            '  Build to this plan?',
            '✔ Type r-0001 to approve it: r-0001',
            'r-0001 waits at build (visit 1)',
        ].join('\n'),
    },
};

/** A spec with no lines, only a caption, is shown as it is. */
export const DoesNotParse: Story = {
    args: {
        source: 'caption: fig. 2 — the run stops at the gate',
    },
};
