import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SETTLE_MS } from '../../lib/runs/settled-click';
import { RunInbox } from './inbox';
import type { RunInboxLayout, RunInboxProps } from './inbox';
import { inboxRuns, longTextRuns, manyRuns, quietRuns } from './inbox-fixtures';

// The runs run back from the moment the stories load, so live times grow on from there.
const now = Date.now();

const meta = {
    title: 'Runs/Inbox',
    component: RunInbox,
    parameters: { layout: 'padded' },
    args: {
        runs: inboxRuns(now),
        onOpen: fn(),
    },
} satisfies Meta<typeof RunInbox>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A person's runs across three projects, as a board: two in flight and one
 * queued, a deploy waiting on their sign-off, and three ended. With no
 * onAnswer or onSteer, as from a host that does not answer gates or steer
 * runs, each card shows what it asks or why it ended, and Open.
 */
export const Board: Story = {};

/** The same runs one column under another, as a list. */
export const List: Story = { args: { layout: 'list' } };

/** The person picks Board or List over the inbox, and the app holds the choice. */
export const PickingTheLayout: Story = {
    render: function PickingTheLayout(args: RunInboxProps) {
        const [layout, setLayout] = useState<RunInboxLayout>('board');

        return <RunInbox {...args} layout={layout} onLayoutChange={setLayout} />;
    },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(canvas.getByRole('button', { name: 'List' }));

        await expect(canvas.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
        await expect(canvas.getByRole('region', { name: 'Inbox' })).toHaveAttribute('data-layout', 'list');
    },
};

/**
 * An app that answers: Approve and Reject show under what the deploy asks.
 * A pointer's click counts once they have stood half a second; once one is
 * pressed it says "Approving…" and both take no other.
 */
export const Answering: Story = {
    args: { onAnswer: fn() },
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);

        await new Promise((done) => setTimeout(done, SETTLE_MS + 100));
        await userEvent.click(canvas.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));

        await expect(args.onAnswer).toHaveBeenCalledTimes(1);
        await expect(canvas.getByRole('button', { name: 'Approving Ship 4.2 to staging…' })).toHaveAttribute('aria-disabled', 'true');
    },
};

/** An app that steers: Stop on the runs still live, and Retry on the failed and the stopped one. */
export const Steering: Story = {
    args: { onSteer: fn() },
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);

        await new Promise((done) => setTimeout(done, SETTLE_MS + 100));
        await userEvent.click(canvas.getByRole('button', { name: 'Retry Migrate the billing tables' }));

        await expect(args.onSteer).toHaveBeenCalledTimes(1);
        await expect(canvas.getByRole('button', { name: 'Retrying Migrate the billing tables…' })).toBeInTheDocument();
    },
};

/** The host said the answer was not taken: its message shows on the run it was for, which takes an answer again. */
export const AnswerNotTaken: Story = {
    args: { onAnswer: fn(), answerError: 'The gate was already answered at the terminal.' },
};

/** A card unfolds to its last steps, each with its status and when. */
export const LastSteps: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(canvas.getByRole('button', { name: 'Last 4 steps of Ship 4.2 to staging' }));

        await expect(canvas.getByRole('list', { name: 'Last steps of Ship 4.2 to staging' })).toBeInTheDocument();
    },
};

/** The end of a quiet day: nothing running, nothing waiting on you, three runs ended. */
export const Quiet: Story = { args: { runs: quietRuns(now) } };

/** No runs yet. */
export const Empty: Story = { args: { runs: [] } };

/** Long names and questions, and words with no break in them, on a phone 320 px wide: each wraps or is cut, and nothing scrolls sideways. */
export const LongTextOnAPhone: Story = {
    args: { runs: [...longTextRuns(now), ...inboxRuns(now)], onAnswer: fn(), onSteer: fn(), className: 'max-w-[320px]' },
};

/** Sixty runs, twenty in each column, as a busy inbox. */
export const Busy: Story = { args: { runs: manyRuns(now, 60) } };

/** Dark mode, from theme.css's tokens. */
export const Dark: Story = {
    args: { onAnswer: fn(), onSteer: fn() },
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: [
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
};
