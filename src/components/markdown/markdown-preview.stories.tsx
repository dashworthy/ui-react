import type { Meta, StoryObj } from '@storybook/react-vite';

import { BROKEN_DIAGRAM, CODE_AND_TABLE, DIAGRAM, INSTRUCTIONS, InShadowRoot } from './markdown-fixtures';
import { MarkdownPreview } from './markdown-preview';

const meta = {
    title: 'Markdown/MarkdownPreview',
    component: MarkdownPreview,
    parameters: { layout: 'padded' },
    args: { markdown: `${INSTRUCTIONS}\n${DIAGRAM}\n${CODE_AND_TABLE}`, 'aria-label': 'Worker instructions, version 4' },
    decorators: [
        (Story) => (
            <div className="w-[44rem] max-w-full">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof MarkdownPreview>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A saved version, read-only: headings, lists, a task list, a diagram, a table and coloured code. */
export const SavedVersion: Story = {};

/** A diagram mermaid cannot read: why, in its place, with its source. */
export const InvalidDiagram: Story = { args: { markdown: BROKEN_DIAGRAM } };

/** The dark theme. */
export const Dark: Story = {
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: [
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
};

/** Inside a shadow root whose host is dark: the diagram's SVG and its style draw there. */
export const InAShadowRoot: Story = {
    args: { markdown: `${DIAGRAM}\n${CODE_AND_TABLE}` },
    render: (args) => (
        <InShadowRoot dark>
            <MarkdownPreview {...args} />
        </InShadowRoot>
    ),
};
