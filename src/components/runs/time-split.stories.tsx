import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { TimeSplit } from './time-split';
import {
    finishedSplit,
    liveSplit,
    manyPartsSplit,
    manySlicesSplit,
    needsPersonHeavySplit,
    singleKindSplit,
    zeroTimeSplit,
} from './time-split-fixtures';

// The live split runs back from the moment the stories load, so its growing part ticks on from there.
const now = Date.now();

const meta = {
    title: 'Runs/TimeSplit',
    component: TimeSplit,
    parameters: { layout: 'padded' },
    args: {
        slices: finishedSplit(),
        className: 'max-w-xl',
    },
} satisfies Meta<typeof TimeSplit>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * Where the release-notes run's 18 minutes went: a person's turn, a wait on
 * another run, commands running and the rest of the work, the shares summing
 * to 100%.
 */
export const Finished: Story = {};

/** The run under way, its sign-off gate waiting on a person: that part grows each second. */
export const Live: Story = { args: { slices: liveSplit(now) } };

/** A run that spent most of its time waiting for someone to answer. */
export const NeedsPersonHeavy: Story = { args: { slices: needsPersonHeavySplit() } };

/** All of the run was one kind of time: one part, the whole strip. */
export const SingleKind: Story = { args: { slices: singleKindSplit() } };

/** A run that started and ended in the same moment: its parts at 0s, no shares, an empty strip. */
export const ZeroTime: Story = { args: { slices: zeroTimeSplit() } };

/** A run with no parts yet. */
export const NoTime: Story = { args: { slices: [] } };

/**
 * The app's own parts, with no kind: the run's time by stage visit, all in
 * the one neutral colour and told apart by the legend's order, and a
 * publish step too short for a whole per cent at `<1%`.
 */
export const ManySlices: Story = { args: { slices: manySlicesSplit(), label: 'Where the time went, by stage' } };

/**
 * A two-hour gate beside 140 short stage visits: the gate keeps its 90%,
 * the visits too short for a tick read `<1%`, and the legend lists the 50
 * largest parts and sums the rest into one row.
 */
export const ManyParts: Story = { args: { slices: manyPartsSplit(), label: 'Where the time went, by stage' } };

/** The most ticks a strip draws, 100, which shrink to 2 px with 1 px between them to fit a 320 px screen. */
export const HundredTicks: Story = { args: { ticks: 100, className: 'p-2' }, parameters: { layout: 'fullscreen' } };

/** A shorter strip, for a card. */
export const FewTicks: Story = { args: { ticks: 24, className: 'max-w-xs' } };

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

/** Pointing at a part's legend row lights its ticks and dims the rest. */
export const PointingAtAPart: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const row = canvas.getByText('Needs you').closest('li')!;

        await userEvent.hover(row);

        await expect(row).toHaveAttribute('data-active', 'true');
        await expect(
            canvasElement.querySelector('[data-part="tick"][data-slice="working"]'),
        ).toHaveAttribute('data-dimmed', 'true');
    },
};
