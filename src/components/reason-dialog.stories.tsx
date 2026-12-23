import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { Button } from './button';
import { ReasonDialog } from './reason-dialog';

const meta = {
    title: 'UI/ReasonDialog',
    component: ReasonDialog,
    args: {
        defaultOpen: true,
        title: 'Publish version 5',
        description: 'Version 5 replaces version 3 as the published version.',
        confirmLabel: 'Publish version 5',
        onConfirm: fn(() => new Promise<void>((done) => setTimeout(done, 600))),
    },
} satisfies Meta<typeof ReasonDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Publish: Story = {};

export const RollBack: Story = {
    args: {
        title: 'Roll back to version 3',
        description: 'Version 3 replaces version 4 as the published version.',
        confirmLabel: 'Roll back to version 3',
        variant: 'destructive',
    },
};

export const FromATrigger: Story = {
    args: { defaultOpen: false, trigger: <Button variant="outline">Publish</Button> },
};

export const WithLimits: Story = {
    args: { minLength: 10, maxLength: 280, placeholder: 'What changed, and why publish it now?' },
};

/** As an Inertia host does: a refused send fills the errors bag, whose message shows in place of the dialog's own. */
export const HostError: Story = {
    render: (args) => {
        const [error, setError] = useState<string | null>(null);

        return (
            <ReasonDialog
                {...args}
                error={error}
                onConfirm={() => {
                    setError('The reason must be at least 20 characters.');

                    return Promise.reject({ status: 422 });
                }}
            />
        );
    },
    play: async () => {
        const dialog = within(await within(document.body).findByRole('dialog'));

        await userEvent.type(dialog.getByRole('textbox', { name: 'Reason' }), 'Too short');
        await userEvent.click(dialog.getByRole('button', { name: 'Publish version 5' }));
        await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('at least 20 characters'));
    },
};

const LONG_REASON = Array.from(
    { length: 60 },
    (_, index) => `Line ${index + 1} of a reason pasted from the incident notes.`,
).join('\n');

/** Sixty pasted lines: the field stops growing and scrolls, and the title and buttons stay on screen. */
export const LongReason: Story = {
    play: async () => {
        const dialog = within(await within(document.body).findByRole('dialog'));
        const field = dialog.getByRole('textbox', { name: 'Reason' });

        await userEvent.click(field);
        await userEvent.paste(LONG_REASON);
        await expect(field).toHaveValue(LONG_REASON);
    },
};

export const EmptyReason: Story = {
    play: async () => {
        // The dialog opens into a portal, which a browser mounts after the story renders.
        const dialog = within(await within(document.body).findByRole('dialog'));

        await userEvent.click(dialog.getByRole('button', { name: 'Publish version 5' }));
        await expect(dialog.getByRole('alert')).toHaveTextContent('Give a reason.');
    },
};

export const Working: Story = {
    args: { onConfirm: fn(() => new Promise<void>(() => {})) },
    play: async () => {
        // The dialog opens into a portal, which a browser mounts after the story renders.
        const dialog = within(await within(document.body).findByRole('dialog'));

        await userEvent.type(dialog.getByRole('textbox', { name: 'Reason' }), 'Fixes the summary prompt');
        await userEvent.click(dialog.getByRole('button', { name: 'Publish version 5' }));
        await expect(dialog.getByRole('button', { name: 'Publish version 5' })).toBeDisabled();
    },
};

export const Refused: Story = {
    args: { onConfirm: fn(() => Promise.reject(new Error('Someone published version 6 first. Reload to see it.'))) },
    play: async () => {
        // The dialog opens into a portal, which a browser mounts after the story renders.
        const dialog = within(await within(document.body).findByRole('dialog'));

        await userEvent.type(dialog.getByRole('textbox', { name: 'Reason' }), 'Fixes the summary prompt');
        await userEvent.click(dialog.getByRole('button', { name: 'Publish version 5' }));
        await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('Someone published version 6 first.'));
    },
};
