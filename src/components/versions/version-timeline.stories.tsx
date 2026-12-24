import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { SAMPLE_PEOPLE } from '../../sample-people';
import { VersionTimeline } from './version-timeline';
import type { VersionTimelineItem, VersionTimelineLabels } from './version-timeline';

/** A worker's four versions, newest first, as a host gives them. */
const coder: VersionTimelineItem[] = [
    {
        number: 4,
        title: 'Version 4',
        byline: `${SAMPLE_PEOPLE[0]} · 2 hours ago · Dec 24, 2026, 9:40 AM`,
        reason: 'A summary at the end, for the reviewer',
        changes: { added: 1, removed: 0 },
    },
    {
        number: 3,
        title: 'Version 3',
        byline: `${SAMPLE_PEOPLE[1]} · yesterday · Dec 23, 2026, 3:05 PM`,
        reason: 'Run the suite, and say why in each commit',
        changes: { added: 2, removed: 1 },
    },
    {
        number: 2,
        title: 'Version 2',
        byline: `${SAMPLE_PEOPLE[0]} · 2 days ago · Dec 22, 2026, 4:12 PM`,
        reason: 'Tests first, and opus for longer changes',
        changes: { added: 2, removed: 1 },
    },
    {
        number: 1,
        title: 'Version 1',
        byline: 'a deleted user · last week · Dec 12, 2026, 11:03 AM',
        reason: 'First cut',
        changes: { added: 7, removed: 0 },
    },
];

/** The timeline's words in French, as an app in another language gives them. */
const FRENCH: VersionTimelineLabels = {
    from: 'De',
    to: 'À',
    changes: (added, removed) => `${added} ajoutées, ${removed} supprimées`,
    loadMore: 'Charger plus de versions',
    loadFailed: 'Les versions plus anciennes ne se sont pas chargées. Réessayez.',
};

const meta = {
    title: 'Versions/VersionTimeline',
    component: VersionTimeline,
    args: { items: coder, from: 3, to: 4, onPick: fn(), className: 'w-[36rem] max-w-full' },
    parameters: { layout: 'padded' },
} satisfies Meta<typeof VersionTimeline>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The row of the version `title`. */
function rowOf(canvas: HTMLElement, title: string): HTMLElement {
    return within(canvas).getByRole('button', {
        name: new RegExp(`^${title}`),
    });
}

/**
 * The latest change: version 4 is pressed and tagged To, version 3 tagged From, each with its lines added and removed,
 * who saved it, when and why. Pressing version 2 picks it.
 */
export const LatestChange: Story = {
    play: async ({ canvasElement, args }) => {
        const four = rowOf(canvasElement, 'Version 4');
        const three = rowOf(canvasElement, 'Version 3');

        await expect(four).toHaveAttribute('aria-pressed', 'true');
        await expect(three).toHaveAttribute('aria-pressed', 'false');
        await expect(within(four).getByText('To')).toBeVisible();
        await expect(within(three).getByText('From')).toBeVisible();
        await expect(four).toHaveTextContent('1 added, 0 removed');
        await expect(
            within(four).getByText(
                `${SAMPLE_PEOPLE[0]} · 2 hours ago · Dec 24, 2026, 9:40 AM`,
            ),
        ).toBeVisible();
        await expect(
            within(four).getByText('A summary at the end, for the reviewer'),
        ).toBeVisible();
        await expect(
            within(canvasElement).queryByRole('button', {
                name: 'Load more versions',
            }),
        ).toBeNull();

        await userEvent.click(rowOf(canvasElement, 'Version 2'));

        await expect(args.onPick).toHaveBeenCalledWith(2);
    },
};

/** From version 1 to version 4: the versions between are filled on the rail, and version 1's dot is ringed. */
export const AcrossVersions: Story = {
    args: { from: 1, to: 4 },
    play: async ({ canvasElement }) => {
        const rails = [...canvasElement.querySelectorAll('[data-rail]')].map(
            (dot) => dot.getAttribute('data-rail'),
        );

        await expect(rails).toEqual(['between', 'between', 'between', 'from']);
    },
};

