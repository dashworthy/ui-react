import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

const meta = {
    title: 'UI/Popover',
    component: Popover,
    args: { defaultOpen: true },
} satisfies Meta<typeof Popover>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: (args) => (
        <Popover {...args}>
            <PopoverTrigger asChild>
                <Button variant="outline">Open popover</Button>
            </PopoverTrigger>
            <PopoverContent>
                <p className="text-sm font-medium">Dimensions</p>
                <p className="text-muted-foreground text-sm">Set the width and height of the widget.</p>
            </PopoverContent>
        </Popover>
    ),
};

export const AlignStart: Story = {
    render: (args) => (
        <Popover {...args}>
            <PopoverTrigger asChild>
                <Button variant="outline">Aligned start</Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-48">
                <p className="text-sm">Short content.</p>
            </PopoverContent>
        </Popover>
    ),
};

export const Closed: Story = {
    args: { defaultOpen: false },
    render: Default.render,
};
