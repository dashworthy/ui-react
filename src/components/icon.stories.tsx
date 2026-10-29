import type { Meta, StoryObj } from '@storybook/react-vite';
import { Bell, Home, Settings } from 'lucide-react';

import { Icon } from './icon';

const meta = {
    title: 'UI/Icon',
    component: Icon,
    args: { iconNode: Home, className: 'size-6' },
} satisfies Meta<typeof Icon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Bells: Story = { args: { iconNode: Bell } };

export const Large: Story = { args: { iconNode: Settings, className: 'size-12' } };

export const Empty: Story = { args: { iconNode: undefined } };
