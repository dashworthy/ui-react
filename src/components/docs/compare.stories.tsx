import type { Meta, StoryObj } from '@storybook/react-vite';

import { Compare } from './compare';
import { docsPage, docsStoryParameters } from './docs-story';

const meta = {
    title: 'Docs/Compare',
    component: Compare,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: {
        wrong: {
            title: 'Without --handoff',
            lang: 'text',
            code: [
                '$ loom advance r-0001 --to build --reason "small fix"',
                'loom: give --handoff to leave the agent stage triage: what was done and where the work is',
            ].join('\n'),
        },
        right: {
            title: 'With --handoff',
            lang: 'text',
            code: [
                '$ loom advance r-0001 --to build --reason "small fix" --handoff "The redirect drops the page"',
                'r-0001 waits at build (visit 1)',
            ].join('\n'),
        },
    },
} satisfies Meta<typeof Compare>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Two console blocks, the wrong way then the right way, as the components page shows them. */
export const Commands: Story = {};

/** Two YAML blocks: a gate whose rejection ends the run as blocked, and one that sends it back to plan. Titles take React content. */
export const Yaml: Story = {
    args: {
        wrong: {
            title: (
                <>
                    Without <code>onReject</code>, a rejection ends the run
                </>
            ),
            lang: 'yaml',
            code: ['      gates:', '        plan-ok:', '          prompt: Build to this plan?', '          at: leave'].join('\n'),
        },
        right: {
            title: (
                <>
                    With <code>onReject</code>, it goes back to plan
                </>
            ),
            lang: 'yaml',
            code: [
                '      gates:',
                '        plan-ok:',
                '          prompt: Build to this plan?',
                '          at: leave                # stop after the stage',
                '          onReject: plan           # a rejection goes back to plan',
            ].join('\n'),
        },
    },
};

/** Without titles, the sides are named Wrong and Right. */
export const Untitled: Story = {
    args: {
        wrong: { lang: 'sh', code: 'loom gate approve r-0001' },
        right: { lang: 'sh', code: 'loom gate approve r-0001 --reason "plan looks right"' },
    },
};

/** Each side over the file it is from. */
export const WithFiles: Story = {
    args: {
        wrong: {
            title: 'A gate that ends the run',
            file: 'loom/flows/default.yaml',
            lang: 'yaml',
            code: ['gates:', '  plan-ok:', '    prompt: Build to this plan?', '    at: leave'].join('\n'),
        },
        right: {
            title: 'A gate that goes back to plan',
            file: 'loom/flows/default.yaml',
            lang: 'yaml',
            code: ['gates:', '  plan-ok:', '    prompt: Build to this plan?', '    at: leave', '    onReject: plan'].join('\n'),
        },
    },
};
