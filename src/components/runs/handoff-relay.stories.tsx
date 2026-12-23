import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { RunRelay } from '../../lib/runs/types';
import { HandoffRelay } from './handoff-relay';
import type { HandoffRelayProps } from './handoff-relay';
import {
    emptyRelay,
    everyKindRelay,
    longTextRelay,
    lostItemsRelay,
    manyStepRelay,
    releaseRelay,
    twoStepRelay,
} from './relay-fixtures';

// The fixtures run back from the moment the stories load, so live times tick on from there.
const now = Date.now();

const meta = {
    title: 'Runs/HandoffRelay',
    component: HandoffRelay,
    parameters: { layout: 'padded' },
    args: {
        relay: releaseRelay(now),
        onSelect: fn(),
    },
} satisfies Meta<typeof HandoffRelay>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * The release-notes run 13 minutes in, stage visit by stage visit: the
 * links check failed and lost a file it was meant to pass on, the loop back
 * edited and verified again, and sign-off waits for a person.
 */
export const InFlight: Story = {};

/** The simplest relay: one step hands its work to the next. */
export const TwoSteps: Story = { args: { relay: twoStepRelay(now) } };

/** Ten steps: wider than the box, so the relay scrolls sideways in its own region. */
export const ManySteps: Story = { args: { relay: manyStepRelay(now) } };

/** A handoff that passed on something of every kind, and more files than a card shows before "Show more". */
export const EveryKind: Story = { args: { relay: everyKindRelay(now) } };

/** Lost items, struck through and each saying why, or only that it was lost. */
export const LostItems: Story = { args: { relay: lostItemsRelay(now) } };

/** Long names, a long message and long items wrap inside their cards. */
export const LongText: Story = { args: { relay: longTextRelay(now) } };

/** Opened, not started: no steps yet. */
export const Empty: Story = { args: { relay: emptyRelay() } };

/**
 * An app that answers and steers, so the sign-off's dialog has Approve and
 * Reject, and the failed verify a Retry. A host that does neither passes
 * neither.
 */
export const WithAnswersAndSteering: Story = {
    args: { onAnswer: fn(), onSteer: fn() },
};

/** In a narrow box the steps stack, each above the handoffs it gave. */
export const Narrow: Story = {
    decorators: [
        (Story) => (
            <div className="w-full max-w-80 rounded-lg border p-3">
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

/** Selecting a handoff by its title: it is marked pressed, and the app hears which. */
export const SelectingAHandoff: Story = {
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);
        const title = canvas.getByRole('button', { name: 'Handoff from Verify to Edit' });

        await userEvent.click(title);

        await expect(title).toHaveAttribute('aria-pressed', 'true');
        await expect(args.onSelect).toHaveBeenCalledWith(expect.objectContaining({ type: 'handoff' }));
    },
};

/** The arrow keys move from card to card in reading order. */
export const KeyboardWalk: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        canvas.getByRole('button', { name: 'Collect' }).focus();
        await userEvent.keyboard('{ArrowRight}{ArrowRight}');

        await expect(canvas.getByRole('button', { name: 'Draft' })).toHaveFocus();
    },
};

/** Hands sign-off its handoff every few seconds, so its card arrives lit. */
function HandoffArriving(args: HandoffRelayProps) {
    const [given, setGiven] = useState(false);

    useEffect(() => {
        const timer = setInterval(() => setGiven((current) => !current), 3_000);

        return () => clearInterval(timer);
    }, []);

    const relay: RunRelay = {
        ...args.relay,
        handoffs: args.relay.handoffs.filter((handoff) => given || handoff.to !== 'sign-off'),
    };

    return <HandoffRelay {...args} relay={relay} />;
}

/** A handoff arriving: its card and the arrow into its gap light up, and a screen reader hears it. */
export const HandoffArrives: Story = {
    render: (args) => <HandoffArriving {...args} />,
};
