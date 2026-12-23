import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, fn, userEvent } from 'storybook/test';
import type { RunNode } from '../../lib/runs/types';
import { BranchGraph } from './branch-graph';
import type { BranchGraphProps } from './branch-graph';
import { fanOutRun, finishedRun, longNameRun, nestedRun, releaseRun } from './branch-graph-fixtures';

// The fixtures run back from the moment the stories load, so a live run grows on from there.
const now = Date.now();

const meta = {
    title: 'Runs/Branch graph',
    component: BranchGraph,
    parameters: { layout: 'padded' },
    args: {
        run: releaseRun(now),
        onSelect: fn(),
    },
} satisfies Meta<typeof BranchGraph>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A release seven minutes in. The check forks three ways and joins back
 * with its links failed; the second fork is still going, one branch
 * waiting on a person, and its lanes are the first fork's, taken again once
 * those branches joined.
 */
export const Live: Story = {};

/** The release ended: every branch joined back, the graph ends at the last end, and nothing ticks. */
export const Finished: Story = { args: { run: finishedRun(now) } };

/** A fan-out over 40 items run five at a time: the graph is only as tall as the most items at once. */
export const FanOut: Story = { args: { run: fanOutRun(now, 40) } };

/** A fork inside a branch: the code branch splits again, on lanes below its own. */
export const NestedFork: Story = { args: { run: nestedRun(now) } };

/** A run not started yet: nothing is drawn, and its steps are listed for a screen reader. */
export const NotStarted: Story = {
    args: { run: { id: 'run-99', name: 'Release notes for 4.3', status: 'not-started', children: [{ id: 'plan', name: 'Plan', status: 'not-started' }] } },
};

/** No run yet. */
export const Empty: Story = { args: { run: null as unknown as RunNode } };

/** Names longer than their blocks are cut, and given whole in a tooltip. */
export const LongNames: Story = { args: { run: longNameRun(now) } };

/** In a narrow box, up to 24rem, the graph keeps its width and scrolls sideways in its own box, opening at now. */
export const Narrow: Story = {
    decorators: [
        (Story) => (
            <div className="w-full max-w-96 rounded-lg border border-solid p-3">
                <Story />
            </div>
        ),
    ],
};

/** Dark mode, from theme.css's tokens. */
export const Dark: Story = {
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: [
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
};

/**
 * Tab reaches the graph once, on its first step; Down goes to the row
 * below, to what shares the most time, Right along a row, and Enter
 * selects: the selected branch's lines are drawn strong.
 */
export const KeyboardWalk: Story = {
    play: async ({ canvasElement, args }) => {
        const item = (id: string) => canvasElement.querySelector<HTMLElement>(`[data-item-id="${id}"]`)!;

        await userEvent.tab();

        await expect(item('plan')).toHaveFocus();

        await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}{ArrowDown}');

        await expect(item('links')).toHaveFocus();

        await userEvent.keyboard('{Enter}');

        await expect(item('links')).toHaveAttribute('aria-current', 'true');
        await expect(args.onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'links' }));
        await expect(canvasElement.querySelector('[data-part="fork-line"][data-track="links"]')).toHaveAttribute('data-strong', 'true');
    },
};

/** Ends the release's second fork every few seconds and starts it again, so a screen reader hears its branches come back. */
function ForkJoining(args: BranchGraphProps) {
    const [joined, setJoined] = useState(false);

    useEffect(() => {
        const timer = setInterval(() => setJoined((current) => !current), 4_000);

        return () => clearInterval(timer);
    }, []);

    const run: RunNode = {
        ...args.run,
        children: args.run.children?.map((child) =>
            child.id === 'checks' && joined
                ? {
                      ...child,
                      status: 'done',
                      end: new Date().toISOString(),
                      children: child.children?.map((branch) => ({ ...branch, status: 'done', end: branch.end ?? new Date().toISOString() })),
                  }
                : child,
        ),
    };

    return <BranchGraph {...args} run={run} />;
}

/** A fork joining back: its last branches end, their join lines are drawn, and the announcer tells of it. */
export const ForkJoins: Story = {
    render: (args) => <ForkJoining {...args} />,
};
