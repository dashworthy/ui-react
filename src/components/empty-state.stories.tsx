import type { Meta, StoryObj } from '@storybook/react-vite';
import { Bot, Cpu, Plus } from 'lucide-react';
import { expect, fn, userEvent, within } from 'storybook/test';

import { Button } from './button';
import { EmptyState } from './empty-state';

const add = fn().mockName('add');

const meta = {
    title: 'UI/EmptyState',
    component: EmptyState,
    args: {
        icon: Bot,
        title: 'No active workers',
        description:
            'A worker is the model, tools and instructions an agent stage runs with. Add worker, above, adds one.',
        testId: 'workers-empty',
    },
} satisfies Meta<typeof EmptyState>;

export default meta;

type Story = StoryObj<typeof meta>;

/** What the list holds and who adds to it, naming the page's Add button. */
export const NamesItsButton: Story = {
    play: async ({ canvasElement }) => {
        const empty = within(canvasElement).getByTestId('workers-empty');

        await expect(
            within(empty).getByText('No active workers'),
        ).toBeVisible();
        await expect(within(empty).queryByRole('button')).toBeNull();
    },
};

/** With its own action, as the Models page's Add model for an admin. */
export const WithAction: Story = {
    args: {
        icon: Cpu,
        title: 'No approved models',
        description:
            "A worker names an approved model, or none for Loom's default. Add model adds one, approved.",
        testId: 'models-empty',
        action: (
            <Button onClick={add}>
                <Plus />
                Add model
            </Button>
        ),
    },
    play: async ({ canvasElement }) => {
        await userEvent.click(
            within(canvasElement).getByRole('button', { name: 'Add model' }),
        );

        await expect(add).toHaveBeenCalledOnce();
    },
};

/** With no test id, the slot carries none. */
export const WithoutTestId: Story = {
    args: { testId: undefined },
    play: async ({ canvasElement }) => {
        await expect(within(canvasElement).getByText('No active workers')).toBeVisible();
        await expect(canvasElement.querySelector('[data-testid]')).toBeNull();
    },
};
