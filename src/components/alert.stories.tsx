import type { Meta, StoryObj } from '@storybook/react-vite';
import { AlertCircle, Info } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from './alert';

const meta = {
    title: 'UI/Alert',
    component: Alert,
    argTypes: {
        variant: {
            control: 'select',
            options: ['default', 'destructive'],
        },
    },
    render: (args) => (
        <Alert {...args}>
            {args.variant === 'destructive' ? <AlertCircle /> : <Info />}
            <AlertTitle>Heads up!</AlertTitle>
            <AlertDescription>You can add components to your app using the CLI.</AlertDescription>
        </Alert>
    ),
} satisfies Meta<typeof Alert>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Destructive: Story = { args: { variant: 'destructive' } };

export const TitleOnly: Story = {
    render: (args) => (
        <Alert {...args}>
            <Info />
            <AlertTitle>Your changes have been saved.</AlertTitle>
        </Alert>
    ),
};
