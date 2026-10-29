import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronsUpDown } from 'lucide-react';

import { Button } from './button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';

const meta = {
    title: 'UI/Collapsible',
    component: Collapsible,
    args: { className: 'w-[300px] space-y-2' },
    render: (args) => (
        <Collapsible {...args}>
            <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">3 starred repositories</h4>
                <CollapsibleTrigger asChild>
                    <Button variant="ghost" size="icon">
                        <ChevronsUpDown />
                    </Button>
                </CollapsibleTrigger>
            </div>
            <div className="rounded-md border px-4 py-2 text-sm">radix-ui/primitives</div>
            <CollapsibleContent className="space-y-2">
                <div className="rounded-md border px-4 py-2 text-sm">radix-ui/colors</div>
                <div className="rounded-md border px-4 py-2 text-sm">stitches/react</div>
            </CollapsibleContent>
        </Collapsible>
    ),
} satisfies Meta<typeof Collapsible>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = { args: { defaultOpen: true } };

export const Disabled: Story = { args: { disabled: true } };
