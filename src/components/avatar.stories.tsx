import type { Meta, StoryObj } from '@storybook/react-vite';

import { Avatar, AvatarFallback, AvatarImage } from './avatar';
import sampleAvatar from './sample-avatar.svg';

const meta = {
    title: 'UI/Avatar',
    component: Avatar,
} satisfies Meta<typeof Avatar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithImage: Story = {
    render: (args) => (
        <Avatar {...args}>
            <AvatarImage src={sampleAvatar} alt="Sample User" />
            <AvatarFallback>SU</AvatarFallback>
        </Avatar>
    ),
};

export const Fallback: Story = {
    render: (args) => (
        <Avatar {...args}>
            <AvatarFallback>SU</AvatarFallback>
        </Avatar>
    ),
};

export const Large: Story = {
    args: { className: 'size-16' },
    render: (args) => (
        <Avatar {...args}>
            <AvatarFallback>SU</AvatarFallback>
        </Avatar>
    ),
};
