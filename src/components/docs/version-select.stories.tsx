import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';

import { docsPage, docsStoryParameters } from './docs-story';
import { VersionSelect } from './version-select';

const meta = {
    title: 'Docs/VersionSelect',
    component: VersionSelect,
    // The sidebar's width on a docs page, inside the page.
    decorators: [
        (Story) => (
            <div className="w-[186px]">
                <Story />
            </div>
        ),
        docsPage,
    ],
    parameters: docsStoryParameters,
    args: {
        version: '0.x',
        versions: [{ id: '0.x', label: '0.x', latest: true, url: '/docs/0.x/getting-started' }],
    },
} satisfies Meta<typeof VersionSelect>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Loom's docs today: one version, the latest. */
export const OneVersion: Story = {};

/** Reading 0.x after 1.x came out: the list marks 1.x as the latest. */
export const SeveralVersions: Story = {
    args: {
        version: '0.x',
        versions: [
            { id: '1.x', label: '1.x', latest: true, url: '/docs/1.x/gates' },
            { id: '0.x', label: '0.x', latest: false, url: '/docs/0.x/gates' },
        ],
    },
    play: async ({ canvasElement }) => {
        await userEvent.click(within(canvasElement).getByRole('combobox', { name: 'Docs version' }));
    },
};
