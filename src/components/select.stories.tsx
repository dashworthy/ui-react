import type { Meta, StoryObj } from '@storybook/react-vite';

import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from './select';

const meta = {
    title: 'UI/Select',
    component: Select,
    args: { defaultOpen: true, defaultValue: 'apple' },
    render: (args) => (
        <Select {...args}>
            <SelectTrigger className="w-48">
                <SelectValue placeholder="Pick a fruit" />
            </SelectTrigger>
            <SelectContent>
                <SelectGroup>
                    <SelectLabel>Fruit</SelectLabel>
                    <SelectItem value="apple">Apple</SelectItem>
                    <SelectItem value="banana">Banana</SelectItem>
                    <SelectItem value="cherry" disabled>
                        Cherry
                    </SelectItem>
                </SelectGroup>
                <SelectSeparator />
                <SelectGroup>
                    <SelectLabel>Vegetables</SelectLabel>
                    <SelectItem value="carrot">Carrot</SelectItem>
                </SelectGroup>
            </SelectContent>
        </Select>
    ),
} satisfies Meta<typeof Select>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {};

export const Closed: Story = { args: { defaultOpen: false } };

export const Placeholder: Story = { args: { defaultOpen: false, defaultValue: undefined } };

export const Disabled: Story = { args: { defaultOpen: false, disabled: true } };
