import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { HintedInput } from './hinted-input';

const meta = {
    title: 'UI/HintedInput',
    component: HintedInput,
    args: {
        id: 'name',
        label: 'Name',
        hint: 'Unique among workers. A prompt may have the same name.',
        value: '',
        onChange: fn(),
    },
} satisfies Meta<typeof HintedInput>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Named by its label and described by its hint; typing tells the host each value. */
export const Empty: Story = {
    play: async ({ canvasElement, args }) => {
        const input = within(canvasElement).getByLabelText('Name');

        await expect(input).toHaveAccessibleDescription(
            'Unique among workers. A prompt may have the same name.',
        );

        await userEvent.type(input, 'c');

        await expect(args.onChange).toHaveBeenCalledWith('c');
    },
};

/** Refused: marked invalid, with the error below. */
export const Refused: Story = {
    args: { value: 'coder', error: 'The name has already been taken.' },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getByLabelText('Name')).toHaveAttribute(
            'aria-invalid',
            'true',
        );
        await expect(
            canvas.getByText('The name has already been taken.'),
        ).toBeVisible();
    },
};

/** Busy: it waits, and holds at most `maxLength` characters. */
export const Busy: Story = {
    args: { value: 'First cut', disabled: true, maxLength: 1000 },
    play: async ({ canvasElement }) => {
        const input = within(canvasElement).getByLabelText('Name');

        await expect(input).toBeDisabled();
        await expect(input).toHaveAttribute('maxlength', '1000');
    },
};
