import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { Lanes } from './lanes';

/*
 * The lanes from Loom's docs. Each plays in, call by call, when it comes
 * into view; ↻ at the top right, on hover, plays it again. `commands` is
 * ['loom'], so a label that is a loom command shows whole in mono.
 */

const meta = {
    title: 'Docs/Lanes',
    component: Lanes,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: { commands: ['loom'] },
} satisfies Meta<typeof Lanes>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Three lanes: calls both ways, and notes in one lane. */
export const Default: Story = {
    args: {
        source: [
            'caption: fig. 1 — your coding agent drives the run, one stage at a time',
            'lanes: you=You | agent=Your coding agent | loom=Loom',
            'you -> agent: Run the factory on "Add a --version flag"',
            'agent -> loom: loom start --title "Add a --version flag"',
            'agent -> loom: loom next r-0001 --json',
            'loom -> agent: the stage, its prompt and its routes',
            'note agent: a subagent does the stage',
            'agent -> loom: loom advance r-0001 --to review',
            'note agent: repeat for each stage',
            'loom -> agent: r-0001 ended: done',
        ].join('\n'),
    },
};

/** Two lanes, with long answers that wrap. */
export const TwoLanes: Story = {
    args: {
        source: [
            'caption: fig. 2 — one subagent for each branch, then Loom takes the route',
            'lanes: agent=Your coding agent | loom=Loom',
            'agent -> loom: loom next r-0001',
            'loom -> agent: branch code-review (waiting), branch security-review (waiting)',
            'note agent: one subagent for each branch, at the same time',
            'agent -> loom: loom advance r-0001 --from code-review',
            'loom -> agent: r-0001 waits at reviews (visit 1) for security-review',
            'agent -> loom: loom advance r-0001 --from security-review',
            'loom -> agent: r-0001 waits at implement (visit 2)',
        ].join('\n'),
    },
};

/** A call that skips a lane, from Loom to git. */
export const SkipsALane: Story = {
    args: {
        source: [
            'caption: fig. 1 — a run works in its own worktree, and Loom removes it when the run ends done',
            'lanes: agent=Your coding agent | loom=Loom | git=git',
            'agent -> loom: loom start --title "Fix the login redirect" --worktree',
            'loom -> git: make .loom/worktrees/r-0001 on the branch loom/r-0001',
            'agent -> loom: loom next r-0001',
            'loom -> agent: working directory: .loom/worktrees/r-0001',
            'note agent: a subagent works and commits there',
            'agent -> loom: loom advance and loom next, to the end of the flow',
            'loom -> git: the run ended done: remove the worktree, keep the branch',
        ].join('\n'),
    },
};

/** A call from a lane to itself is a loop arrow on the lane, with its text beside it. */
export const ToItself: Story = {
    args: {
        source: [
            'caption: fig. 1 — r-0002 waits for r-0001 to reach open-pr',
            'lanes: a=r-0001 | b=r-0002',
            'note b: waits before build',
            'a -> a: plan, build, then open-pr',
            'a -> b: r-0001 reached open-pr',
            'note b: starts build',
        ].join('\n'),
    },
};

/**
 * Without `commands`, a label is plain text: each command is marked with
 * backticks, so the commands show in mono as with `commands`, and the answers
 * in the body font.
 */
export const WithoutCommands: Story = {
    args: {
        commands: [],
        source: [
            'lanes: agent=Your coding agent | loom=Loom',
            'agent -> loom: `loom next r-0001`',
            'loom -> agent: the stage, its prompt and its routes',
            'agent -> loom: `loom advance r-0001 --to review`',
        ].join('\n'),
    },
};

/** A call to a lane the `lanes:` line does not name is shown as it is. */
export const DoesNotParse: Story = {
    args: {
        source: [
            'lanes: agent=Your coding agent | loom=Loom',
            'agent -> loom: loom start --title "Fix the login redirect" --worktree',
            'loom -> git: make .loom/worktrees/r-0001 on the branch loom/r-0001',
        ].join('\n'),
    },
};
