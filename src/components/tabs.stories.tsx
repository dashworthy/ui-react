import type { Meta, StoryObj } from '@storybook/react-vite';

import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

const meta = {
    title: 'UI/Tabs',
    component: Tabs,
    args: { defaultValue: 'account', className: 'w-[400px]' },
    render: (args) => (
        <Tabs {...args}>
            <TabsList>
                <TabsTrigger value="account">Account</TabsTrigger>
                <TabsTrigger value="password">Password</TabsTrigger>
                <TabsTrigger value="billing" disabled>
                    Billing
                </TabsTrigger>
            </TabsList>
            <TabsContent value="account" className="rounded-md border p-4 text-sm">
                Make changes to your account here.
            </TabsContent>
            <TabsContent value="password" className="rounded-md border p-4 text-sm">
                Change your password here.
            </TabsContent>
            <TabsContent value="billing" className="rounded-md border p-4 text-sm">
                Your plan and invoices.
            </TabsContent>
        </Tabs>
    ),
} satisfies Meta<typeof Tabs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const SecondTab: Story = { args: { defaultValue: 'password' } };

/** The line variant: no box, a rule under the chosen tab. */
export const Line: Story = {
    render: (args) => (
        <Tabs {...args}>
            <TabsList variant="line">
                <TabsTrigger value="account">Account</TabsTrigger>
                <TabsTrigger value="password">Password</TabsTrigger>
            </TabsList>
            <TabsContent value="account" className="p-4 text-sm">
                Make changes to your account here.
            </TabsContent>
            <TabsContent value="password" className="p-4 text-sm">
                Change your password here.
            </TabsContent>
        </Tabs>
    ),
};

export const Vertical: Story = { args: { orientation: 'vertical' } };
