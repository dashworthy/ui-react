import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { RunNode } from '../../lib/runs/types';
import { cancelledRun, finishedRun, notStartedRun, releaseRun, researchRun } from './run-fixtures';
import { RunTree } from './run-tree';
import type { RunTreeProps } from './run-tree';

// The fixtures run back from the moment the stories load, so live times tick on from there.
const now = Date.now();

const meta = {
    title: 'Runs/RunTree',
    component: RunTree,
    parameters: { layout: 'padded' },
    args: {
        run: releaseRun(now),
        onSelect: fn(),
    },
} satisfies Meta<typeof RunTree>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A run 13 minutes in: a group stage, a parallel stage whose links branch's
 * command failed (its style branch cancelled), the loop back to a second
 * edit and verify, and a sign-off gate waiting on a person. Its handoffs
 * show on the cards that were given them.
 */
export const InFlight: Story = {};

/** The same run signed off and published. Nothing ticks. */
export const Finished: Story = { args: { run: finishedRun(now) } };

/** Cancelled by a person while it wrote its draft: what was under way is stopped, and muted. */
export const Cancelled: Story = { args: { run: cancelledRun(now) } };

/** Opened, not started: the root alone. */
export const NotStarted: Story = { args: { run: notStartedRun() } };

/**
 * Parts that carry cost, tokens, context and tools, and a host that answers
 * and steers, so Approve, Reject, Stop and Retry show. A host that passes
 * none of these shows none of them.
 */
export const WithUsageAndSteering: Story = {
    args: { run: researchRun(now), onAnswer: fn(), onSteer: fn() },
};

/** In a narrow box the tree keeps its cards' width and scrolls sideways. */
export const Narrow: Story = {
    decorators: [
        (Story) => (
            <div className="w-80 rounded-lg border p-3">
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

/** Folding the failed verify: its button takes the failure's colour and names it. */
export const FoldingAFailure: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(canvas.getAllByRole('button', { name: 'Fold Verify, 4 inside' })[0]);

        await expect(
            canvas.getByRole('button', { name: 'Unfold Verify, 4 inside, most urgent: Failed' }),
        ).toHaveAttribute('aria-expanded', 'false');
        await expect(canvas.getAllByRole('treeitem', { name: /^check-links,/ })).toHaveLength(1);
    },
};

/** The failed command's status opens why it failed. */
export const ReasonOfAFailure: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const command = canvas.getByRole('treeitem', { name: 'check-links, Failed' });

        await userEvent.click(within(command).getByRole('button', { name: 'Failed: see why' }));

        const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', {
            name: 'check-links: Failed',
        });

        await expect(dialog).toHaveTextContent('/docs/api/export');
    },
};

/**
 * Tab lands on the root, and Down, Right and Left walk the tree from it, as
 * the tree pattern has it.
 */
export const KeyboardWalk: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.tab();
        await expect(canvas.getByRole('treeitem', { name: 'Release notes for 4.2, Needs you' })).toHaveFocus();
        await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowRight}');

        await expect(canvas.getByRole('treeitem', { name: 'Outline, Done' })).toHaveFocus();

        await userEvent.keyboard('{ArrowLeft}{Enter}');

        await expect(canvas.getByRole('treeitem', { name: 'Draft, Done' })).toHaveAttribute('aria-selected', 'true');
    },
};

/** Gives the sign-off its handoff every few seconds, so the light runs from verify to it. */
function HandoffArriving(args: RunTreeProps) {
    const [given, setGiven] = useState(false);

    useEffect(() => {
        const timer = setInterval(() => setGiven((current) => !current), 3_000);

        return () => clearInterval(timer);
    }, []);

    const run: RunNode = {
        ...args.run,
        children: args.run.children?.map((child) =>
            child.id === 'sign-off' && !given ? { ...child, handoff: null } : child,
        ),
    };

    return <RunTree {...args} run={run} />;
}

/** A handoff arriving: the connectors from the stage that gave it light up, and so does the card. */
export const HandoffArrives: Story = {
    render: (args) => <HandoffArriving {...args} />,
};
