import type { Meta, StoryObj } from '@storybook/react-vite';
import { Home, LayoutDashboard, Settings, Users } from 'lucide-react';

import {
    Sidebar,
    SidebarContent,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarInset,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSkeleton,
    SidebarProvider,
    SidebarTrigger,
} from './sidebar';

const items = [
    { title: 'Home', icon: Home, active: true },
    { title: 'Dashboards', icon: LayoutDashboard, badge: '3' },
    { title: 'Members', icon: Users },
    { title: 'Settings', icon: Settings },
];

const meta = {
    title: 'UI/Sidebar',
    component: Sidebar,
    parameters: { layout: 'fullscreen' },
    args: { collapsible: 'icon' },
    argTypes: {
        variant: {
            control: 'select',
            options: ['sidebar', 'floating', 'inset'],
        },
        side: {
            control: 'select',
            options: ['left', 'right'],
        },
    },
    render: (args) => (
        <SidebarProvider>
            <Sidebar {...args}>
                <SidebarHeader>
                    <span className="px-2 text-sm font-semibold">Dashworthy</span>
                </SidebarHeader>
                <SidebarContent>
                    <SidebarGroup>
                        <SidebarGroupLabel>Platform</SidebarGroupLabel>
                        <SidebarGroupContent>
                            <SidebarMenu>
                                {items.map((item) => (
                                    <SidebarMenuItem key={item.title}>
                                        <SidebarMenuButton isActive={item.active} tooltip={item.title}>
                                            <item.icon />
                                            <span>{item.title}</span>
                                        </SidebarMenuButton>
                                        {item.badge && <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>}
                                    </SidebarMenuItem>
                                ))}
                            </SidebarMenu>
                        </SidebarGroupContent>
                    </SidebarGroup>
                </SidebarContent>
            </Sidebar>
            <SidebarInset>
                <header className="flex h-12 items-center gap-2 border-b px-4">
                    <SidebarTrigger />
                    <span className="text-sm">Home</span>
                </header>
                <div className="p-4 text-sm">Page content</div>
            </SidebarInset>
        </SidebarProvider>
    ),
} satisfies Meta<typeof Sidebar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Floating: Story = { args: { variant: 'floating' } };

export const Inset: Story = { args: { variant: 'inset' } };

export const Loading: Story = {
    render: (args) => (
        <SidebarProvider>
            <Sidebar {...args}>
                <SidebarContent>
                    <SidebarMenu>
                        {[1, 2, 3].map((index) => (
                            <SidebarMenuItem key={index}>
                                <SidebarMenuSkeleton showIcon />
                            </SidebarMenuItem>
                        ))}
                    </SidebarMenu>
                </SidebarContent>
            </Sidebar>
            <SidebarInset />
        </SidebarProvider>
    ),
};
