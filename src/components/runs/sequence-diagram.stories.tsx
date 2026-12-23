import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent } from 'storybook/test';
import { SequenceDiagram } from './sequence-diagram';
import {
    emptySequence,
    failedSequence,
    liveSequence,
    longNamesSequence,
    plainSequence,
    releaseSequence,
    waitingSequence,
} from './sequence-fixtures';

// The fixtures run back from the moment the stories load, so live times tick on from there.
const now = Date.now();

const meta = {
    title: 'Runs/SequenceDiagram',
    component: SequenceDiagram,
    parameters: { layout: 'padded' },
    args: {
        sequence: plainSequence(now),
        label: 'Release notes for 4.2',
    },
} satisfies Meta<typeof SequenceDiagram>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A short run from start to end: each stage hands on to the next, and a command answers its stage. */
export const Plain: Story = {};

/**
 * A run that failed: its tests failed twice inside a retry frame, each reply
 * crossed with what it said, and the deploy command it called never started.
 */
export const Failure: Story = { args: { sequence: failedSequence(now) } };

/**
 * A run waiting on others: its review gate asks a person, in amber, and its
 * publish stage waits on another run, which is drawn in a column of its own.
 */
export const PersonWaiting: Story = { args: { sequence: waitingSequence(now) } };

/**
 * The release-notes run 13 minutes in: the verify stage's checks run inside
 * a par frame, the loop back to edit and verify again inside a loop frame,
 * and the sign-off gate now asks a person.
 */
export const ParallelAndLoopFrames: Story = { args: { sequence: releaseSequence(now) } };

/** A command under way: its call has no reply yet, and its time ticks. */
export const Live: Story = { args: { sequence: liveSequence(now) } };

/** Opened, with its stages known, before any message. */
export const Empty: Story = { args: { sequence: emptySequence() } };

/** Names and labels longer than a column are cut short, and given in full on hover. */
export const LongNames: Story = { args: { sequence: longNamesSequence(now) } };

/**
 * An app that answers and steers: Approve and Reject on the message waiting
 * on a person, and Stop on the wait for the docs build. A host that does
 * neither passes neither.
 */
export const WithAnswersAndSteering: Story = {
    args: { sequence: waitingSequence(now), onAnswer: fn(), onSteer: fn() },
};

/** Rows selectable, each by its select button: Tab reaches the first, Down moves on, Enter selects. */
export const Selecting: Story = {
    args: { sequence: releaseSequence(now), onSelect: fn() },
    play: async ({ canvasElement, args }) => {
        /* Each row's select button, in order: the first takes Tab, and the arrow keys move between them. */
        const [first, second] = canvasElement.querySelectorAll<HTMLElement>('[data-part="select"]');

        await userEvent.tab();
        await expect(first).toHaveFocus();
        await userEvent.keyboard('{ArrowDown}{Enter}');

        await expect(second).toHaveAttribute('aria-current', 'true');
        await expect(args.onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft-edit' }));
    },
};

/** In a narrow box the diagram keeps its columns' width and scrolls sideways. */
export const Narrow: Story = {
    args: { sequence: releaseSequence(now) },
    decorators: [
        (Story) => (
            <div className="w-96 rounded-lg border p-3">
                <Story />
            </div>
        ),
    ],
};

/** Dark mode, from theme.css's tokens. */
export const Dark: Story = {
    args: { sequence: releaseSequence(now) },
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: [
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
};
