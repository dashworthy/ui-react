import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { SAMPLE_PEOPLE } from '../sample-people';
import { Badge } from './badge';
import { Button } from './button';
import { RecordHeader } from './record-header';

const LATEST = `Worker · version 4, saved by ${SAMPLE_PEOPLE[0]} on Dec 24, 2026`;

const meta = {
    title: 'UI/RecordHeader',
    component: RecordHeader,
    args: {
        title: 'coder',
        description: LATEST,
        actions: <Button variant="outline">Retire</Button>,
    },
} satisfies Meta<typeof RecordHeader>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The name as the page's heading, its latest version below, and its actions at the right. */
export const Active: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(
            canvas.getByRole('heading', { level: 1, name: 'coder' }),
        ).toBeVisible();
        await expect(
            canvas.getByText(LATEST),
        ).toBeVisible();
        await expect(
            canvas.getByRole('button', { name: 'Retire' }),
        ).toBeVisible();
    },
};

/** A retired record: Retired beside its name. */
export const WithBadge: Story = {
    args: {
        badge: <Badge variant="secondary">Retired</Badge>,
        actions: <Button variant="outline">Restore</Button>,
    },
    play: async ({ canvasElement }) => {
        await expect(within(canvasElement).getByText('Retired')).toBeVisible();
    },
};
