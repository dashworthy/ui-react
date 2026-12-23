import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Timeline } from './timeline';
import {
    checksTimeline,
    fanOutTimeline,
    finishedTimeline,
    longNamesTimeline,
    nightlyTimeline,
    notStartedTimeline,
    releaseDaysTimeline,
    releaseTimeline,
} from './timeline-fixtures';

// The fixtures run back from the moment the stories load, so live bars grow on from there.
const now = Date.now();

const meta = {
    title: 'Runs/Timeline',
    component: Timeline,
    parameters: { layout: 'padded' },
    args: {
        rows: releaseTimeline(now),
        onSelect: fn(),
    },
} satisfies Meta<typeof Timeline>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A run 13 minutes in. Edit and Verify were each visited twice, so each has
 * two bars on its row; the links branch's command run sits in a lane under
 * the branch's visit; the sign-off stage and its gate's wait grow into now,
 * where the now line is drawn.
 */
export const InFlight: Story = {};

/** The same run signed off and published: nothing grows, and there is no now line. */
export const Finished: Story = { args: { rows: finishedTimeline(now) } };

/** The group and the parallel stage start collapsed; the parallel stage's button shows the failure inside it. */
export const Collapsed: Story = { args: { defaultCollapsed: ['draft', 'verify'] } };

/** A check run of 40 seconds: the axis ticks every few seconds, grouped by the minute. */
export const Seconds: Story = { args: { rows: checksTimeline(now) } };

/** A nightly load of five hours: the axis ticks by the half hour or hour, grouped by the day. */
export const Hours: Story = { args: { rows: nightlyTimeline(now) } };

/** A release over three days, a day of it waiting at the QA gate: the axis ticks by the half day, and times carry their dates. */
export const Days: Story = { args: { rows: releaseDaysTimeline(now) } };

/** Zoomed in twice: the axis is four times as wide and scrolls sideways, and its ticks are closer in time. */
export const Zoomed: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const zoomIn = canvas.getByRole('button', { name: 'Zoom in' });

        await userEvent.click(zoomIn);
        await userEvent.click(zoomIn);

        await expect(canvas.getByRole('button', { name: 'Fit the whole run' })).toBeEnabled();
    },
};

/** Times in New York, as an app passes its adapter's `timezone`. */
export const InAZone: Story = { args: { timeZone: 'America/New_York' } };

/** The bar the app holds as selected. */
export const Selected: Story = { args: { selectedId: 'check-links/1' } };

/** A parallel stage fanned out to 40 items, in a box of fixed height: the rows scroll under the header. */
export const ManyRows: Story = {
    args: { rows: fanOutTimeline(now), className: 'h-96' },
};

/** Names too long for the row panel or their bars are cut short; the tooltip and the accessible name hold them whole. */
export const LongNames: Story = { args: { rows: longNamesTimeline(now) } };

/** Opened, not started: nothing has a start yet. */
export const NotStarted: Story = { args: { rows: notStartedTimeline() } };

/** No rows at all. */
export const Empty: Story = { args: { rows: [] } };
