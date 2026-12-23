import type { Meta, StoryObj } from '@storybook/react-vite';

import { DocsLink } from './docs-router';
import { docsPage, docsStoryParameters } from './docs-story';
import { Step, Steps } from './steps';

/** A terminal's output, as a plain block: the code block component is its own. */
function Output({ children }: { children: string }) {
    return (
        <pre>
            <code>{children}</code>
        </pre>
    );
}

const meta = {
    title: 'Docs/Steps',
    component: Steps,
    decorators: [
        // Steps sit in the article; a step's content takes the article's styles.
        (Story) => (
            <article className="prose docs-prose max-w-none">
                <Story />
            </article>
        ),
        docsPage,
    ],
    parameters: docsStoryParameters,
    args: {
        children: (
            <>
                <Step
                    lead={
                        <>
                            It reads the stage with <code>loom next &lt;run&gt; --json</code>.
                        </>
                    }
                />
                <Step
                    lead={
                        <>
                            It gives each agent stage to a subagent, with the worker&apos;s instructions. If the
                            stage has a folder, such as the run&apos;s{' '}
                            <DocsLink href="/docs/loom/0.x/worktrees">worktree</DocsLink>, the subagent works only
                            there.
                        </>
                    }
                />
                <Step
                    lead={
                        <>
                            It picks the route, and moves the run with <code>loom advance</code>.
                        </>
                    }
                />
                <Step
                    lead={
                        <>
                            At a command stage, it calls <code>loom next</code> again until the command ends. At a
                            parallel stage, it starts one subagent for each branch.
                        </>
                    }
                />
                <Step lead="At a gate, it stops and gives you the command. It never answers a gate." />
            </>
        ),
    },
} satisfies Meta<typeof Steps>;

export default meta;

type Story = StoryObj<typeof meta>;

/** What a coding agent does at each stage of a run. */
export const Plain: Story = {};

/** A step holds what goes under it: here a paragraph and two code blocks. */
export const WithNestedBlocks: Story = {
    args: {
        children: (
            <>
                <Step lead="Loom is not on npm yet. Build it from source:">
                    <Output>
                        {[
                            'git clone https://github.com/workflowable/loom.git && cd loom',
                            'npm ci                                        # also builds Loom',
                            'ln -s "$PWD/dist/bin/cli.js" ~/.local/bin/loom    # any folder on your PATH',
                        ].join('\n')}
                    </Output>
                    <p>
                        To use Loom in one project only, install it from git instead. Then run each{' '}
                        <code>loom</code> command as <code>npx loom</code>:
                    </p>
                    <Output>npm install --save-dev github:workflowable/loom#0.x</Output>
                </Step>
                <Step
                    lead={
                        <>
                            In your project&apos;s root, add a starter flow, <code>loom/flows/default.yaml</code>,
                            and the skills that teach your coding agent to use it:
                        </>
                    }
                >
                    <Output>loom init</Output>
                    <p>
                        For Claude Code, run <code>loom init --tools claude</code> instead. It also installs the
                        skills in <code>.claude/skills/</code>.
                    </p>
                </Step>
            </>
        ),
    },
};

/** `start` numbers the first step: the last two steps of changing a flow during a run. */
export const StartsAtThree: Story = {
    args: {
        start: 3,
        children: (
            <>
                <Step
                    lead={
                        <>
                            End the run with{' '}
                            <a href="#end-a-run-that-will-not-finish">
                                <code>loom end</code>
                            </a>
                            :
                        </>
                    }
                >
                    <Output>{'$ loom end r-0001 --reason "the flow changed"\nr-0001 ended: abandoned'}</Output>
                </Step>
                <Step lead="Start a new run:">
                    <Output>{'$ loom start --title "Fix the login redirect"\nr-0002'}</Output>
                </Step>
            </>
        ),
    },
};
