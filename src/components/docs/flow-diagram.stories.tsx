import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { FlowDiagram } from './flow-diagram';

/*
 * The flows from Loom's docs. Each plays in when it comes into view; ↻ at
 * the top right, on hover, plays it again.
 */

const meta = {
    title: 'Docs/FlowDiagram',
    component: FlowDiagram,
    decorators: [docsPage],
    parameters: docsStoryParameters,
} satisfies Meta<typeof FlowDiagram>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Stages one after the other, a command last, with no caption. */
export const Straight: Story = {
    args: {
        source: ['start -> implement', 'implement -> tests', 'tests [command] "npm test"', 'tests -> end'].join('\n'),
    },
};

/** A route back to an earlier stage is a dashed loop at the right. */
export const Loop: Story = {
    args: {
        source: [
            'caption: fig. 1 — the life of a run',
            'start -> build [loom start]',
            'build -> review [loom advance]',
            'review -> build [loom advance, loop]',
            'review -> end [the run ends]',
        ].join('\n'),
    },
};

/** Two routes out of one stage put their targets side by side. */
export const Branches: Story = {
    args: {
        source: [
            'caption: fig. 1 — routes out of triage and review',
            'start -> triage',
            'triage -> build [small fix]',
            'triage -> end [blocked]',
            'build -> review',
            'review -> build [fail, loop]',
            'review -> end',
        ].join('\n'),
    },
};

/** Gates in the accent colour, with their marker: one before a stage and one after it. */
export const Gates: Story = {
    args: {
        source: [
            'caption: fig. 1 — an enter gate and a leave gate on one stage',
            'start -> enter-gate',
            'enter-gate [gate]',
            'enter-gate -> stage [approve]',
            'stage -> leave-gate',
            'leave-gate [gate]',
            'leave-gate -> next-stage [approve]',
            'leave-gate -> stage [reject, loop]',
            'next-stage -> end',
        ].join('\n'),
    },
};

/** A gate and two loops: the flow of Loom's getting-started page. */
export const GateAndLoops: Story = {
    args: {
        source: [
            'caption: fig. 1 — the flow on this page',
            'start -> plan',
            'plan -> plan-ok',
            'plan-ok [gate]',
            'plan-ok -> build [approve]',
            'plan-ok -> plan [reject, loop]',
            'build -> review',
            'review -> build [fail, loop]',
            'review -> end [pass]',
        ].join('\n'),
    },
};

/** A group round two stages, one a command with its note. */
export const Group: Story = {
    args: {
        source: [
            'caption: fig. 1 — the change flow',
            'start -> code',
            'group build { code, tests }',
            'tests [command] "npm test"',
            'code -> tests',
            'tests -> code [failed, loop]',
            'tests -> open-pr [passed]',
            'open-pr -> end',
        ].join('\n'),
    },
};

/** A parallel stage: a dashed box round its branches, side by side. Routes go to and from the box. */
export const Parallel: Story = {
    args: {
        source: [
            'caption: fig. 1 — two reviews run at the same time',
            'start -> implement',
            'implement -> reviews',
            'parallel reviews { code-review, security-review }',
            'reviews -> implement [failed or changed, loop]',
            'reviews -> end [default]',
        ].join('\n'),
    },
};

/** Three branches, two of them commands. */
export const ParallelWithCommands: Story = {
    args: {
        source: [
            'caption: fig. 3 — a review runs while the tests and the lint run',
            'start -> implement',
            'implement -> checks',
            'parallel checks { review, unit, lint }',
            'unit [command] "npm test"',
            'lint [command] "npm run lint"',
            'checks -> implement [failed, loop]',
            'checks -> end [default]',
        ].join('\n'),
    },
};

/** A spec with a line that fits no statement (`=>` for `->`) is shown as it is. */
export const DoesNotParse: Story = {
    args: {
        source: ['caption: fig. 1 — the life of a run', 'start -> build [loom start]', 'build => review'].join('\n'),
    },
};
