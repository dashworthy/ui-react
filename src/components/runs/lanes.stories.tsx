import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SETTLE_MS } from '../../lib/runs/settled-click';
import type { RunLane } from '../../lib/runs/types';
import { RunLanes } from './lanes';
import type { RunLanesProps } from './lanes';
import { crewLanes, finishedCrewLanes, longNameLanes, manyLanes, projectLanes } from './lanes-fixtures';

// The fixtures run back from the moment the stories load, so live blocks grow on from there.
const now = Date.now();
const HALF_HOUR = 30 * 60 * 1_000;

const meta = {
    title: 'Runs/Lanes',
    component: RunLanes,
    parameters: { layout: 'padded' },
    args: {
        lanes: crewLanes(now),
        onSelect: fn(),
    },
} satisfies Meta<typeof RunLanes>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A crew of four workers 12 minutes into a release, a lane each: the
 * planner hands the outline to the writer, the writer the draft to the
 * checker, whose failed links go back to the writer, and the reviewer's
 * sign-off grows into now, waiting on a person. With no onAnswer, as from
 * a host that does not answer gates, the sign-off's decision shows what it
 * asks and nothing to press.
 */
export const Live: Story = {};

/**
 * Four runs of a project over the last half hour, a lane each, as a host
 * shows its runs in flight: stage visits hand on along each lane. The
 * oldest run's first stage ended before the half hour, so it is not drawn,
 * and its second is cut at the window's start.
 */
export const SeveralRuns: Story = {
    args: { lanes: projectLanes(now), windowMs: HALF_HOUR },
};

/**
 * An app that answers: Approve and Reject show in the decision. A pointer's
 * click counts once they have stood half a second; once one is pressed it
 * says "Approving…", both take no other, and focus goes back to the block.
 */
export const WaitingWithAnswers: Story = {
    args: { onAnswer: fn() },
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);

        await new Promise((done) => setTimeout(done, SETTLE_MS + 100));
        await userEvent.click(canvas.getByRole('button', { name: 'Approve Sign-off' }));

        await expect(args.onAnswer).toHaveBeenCalledTimes(1);
        await expect(canvas.getByRole('button', { name: 'Approving Sign-off…' })).toHaveAttribute('aria-disabled', 'true');
        await expect(canvasElement.querySelector('[data-block-id="sign-off"]')).toHaveFocus();
    },
};

/** The release published: every block ended, the window ends at the last of them, and nothing ticks. */
export const Finished: Story = { args: { lanes: finishedCrewLanes(now) } };

/** No lanes yet. */
export const Empty: Story = { args: { lanes: [] } };

/** A lane with nothing in it yet. */
export const LaneWithNothingYet: Story = {
    args: { lanes: [{ id: 'idle', name: 'Idle worker', caption: 'waiting for work', blocks: [] }] },
};

/** Twenty runs, a lane each, over the last half hour. */
export const ManyLanes: Story = { args: { lanes: manyLanes(now, 20), windowMs: HALF_HOUR } };

/** Names longer than their lane's column or their block are cut, and given whole in a tooltip. */
export const LongNames: Story = { args: { lanes: longNameLanes(now) } };

/** In a narrow box, up to 24rem, the lanes keep their width and scroll sideways, opening at now, the lane names kept in view. */
export const Narrow: Story = {
    decorators: [
        (Story) => (
            <div className="w-full max-w-96 rounded-lg border p-3">
                <Story />
            </div>
        ),
    ],
};

/** Dark mode, from theme.css's tokens. */
export const Dark: Story = {
    args: { lanes: projectLanes(now), windowMs: HALF_HOUR },
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: [
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
};

/** Tab reaches the lanes once; Right moves along a lane, Down to the next lane's block nearest in time, and Enter selects. */
export const KeyboardWalk: Story = {
    play: async ({ canvasElement, args }) => {
        const block = (id: string) => canvasElement.querySelector<HTMLElement>(`[data-block-id="${id}"]`)!;

        await userEvent.tab();

        await expect(block('plan')).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}{ArrowRight}');

        await expect(block('fix')).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}{Enter}');

        await expect(block('recheck')).toHaveAttribute('aria-current', 'true');
        await expect(args.onSelect).toHaveBeenCalled();
    },
};

/** Gives the sign-off its handoff every few seconds, so the line from the check to it lights up. */
function HandoffArriving(args: RunLanesProps) {
    const [given, setGiven] = useState(false);

    useEffect(() => {
        const timer = setInterval(() => setGiven((current) => !current), 3_000);

        return () => clearInterval(timer);
    }, []);

    const lanes: RunLane[] = args.lanes.map((lane) =>
        lane.id === 'reviewer' && !given
            ? { ...lane, blocks: lane.blocks.map((block) => ({ ...block, handoff: null })) }
            : lane,
    );

    return <RunLanes {...args} lanes={lanes} />;
}

/** A handoff arriving: its line from the block that gave it lights up, and so does the block given it. */
export const HandoffArrives: Story = {
    render: (args) => <HandoffArriving {...args} />,
};
