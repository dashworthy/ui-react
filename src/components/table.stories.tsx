import type { Meta, StoryObj } from '@storybook/react-vite';

import { SAMPLE_PEOPLE } from '../sample-people';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';

const rows = [
    { name: SAMPLE_PEOPLE[0], role: 'Owner', status: 'Active' },
    { name: SAMPLE_PEOPLE[1], role: 'Admin', status: 'Active' },
    { name: SAMPLE_PEOPLE[2], role: 'Member', status: 'Invited' },
];

const meta = {
    title: 'UI/Table',
    component: Table,
} satisfies Meta<typeof Table>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: (args) => (
        <Table {...args}>
            <TableHeader>
                <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((row) => (
                    <TableRow key={row.name}>
                        <TableCell>{row.name}</TableCell>
                        <TableCell>{row.role}</TableCell>
                        <TableCell>{row.status}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    ),
};

export const Empty: Story = {
    render: (args) => (
        <Table {...args}>
            <TableHeader>
                <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Role</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                <TableRow>
                    <TableCell colSpan={2} className="text-muted-foreground text-center">
                        No results.
                    </TableCell>
                </TableRow>
            </TableBody>
        </Table>
    ),
};
