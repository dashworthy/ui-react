import type { Meta, StoryObj } from '@storybook/react-vite';
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';

import { ToggleGroup, ToggleGroupItem } from './toggle-group';

const meta = {
    title: 'UI/ToggleGroup',
    component: ToggleGroup,
    args: { type: 'single', defaultValue: 'left' },
    render: (args) => (
        <ToggleGroup {...args}>
            <ToggleGroupItem value="left" aria-label="Align left">
                <AlignLeft />
            </ToggleGroupItem>
            <ToggleGroupItem value="center" aria-label="Align center">
                <AlignCenter />
            </ToggleGroupItem>
            <ToggleGroupItem value="right" aria-label="Align right">
                <AlignRight />
            </ToggleGroupItem>
        </ToggleGroup>
    ),
} satisfies Meta<typeof ToggleGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Outline: Story = { args: { variant: 'outline' } };

export const Small: Story = { args: { size: 'sm', variant: 'outline' } };

export const Large: Story = { args: { size: 'lg', variant: 'outline' } };

export const Disabled: Story = { args: { disabled: true } };
