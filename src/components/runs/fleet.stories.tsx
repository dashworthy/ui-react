import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { RunNode } from '../../lib/runs/types';
import { RunFleet } from './fleet';
import type { RunFleetProps } from './fleet';
import { endedRuns, longNameRuns, manyRuns, projectRuns, usageRuns } from './fleet-fixtures';

// The fixtures run back from the moment the stories load, so live runs tick on from there.
const now = Date.now();

const meta = {
    title: 'Runs/Fleet',
    component: RunFleet,
    parameters: { layout: 'padded' },
    args: {
        runs: projectRuns(now),
        onOpenChange: fn(),
        onSelect: fn(),
    },
} satisfies Meta<typeof RunFleet>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A project's runs in flight, side by side: release notes waiting on a
 * person's sign-off, an import loading, a docs build that failed, a check
 * waiting on another run, a run queued, and two that ended. Each card
 * counts its run's steps running, needing a person and failed, and the bar
 * counts the runs. With no onAnswer or onSteer, as from a host that only
 * watches its runs, the trees it opens have nothing to press.
 */
export const InFlight: Story = {};

/** A click opens a run's tree in a row of its own under the card's; a second click folds it, and opening another folds the first. */
export const OpenATree: Story = {
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);
        const docs = canvas.getByRole('button', { name: 'Docs site rebuild, Failed' });

        await userEvent.click(docs);

        await expect(docs).toHaveAttribute('aria-expanded', 'true');
        await expect(canvas.getByRole('region', { name: 'Steps of Docs site rebuild' })).toBeInTheDocument();
        await expect(args.onOpenChange).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'docs-rebuild' }));

        await userEvent.click(canvas.getByRole('button', { name: 'Nightly import, Running' }));

        await expect(docs).toHaveAttribute('aria-expanded', 'false');
        await expect(canvas.getAllByRole('region')).toHaveLength(1);
    },
};

/** The release notes' tree open at first, with Approve and Reject at its sign-off, and Stop and Retry, as from a host that answers and steers. */
export const AnswerAndSteer: Story = {
    args: { defaultOpenId: 'release-notes', onAnswer: fn(), onSteer: fn() },
};

/** Tab reaches the cards once; the arrows move along them, Enter opens one, and Tab goes on into its tree. */
export const KeyboardWalk: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.tab();

        await expect(canvas.getByRole('button', { name: 'Release notes for 4.2, Needs you' })).toHaveFocus();

        await userEvent.keyboard('{ArrowRight}{ArrowRight}{Enter}');

        const docs = canvas.getByRole('button', { name: 'Docs site rebuild, Failed' });

        await expect(docs).toHaveFocus();
        await expect(docs).toHaveAttribute('aria-expanded', 'true');

        await userEvent.tab();

        await expect(canvas.getByRole('treeitem', { name: 'Docs site rebuild, Failed' })).toHaveFocus();
    },
};

/** Holds which tree is open, as an app does that keeps it in its URL. */
function HeldOpen(args: RunFleetProps) {
    const [open, setOpen] = useState<string | null>('nightly-import');

    return (
        <RunFleet
            {...args}
            openId={open}
            onOpenChange={(run) => {
                args.onOpenChange?.(run);
                setOpen(run?.id ?? null);
            }}
        />
    );
}

/** The app holds which tree is open, through openId and onOpenChange. */
export const HeldByTheApp: Story = {
    render: (args) => <HeldOpen {...args} />,
};

/** Every run ended: the times are fixed, and nothing ticks. */
export const Ended: Story = { args: { runs: endedRuns(now) } };

/** Runs whose parts carry cost and tokens: each card sums its run's whole tree, and the bar every run's. */
export const WithCostAndTokens: Story = { args: { runs: usageRuns(now) } };

/** Sixty runs in a turn of statuses. */
export const ManyRuns: Story = { args: { runs: manyRuns(now, 60) } };

/** Names, captions and activities longer than a card are cut, and given whole in a tooltip. */
export const LongNames: Story = { args: { runs: longNameRuns(now) } };

/** No runs. */
export const Empty: Story = { args: { runs: [] } };

/** A phone 320px wide: a card to a row, and the open tree under its card, scrolling sideways in its own box. */
export const Phone320: Story = {
    args: { defaultOpenId: 'release-notes' },
    decorators: [
        (Story) => (
            <div className="w-[320px] max-w-full">
                <Story />
            </div>
        ),
    ],
};

/** A phone 375px wide. */
export const Phone375: Story = {
    args: { defaultOpenId: 'docs-rebuild' },
    decorators: [
        (Story) => (
            <div className="w-[375px] max-w-full">
                <Story />
            </div>
        ),
    ],
};

/** A desktop 1,280px wide: four cards to a row, the open tree taking the row under its card's, and the cards after it filling that row. */
export const Desktop1280: Story = {
    args: { defaultOpenId: 'nightly-import' },
    decorators: [
        (Story) => (
            <div className="w-[1280px] max-w-full">
                <Story />
            </div>
        ),
    ],
};

/** Dark mode, from theme.css's tokens. */
export const Dark: Story = {
    args: { defaultOpenId: 'release-notes' },
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: [
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
};

/** Moves the import on every few seconds, from running to needing a person and back, so a screen reader hears it. */
function StatusChanging(args: RunFleetProps) {
    const [waiting, setWaiting] = useState(false);

    useEffect(() => {
        const timer = setInterval(() => setWaiting((current) => !current), 4_000);

        return () => clearInterval(timer);
    }, []);

    const runs: RunNode[] = args.runs.map((run) =>
        run.id === 'nightly-import' && waiting ? { ...run, status: 'needs-person', activity: 'Asking which source wins' } : run,
    );

    return <RunFleet {...args} runs={runs} />;
}

/** A run's status changing: its card and the bar follow, and a screen reader hears it, gathered over a second. */
export const StatusChanges: Story = {
    render: (args) => <StatusChanging {...args} />,
};