/** Compared backwards, from version 4 to version 2: the same versions are filled, and version 2 is pressed. */
export const Backwards: Story = {
    args: { from: 4, to: 2 },
    play: async ({ canvasElement }) => {
        const rails = [...canvasElement.querySelectorAll('[data-rail]')].map(
            (dot) => dot.getAttribute('data-rail'),
        );

        await expect(rails).toEqual([
            'between',
            'between',
            'outside',
            'outside',
        ]);
        await expect(rowOf(canvasElement, 'Version 2')).toHaveAttribute(
            'aria-pressed',
            'true',
        );
    },
};

/** A record with one version: compared from no version, it is tagged To alone. */
export const OneVersion: Story = {
    args: { items: coder.slice(3), from: 0, to: 1 },
    play: async ({ canvasElement }) => {
        const one = rowOf(canvasElement, 'Version 1');

        await expect(one).toHaveAttribute('aria-pressed', 'true');
        await expect(within(one).queryByText('From')).toBeNull();
        await expect(one).toHaveTextContent('7 added, 0 removed');
    },
};

/**
 * The first two versions of four, with the rest to load as a host would: Load more brings them and focuses version 2.
 */
function Loading({ load, labels }: { load: (more: () => void) => Promise<void>; labels?: Partial<VersionTimelineLabels> }) {
    const [items, setItems] = useState(coder.slice(0, 2));

    return (
        <VersionTimeline
            items={items}
            from={3}
            to={4}
            onPick={fn()}
            labels={labels}
            hasMore={items.length < coder.length}
            onLoadMore={() =>
                load(() => {
                    setItems(coder);
                })
            }
        />
    );
}

/** Load more brings the older versions, moves focus to the first of them, and goes once none are left. */
export const LoadMore: Story = {
    render: () => (
        <Loading
            load={(more) => {
                more();

                return Promise.resolve();
            }}
        />
    ),
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.queryByText('Version 1')).toBeNull();

        await userEvent.click(
            canvas.getByRole('button', { name: 'Load more versions' }),
        );

        await waitFor(() =>
            expect(rowOf(canvasElement, 'Version 2')).toHaveFocus(),
        );
        await expect(
            canvas.queryByRole('button', { name: 'Load more versions' }),
        ).toBeNull();
    },
};

/** While the older versions load, Load more shows its spinner and cannot be pressed again. */
export const LoadingMore: Story = {
    render: () => <Loading load={() => new Promise(() => undefined)} />,
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(
            canvas.getByRole('button', { name: 'Load more versions' }),
        );

        await expect(
            canvas.getByRole('button', { name: /Load more versions/ }),
        ).toBeDisabled();
    },
};

/** The older versions don't load: the timeline says so, and Load more can be pressed again. */
export const LoadFailed: Story = {
    render: () => <Loading load={() => Promise.reject(new Error('Offline'))} />,
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(
            canvas.getByRole('button', { name: 'Load more versions' }),
        );

        await expect(await canvas.findByRole('alert')).toHaveTextContent(
            "The older versions didn't load. Try again.",
        );
        await expect(
            canvas.getByRole('button', { name: 'Load more versions' }),
        ).toBeEnabled();
    },
};

/** Every word in French: the tags, what a screen reader hears for the changes, Load more and its failure. */
export const InFrench: Story = {
    render: () => <Loading labels={FRENCH} load={() => Promise.reject(new Error('Offline'))} />,
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const four = rowOf(canvasElement, 'Version 4');

        await expect(within(four).getByText('À')).toBeVisible();
        await expect(within(rowOf(canvasElement, 'Version 3')).getByText('De')).toBeVisible();
        await expect(four).toHaveTextContent('1 ajoutées, 0 supprimées');

        await userEvent.click(canvas.getByRole('button', { name: 'Charger plus de versions' }));

        await expect(await canvas.findByRole('alert')).toHaveTextContent('Les versions plus anciennes ne se sont pas chargées. Réessayez.');
    },
};
