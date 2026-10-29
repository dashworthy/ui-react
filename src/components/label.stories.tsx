import type { Meta, StoryObj } from '@storybook/react-vite';

import { Label } from './label';

const meta = {
    title: 'UI/Label',
    component: Label,
    args: { children: 'Email address' },
} satisfies Meta<typeof Label>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithInput: Story = {
    render: (args) => (
        <div className="grid gap-2">
            <Label {...args} htmlFor="email" />
            <input id="email" className="rounded-md border px-3 py-1 text-sm" placeholder="you@example.com" />
        </div>
    ),
};

export const DisabledPeer: Story = {
    render: (args) => (
        <div className="group grid gap-2" data-disabled="true">
            <Label {...args} htmlFor="disabled-email" />
            <input id="disabled-email" disabled className="peer rounded-md border px-3 py-1 text-sm" placeholder="Disabled" />
        </div>
    ),
};
