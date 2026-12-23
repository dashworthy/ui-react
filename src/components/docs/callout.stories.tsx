import type { Meta, StoryObj } from '@storybook/react-vite';

import { Callout } from './callout';
import { DocsLink } from './docs-router';
import { docsPage, docsStoryParameters } from './docs-story';

const meta = {
    title: 'Docs/Callout',
    component: Callout,
    decorators: [
        // A callout sits in the article, whose styles its lists and links take.
        (Story) => (
            <article className="prose docs-prose max-w-none">
                <Story />
            </article>
        ),
        docsPage,
    ],
    parameters: docsStoryParameters,
    args: {
        variant: 'note',
        children: (
            <p>
                Only a person answers a gate. <code>loom gate</code> refuses in an agent&apos;s shell and with no
                interactive terminal. See <DocsLink href="/docs/loom/0.x/gates">Gates</DocsLink>.
            </p>
        ),
    },
} satisfies Meta<typeof Callout>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Note: Story = {};

export const Tip: Story = {
    args: {
        variant: 'tip',
        children: (
            <p>
                <code>loom validate --pack</code> checks a pack&apos;s folder without a project that imports it.
            </p>
        ),
    },
};

/** Use at most one on a page, for something that will cause a problem. */
export const Warning: Story = {
    args: {
        variant: 'warning',
        children: (
            <p>
                When you let your coding agent run <code>loom next</code>, you let it run every command in your
                flows. Read a flow&apos;s commands before you trust it.
            </p>
        ),
    },
};

/** A list keeps the article's bullets; code spans get the callout's own tint. */
export const WithListAndCode: Story = {
    args: {
        variant: 'warning',
        children: (
            <>
                <p>
                    Loom never reads the password. Put it in the variable that <code>passwordEnv</code> names, not
                    in the file. A test account works only with an <code>appUrl</code> on:
                </p>
                <ul>
                    <li>
                        <code>localhost</code> or a loopback address
                    </li>
                    <li>
                        a name that ends in <code>.localhost</code>, <code>.test</code>, <code>.local</code> or{' '}
                        <code>.internal</code>
                    </li>
                </ul>
            </>
        ),
    },
};
