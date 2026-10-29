import type { Meta, StoryObj } from '@storybook/react-vite';

import { Input } from './input';

const meta = {
    title: 'UI/Input',
    component: Input,
    args: { placeholder: 'Email' },
} satisfies Meta<typeof Input>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithValue: Story = { args: { defaultValue: 'hello@example.com' } };

export const Password: Story = { args: { type: 'password', defaultValue: 'secret' } };

export const File: Story = { args: { type: 'file' } };

export const Invalid: Story = { args: { 'aria-invalid': true } };

export const Disabled: Story = { args: { disabled: true } };
