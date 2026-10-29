import type { Meta, StoryObj } from '@storybook/react-vite';

import { Calendar } from './calendar';

const meta = {
    title: 'UI/Calendar',
    component: Calendar,
    args: { defaultMonth: new Date(2026, 0, 1) },
} satisfies Meta<typeof Calendar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Single: Story = { args: { mode: 'single', selected: new Date(2026, 0, 14) } };

export const Range: Story = {
    args: { mode: 'range', selected: { from: new Date(2026, 0, 5), to: new Date(2026, 0, 12) } },
};

export const DropdownCaption: Story = { args: { captionLayout: 'dropdown' } };

export const Disabled: Story = { args: { disabled: { before: new Date(2026, 0, 10) } } };
