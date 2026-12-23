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
            'window: agent — my-app',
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
            'window: agent — my-app',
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
        source: ['window: agent — my-app', '! Stopped at gate plan-ok.', '? Build to this plan?', '1. Approve', '❯ 2. Reject, back to plan'].join(
            '\n',
        ),
    },
};

/** Two windows: the agent stops at the gate, and the person answers it in their own terminal. */
export const TwoWindows: Story = {
    args: {
        source: [
            'window: agent — my-app',
            '$ loom next r-0001',
            '! Stopped at gate plan-ok.',
            '⏺ loom gate approve r-0001 --reason "<why>"',
            'window: you — my-app',
            'you $ loom gate approve r-0001 --reason "The plan is good"',
            'r-0001 · Add a --version flag',
            'gate plan-ok (on leaving plan):',
            '  Build to this plan?',
            '✔ Type r-0001 to approve it: r-0001',
            'r-0001 waits at build (visit 1)',
        ].join('\n'),
    },
};

/**
 * Output that starts like a mark: a diff's `---` lines print as they are, and
 * a `\` before a line prints the rest as output, such as `$ 5` or `# a heading`.
 */
export const OutputThatLooksLikeMarks: Story = {
    args: {
        source: [
            'window: agent — my-app',
            '$ git diff --stat HEAD~1',
            '--- a/src/flag.ts',
            '+++ b/src/flag.ts',
            '\\$ 5 is the price',
            '\\# Version flag',
        ].join('\n'),
    },
};

/**
 * A spec with a caption and a window but no lines does not parse: it is
 * shown as it is, as plain text, as a site shows any other code. The story
 * says so above it.
 */
export const DoesNotParse: Story = {
    args: {
        source: ['caption: fig. 2 — the run stops at the gate', 'window: agent — my-app'].join('\n'),
    },
    render: (args) => (
        <>
            <p className="mb-3 text-[14px] text-docs-body">
                This spec has a caption and a window but no lines, so it does not parse. It is shown as it is, as
                plain text.
            </p>
            <TerminalFigure {...args} />
        </>
    ),
};
