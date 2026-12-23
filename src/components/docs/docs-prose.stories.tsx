import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { FigureFrame } from './figure-frame';
import { OutputLine, TerminalPrefix, TerminalWindow, TERMINAL_TOKEN_CLASSES } from './terminal';

/*
 * An article in `prose docs-prose`, with a figure and a terminal in it. The
 * figure and the terminal are not-prose, so the article's styles leave them,
 * and the link in the figure, as they draw themselves.
 */

const meta = {
    title: 'Docs/Article',
    decorators: [docsPage],
    parameters: docsStoryParameters,
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** Links are underlined at all times; captions and list numbers are slate, at 4.5:1 or more. */
export const Article: Story = {
    render: () => (
        <article className="prose docs-prose max-w-none">
            <h2>Gates</h2>
            <p>
                A run stops at a <a href="#gates">gate</a> until someone answers it. Answer it with{' '}
                <code>loom gate approve</code>, or read <a href="#runs">how a run moves</a> first.
            </p>
            <ol>
                <li>The run reaches the gate.</li>
                <li>A person approves or rejects it.</li>
            </ol>
            <blockquote>
                <p>A gate never times out on its own.</p>
            </blockquote>
            <figure>
                <div className="h-16 rounded-[2px] border-dashed [border-width:1px] border-docs-line" />
                <figcaption>Typography&apos;s own caption, under a plain figure.</figcaption>
            </figure>
            <FigureFrame caption="a figure in the article, not-prose" label="A figure">
                <p className="text-sm text-docs-body">
                    Its link keeps its own classes:{' '}
                    <a href="#figure" className="font-semibold text-emerald-700 no-underline">
                        a link in the figure
                    </a>
                    .
                </p>
            </FigureFrame>
            <TerminalWindow title="zsh" label="A terminal">
                <pre className="px-4 py-3 font-mono text-[13px] leading-[1.75]">
                    <span className="block">
                        <TerminalPrefix className={TERMINAL_TOKEN_CLASSES.prompt}>$ </TerminalPrefix>
                        <span className={TERMINAL_TOKEN_CLASSES.name}>loom</span>{' '}
                        <span className={TERMINAL_TOKEN_CLASSES.subcommand}>status</span>{' '}
                        <span className={TERMINAL_TOKEN_CLASSES.comment}># the runs in this folder</span>
                    </span>
                    <OutputLine text="r-12 waits at the gate plan-ok on plan" first />
                </pre>
            </TerminalWindow>
            <h2 className="mt-0">A heading with mt-0</h2>
            <p>The writer&apos;s own class on a heading wins over the article&apos;s margin.</p>
        </article>
    ),
};
