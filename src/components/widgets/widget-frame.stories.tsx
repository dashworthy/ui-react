import type { Meta, StoryObj } from '@storybook/react-vite';

import { WidgetFrame } from './widget-frame';

const meta = {
    title: 'Widgets/WidgetFrame',
    component: WidgetFrame,
    parameters: { layout: 'padded' },
    args: {
        title: 'New signups',
        height: 'short',
        children: <p className="text-sm text-muted-foreground">Widget body goes here.</p>,
    },
    argTypes: {
        height: { control: 'select', options: ['xs', 'short', 'medium', 'tall', 'xl', 'auto'] },
        status: { control: 'select', options: ['ready', 'loading', 'failed', 'locked'] },
    },
    decorators: [
        (Story) => (
            <div className="w-[420px]">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof WidgetFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const Loading: Story = { args: { status: 'loading' } };

export const Failed: Story = { args: { status: 'failed' } };

/** The endpoint wants a fresh password confirmation; the host has a confirm page. */
export const Locked: Story = {
    args: { status: 'locked' },
    parameters: { adapter: { confirmAvailable: true } },
};

export const LongTitle: Story = {
    args: { title: 'Monthly recurring revenue by plan, region and billing interval' },
};
