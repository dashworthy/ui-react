import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { OnThisPage } from './on-this-page';
import type { TocEntry } from './on-this-page';

/** The headings of Loom's "Flows and stages" page, with its h3s. */
const flowsAndStages: TocEntry[] = [
    { id: 'write-a-flow', title: 'Write a flow', level: 2 },
    { id: 'a-stage-has-one-of-four-types', title: 'A stage has one of four types', level: 2 },
    {
        id: 'a-route-to-end-inside-a-group-leaves-the-group-or-ends-the-run',
        title: 'A route to end inside a group leaves the group, or ends the run',
        level: 2,
    },
    { id: 'clean-up-when-the-run-leaves-a-group', title: 'Clean up when the run leaves a group', level: 2 },
    {
        id: 'the-step-runs-on-every-way-out-of-the-group',
        title: 'The step runs on every way out of the group',
        level: 3,
    },
    { id: 'the-step-changes-no-route-and-no-outcome', title: 'The step changes no route and no outcome', level: 3 },
    { id: 'end-the-run-from-inside-a-group', title: 'End the run from inside a group', level: 3 },
    { id: 'check-a-flow', title: 'Check a flow', level: 2 },
    { id: 'errors-fail-the-check-warnings-do-not', title: 'Errors fail the check, warnings do not', level: 3 },
    { id: 'loom-checks-more-than-the-format', title: 'Loom checks more than the format', level: 3 },
    { id: 'check-a-flow-in-your-editor-as-you-type', title: 'Check a flow in your editor as you type', level: 3 },
    { id: 'if-something-goes-wrong', title: 'If something goes wrong', level: 2 },
];

/** The headings of Loom's getting started tutorial: its five steps among its other sections. */
const gettingStarted: TocEntry[] = [
    { id: 'install-loom', title: 'Install Loom', level: 2 },
    { id: '1-write-the-flow', title: '1. Write the flow', level: 2, step: 1 },
    { id: '2-write-the-workers', title: '2. Write the workers', level: 2, step: 2 },
    { id: '3-check-the-flow', title: '3. Check the flow', level: 2, step: 3 },
    { id: '4-run-a-task', title: '4. Run a task', level: 2, step: 4 },
    { id: '5-approve-the-plan', title: '5. Approve the plan', level: 2, step: 5 },
    { id: 'commands-you-use-most', title: 'Commands you use most', level: 2 },
    { id: 'words-youll-see', title: "Words you'll see", level: 2 },
    { id: 'next-steps', title: 'Next steps', level: 2 },
];

const meta = {
    title: 'Docs/OnThisPage',
    component: OnThisPage,
    // The rail's width on a docs page, inside the page.
    decorators: [
        (Story) => (
            <div className="w-[180px]">
                <Story />
            </div>
        ),
        docsPage,
    ],
    parameters: docsStoryParameters,
    args: { toc: flowsAndStages },
} satisfies Meta<typeof OnThisPage>;

export default meta;

type Story = StoryObj<typeof meta>;

/** An article's headings, each h3 set in under its h2. The first marks as in view, as at the top of a page. */
export const Article: Story = {};

/** A tutorial: each step shows its number, or a check once the reader marks it done, under a bar of the steps done. */
export const TutorialSomeDone: Story = {
    args: { toc: gettingStarted, done: ['1-write-the-flow', '2-write-the-workers'] },
};

/** A tutorial with no step done yet. */
export const TutorialNoneDone: Story = {
    args: { toc: gettingStarted, done: [] },
};

/** The same headings outside a tutorial (`done` null): the steps are plain links, with their numbers. */
export const StepsOutsideATutorial: Story = {
    args: { toc: gettingStarted, done: null },
};
