import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button';
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from './sheet';

type Side = 'top' | 'right' | 'bottom' | 'left';

function renderSheet(side: Side) {
    return (args: React.ComponentProps<typeof Sheet>) => (
        <Sheet {...args}>
            <SheetTrigger asChild>
                <Button variant="outline">Open sheet</Button>
            </SheetTrigger>
            <SheetContent side={side}>
                <SheetHeader>
                    <SheetTitle>Edit widget</SheetTitle>
                    <SheetDescription>Change the widget settings and save.</SheetDescription>
                </SheetHeader>
                <SheetFooter>
                    <Button>Save</Button>
                    <SheetClose asChild>
                        <Button variant="outline">Cancel</Button>
                    </SheetClose>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    );
}

const meta = {
    title: 'UI/Sheet',
    component: Sheet,
    args: { defaultOpen: true },
} satisfies Meta<typeof Sheet>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Right: Story = { render: renderSheet('right') };

export const Left: Story = { render: renderSheet('left') };

export const Top: Story = { render: renderSheet('top') };

export const Bottom: Story = { render: renderSheet('bottom') };
