import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { flowProblems, longProblems, manyProblems, unbrokenNameProblems, unknownPathProblems, warnings } from './problem-fixtures';
import { ProblemsList } from './problems-list';

const meta = {
    title: 'Problems/ProblemsList',
    component: ProblemsList,
    parameters: { layout: 'padded' },
    args: { problems: flowProblems, onSelect: fn(), wholeLabel: 'Whole flow' },
    decorators: [
        (Story) => (
            <div className="w-[420px] max-w-full">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof ProblemsList>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A flow refused for each of Mill's reasons: a field the schema rejects, a route to no stage, a stage no route reaches, a value no earlier stage records, and a taken name. */
export const FlowErrors: Story = {};

export const WithWarnings: Story = { args: { problems: [...flowProblems, ...warnings] } };

export const WarningsOnly: Story = { args: { problems: warnings } };

/** Paths the host's resolver does not know are kept, under the whole flow. */
export const UnknownPaths: Story = { args: { problems: unknownPathProblems } };

export const Many: Story = { args: { problems: manyProblems } };

export const LongMessages: Story = { args: { problems: longProblems } };

/** An element name with no place to break wraps inside the card. */
export const UnbrokenName: Story = { args: { problems: unbrokenNameProblems } };

/** Without `onSelect`, problems are text. */
export const NotSelectable: Story = { args: { onSelect: undefined } };

export const Folded: Story = { args: { defaultOpen: false } };

export const NotCollapsible: Story = { args: { collapsible: false } };

export const Empty: Story = { args: { problems: [] } };

/** With `empty="hidden"`, no problems shows nothing but the list's live region. */
export const EmptyHidden: Story = { args: { problems: [], empty: 'hidden' } };

export const Dark: Story = {
    args: { problems: [...flowProblems, ...warnings] },
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: [
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
};
