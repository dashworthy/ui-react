import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './card';

const meta = {
    title: 'UI/Card',
    component: Card,
    args: { className: 'w-[350px]' },
} satisfies Meta<typeof Card>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: (args) => (
        <Card {...args}>
            <CardHeader>
                <CardTitle>Create project</CardTitle>
                <CardDescription>Deploy your new project in one click.</CardDescription>
            </CardHeader>
            <CardContent>
                <p className="text-sm">Projects are private by default.</p>
            </CardContent>
            <CardFooter className="justify-between">
                <Button variant="outline">Cancel</Button>
                <Button>Deploy</Button>
            </CardFooter>
        </Card>
    ),
};

export const HeaderOnly: Story = {
    render: (args) => (
        <Card {...args}>
            <CardHeader>
                <CardTitle>Notifications</CardTitle>
                <CardDescription>You have no unread messages.</CardDescription>
            </CardHeader>
        </Card>
    ),
};
