import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

const meta = {
    title: 'UI/Tooltip',
    component: Tooltip,
    args: { defaultOpen: true },
    decorators: [
        (Story) => (
            <div className="p-12">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof Tooltip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: (args) => (
        <Tooltip {...args}>
            <TooltipTrigger asChild>
                <Button variant="outline">Hover me</Button>
            </TooltipTrigger>
            <TooltipContent>Add to dashboard</TooltipContent>
        </Tooltip>
    ),
};

export const Bottom: Story = {
    render: (args) => (
        <Tooltip {...args}>
            <TooltipTrigger asChild>
                <Button variant="outline">Below</Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Shown underneath</TooltipContent>
        </Tooltip>
    ),
};

export const Closed: Story = { args: { defaultOpen: false }, render: Default.render };
