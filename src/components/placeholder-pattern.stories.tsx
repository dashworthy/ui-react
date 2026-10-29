import type { Meta, StoryObj } from '@storybook/react-vite';

import { PlaceholderPattern } from './placeholder-pattern';

const meta = {
    title: 'UI/PlaceholderPattern',
    component: PlaceholderPattern,
    args: { className: 'size-64 stroke-neutral-900/20' },
} satisfies Meta<typeof PlaceholderPattern>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const InCard: Story = {
    render: (args) => (
        <div className="relative h-48 w-80 overflow-hidden rounded-xl border">
            <PlaceholderPattern {...args} className="absolute inset-0 size-full stroke-neutral-900/20" />
        </div>
    ),
};
