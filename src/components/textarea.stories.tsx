import type { Meta, StoryObj } from '@storybook/react-vite';

import { Label } from './label';
import { Textarea } from './textarea';

const meta = {
    title: 'UI/Textarea',
    component: Textarea,
    args: { placeholder: 'Say why…' },
    render: (args) => (
        <div className="grid w-80 gap-2">
            <Label htmlFor="story-textarea">Reason</Label>
            <Textarea id="story-textarea" {...args} />
        </div>
    ),
} satisfies Meta<typeof Textarea>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Filled: Story = {
    args: { defaultValue: 'Adds the security review gate.\nEvery change to the payments code now waits for it.' },
};

export const Invalid: Story = {
    args: { 'aria-invalid': true, defaultValue: '' },
};

export const Disabled: Story = {
    args: { disabled: true, defaultValue: 'Saved as version 4' },
};
