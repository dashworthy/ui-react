import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SETTLE_MS } from '../../lib/runs/settled-click';
import type { RunAnswer, RunNode } from '../../lib/runs/types';
import { RunCrew } from './crew';
import type { RunCrewProps } from './crew';
import { crewRun, finishedCrew, largeCrew, longNamesCrew, teamsCrew } from './crew-fixtures';

// The fixtures run back from the moment the stories load, so live times tick on from there.
const now = Date.now();

const meta = {
    title: 'Runs/RunCrew',
    component: RunCrew,
    parameters: { layout: 'padded' },
    args: {
        run: crewRun(now),
        onSelect: fn(),
    },
} satisfies Meta<typeof RunCrew>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The dialog a card opens, drawn over the page outside the story's own box. */
const details = (canvasElement: HTMLElement) => within(canvasElement.ownerDocument.body).findByRole('dialog');

/**
 * A crew six minutes in: Research is done, with its two members, and handed
 * its sources on to Compare, whose context is nearly full; Review asks a
 * person which regions count; Chart failed on its second attempt; Publish
 * has not started. With no onAnswer or onSteer, as from a host that only
 * watches, a card's details show what it holds and nothing to press.
 */
export const Working: Story = {};

/** Two team leads under the lead, each with members of its own. */
export const Teams: Story = { args: { run: teamsCrew(now) } };

/** The brief published: every member done, and nothing ticks. */
export const Finished: Story = { args: { run: finishedCrew(now) } };

/** A lead with no members yet. */
export const Empty: Story = {
    args: { run: { id: 'lead', name: 'Lead', caption: 'planner model', status: 'running', start: new Date(now - 5_000).toISOString(), activity: 'Planning the work' } },
};

/** Forty members under one lead: the crew scrolls sideways in its own box. */
export const ManyMembers: Story = { args: { run: largeCrew(now, 40) } };

/** Names, captions, activities, tools and handoffs longer than a card are cut, and given whole in a tooltip. */
export const LongNames: Story = { args: { run: longNamesCrew(now) } };

/** In a box under 42rem, as on a phone, each level is indented under the one above, and cards fill the width. */
export const Narrow: Story = {
    decorators: [
        (Story) => (
            <div className="w-full max-w-80 rounded-lg border border-solid p-3">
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
 * A host that answers and steers: a card's details show Approve and Reject
 * for a member that needs a person, Stop while it is live, Retry once it
 * has failed, and Message. A message goes on Enter, and the details close,
 * focus going back to the card.
 */
export const WithSteering: Story = {
    args: { onAnswer: fn(), onSteer: fn() },
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);

        await userEvent.click(canvas.getByRole('treeitem', { name: 'Compare, Running' }).querySelector<HTMLElement>('[data-part="name"]')!);

        const dialog = within(await details(canvasElement));

        await userEvent.click(dialog.getByRole('button', { name: 'Message' }));
        await userEvent.type(dialog.getByRole('textbox', { name: 'Message to Compare' }), 'Keep it to three plans{Enter}');

        await expect(args.onSteer).toHaveBeenCalledWith(expect.objectContaining({ id: 'compare' }), { type: 'message', text: 'Keep it to three plans' });
        await expect(canvas.getByRole('treeitem', { name: 'Compare, Running' })).toHaveFocus();
    },
};

/** Gives Review's answer back as not taken, as a host whose send failed does. */
function NotTakenHost(args: RunCrewProps) {
    const [error, setError] = useState<string | null>(null);

    return (
        <RunCrew
            {...args}
            answerError={error}
            onAnswer={(node: RunNode, answer: RunAnswer) => {
                setError(null);
                args.onAnswer?.(node, answer);
                setTimeout(() => setError('The gate was answered from another window.'), 300);
            }}
        />
    );
}

/**
 * An answer the host did not take: it shows under the card it was for, and
 * the gate takes an answer again. A pointer's click on Approve counts once
 * it has stood half a second.
 */
export const AnswerNotTaken: Story = {
    args: { onAnswer: fn() },
    render: (args) => <NotTakenHost {...args} />,
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);

        await userEvent.click(canvas.getByRole('treeitem', { name: 'Review, Needs you' }).querySelector<HTMLElement>('[data-part="name"]')!);

        const dialog = within(await details(canvasElement));

        await new Promise((done) => setTimeout(done, SETTLE_MS + 100));
        await userEvent.click(dialog.getByRole('button', { name: 'Approve' }));

        await expect(args.onAnswer).toHaveBeenCalledTimes(1);
        await expect(await canvas.findByText('The gate was answered from another window.')).toBeInTheDocument();
    },
};

/** Tab reaches the crew once; Down walks the cards in reading order, Right goes to a card's first member, and Enter opens its details. */
export const KeyboardWalk: Story = {
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);

        await userEvent.tab();
        await expect(canvas.getByRole('treeitem', { name: 'Lead, Running' })).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}{ArrowRight}');
        await expect(canvas.getByRole('treeitem', { name: 'Fetch, Done' })).toHaveFocus();

        await userEvent.keyboard('{Enter}');
        await expect(await details(canvasElement)).toHaveAccessibleName('Fetch: Done');
        await expect(args.onSelect).toHaveBeenCalled();

        await userEvent.keyboard('{Escape}');
        await expect(canvas.getByRole('treeitem', { name: 'Fetch, Done' })).toHaveFocus();
    },
};

/** Gives Publish its handoff from Compare every few seconds, so the lines from Compare to it light up. */
function HandoffArriving(args: RunCrewProps) {
    const [given, setGiven] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => setGiven((current) => current + 1), 3_000);

        return () => clearInterval(timer);
    }, []);

    const run: RunNode = {
        ...args.run,
        children: args.run.children?.map((child) =>
            child.id === 'publish' && given > 0 ? { ...child, handoff: { id: `h-plans-${given}`, from: 'compare', text: 'Three plans to publish' } } : child,
        ),
    };

    return <RunCrew {...args} run={run} />;
}

/** A handoff arriving: the lines from the member that gave it light up to the card given it, and the card too. */
export const HandoffArrives: Story = {
    render: (args) => <HandoffArriving {...args} />,
};
