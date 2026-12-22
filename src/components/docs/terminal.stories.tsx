import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { OutputLine, TerminalWindow, TERMINAL_TOKEN_CLASSES } from './terminal';

const meta = {
    title: 'Docs/TerminalWindow',
    component: TerminalWindow,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: {
        label: 'A terminal',
        title: 'zsh',
        children: (
            <pre className="px-4 py-3 font-mono text-[13px] leading-[1.75]">
                <span className="block">
                    <span className={TERMINAL_TOKEN_CLASSES.prompt}>$ </span>
                    <span className={TERMINAL_TOKEN_CLASSES.name}>loom</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.subcommand}>start</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.plain}>review</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.flag}>--title</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.string}>&quot;Fix the login page&quot;</span>
                </span>
                <OutputLine text="Started r-12 · review, waiting at plan" first />
                <OutputLine text='{"run":"r-12","stage":"plan","status":"waiting"}' first={false} />
                <OutputLine text="loom: no flow named reveiw" first={false} />
            </pre>
        ),
    },
} satisfies Meta<typeof TerminalWindow>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Output lines colour run ids, stage names, status words, JSON and errors. */
export const Default: Story = {};

export const Untitled: Story = { args: { title: null } };

/** A docs block puts its tabs after the dots and its actions, such as Copy, at the right. */
export const WithTabsAndActions: Story = {
    args: {
        tabs: <span className="text-xs text-zinc-300">npm · pnpm</span>,
        actions: (
            <button type="button" className="h-7 rounded-[2px] border border-white/15 px-2.5 text-xs text-slate-300">
                Copy
            </button>
        ),
    },
};
