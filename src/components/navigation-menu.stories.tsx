import type { Meta, StoryObj } from '@storybook/react-vite';

import {
    NavigationMenu,
    NavigationMenuContent,
    NavigationMenuItem,
    NavigationMenuLink,
    NavigationMenuList,
    NavigationMenuTrigger,
    navigationMenuTriggerStyle,
} from './navigation-menu';

const meta = {
    title: 'UI/NavigationMenu',
    component: NavigationMenu,
    parameters: { layout: 'padded' },
} satisfies Meta<typeof NavigationMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: (args) => (
        <NavigationMenu {...args}>
            <NavigationMenuList>
                <NavigationMenuItem>
                    <NavigationMenuTrigger>Reports</NavigationMenuTrigger>
                    <NavigationMenuContent>
                        <ul className="grid w-64 gap-1 p-2">
                            <li>
                                <NavigationMenuLink href="#">Sales</NavigationMenuLink>
                            </li>
                            <li>
                                <NavigationMenuLink href="#">Inventory</NavigationMenuLink>
                            </li>
                        </ul>
                    </NavigationMenuContent>
                </NavigationMenuItem>
                <NavigationMenuItem>
                    <NavigationMenuLink href="#" className={navigationMenuTriggerStyle()}>
                        Dashboards
                    </NavigationMenuLink>
                </NavigationMenuItem>
            </NavigationMenuList>
        </NavigationMenu>
    ),
};

export const Open: Story = {
    render: (args) => (
        <NavigationMenu {...args} defaultValue="reports">
            <NavigationMenuList>
                <NavigationMenuItem value="reports">
                    <NavigationMenuTrigger>Reports</NavigationMenuTrigger>
                    <NavigationMenuContent>
                        <ul className="grid w-64 gap-1 p-2">
                            <li>
                                <NavigationMenuLink href="#">Sales</NavigationMenuLink>
                            </li>
                            <li>
                                <NavigationMenuLink href="#">Inventory</NavigationMenuLink>
                            </li>
                        </ul>
                    </NavigationMenuContent>
                </NavigationMenuItem>
            </NavigationMenuList>
        </NavigationMenu>
    ),
};

export const LinksOnly: Story = {
    render: (args) => (
        <NavigationMenu {...args} viewport={false}>
            <NavigationMenuList>
                {['Home', 'Dashboards', 'Settings'].map((label) => (
                    <NavigationMenuItem key={label}>
                        <NavigationMenuLink href="#" className={navigationMenuTriggerStyle()}>
                            {label}
                        </NavigationMenuLink>
                    </NavigationMenuItem>
                ))}
            </NavigationMenuList>
        </NavigationMenu>
    ),
};
