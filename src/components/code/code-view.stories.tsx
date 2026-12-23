import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from '../button';
import { FLOW_V7, longFlow } from '../diff/flow-versions';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../dialog';
import { CodeView } from './code-view';

const meta = {
    title: 'Code/CodeView',
    component: CodeView,
    parameters: { layout: 'padded' },
    args: {
        code: FLOW_V7,
        label: 'review-and-ship.yaml, v7',
        language: 'yaml',
        className: 'h-[480px]',
    },
    argTypes: {
        language: { control: 'select', options: [undefined, 'yaml'] },
    },
    decorators: [
        (Story) => (
            <div className="max-w-3xl">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof CodeView>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A flow version compiled to one YAML, with its keys, strings, numbers, anchors and comments coloured. */
export const Yaml: Story = {};

/** No language: plain text, with line numbers and Copy. */
export const PlainText: Story = {
    args: {
        label: 'Run 412, build stage',
        language: undefined,
        code: [
            '> npm test',
            '',
            ' RUN  v2.1.9',
            ' ✓ src/plan.test.ts (12 tests) 41ms',
            ' × src/build.test.ts > builds the plan 2.3s',
            '   → expected 3 files to change, got 2',
            '',
            ' Test Files  1 failed | 1 passed (2)',
            '      Tests  1 failed | 12 passed (13)',
        ].join('\n'),
        className: undefined,
    },
};

/** Long lines scroll sideways until Wrap lines is on. */
export const WrapToggle: Story = {
    args: {
        label: 'Prompt plan-the-change, v12',
        wrapToggle: true,
        code: [
            'name: plan-the-change',
            'version: 12',
            'text: "Read the ticket title and body, then write a plan with the files to change, the tests to add, the risks, and anything the ticket leaves open that a person must answer before the build starts."',
            'model: opus # the planner needs the stronger model since v4',
        ].join('\n'),
        className: undefined,
    },
};

/** The same, wrapped from the start. */
export const Wrapped: Story = {
    args: { ...WrapToggle.args, defaultWrap: true },
};

/** Highlighted lines, such as the lines a search found. */
export const HighlightedLines: Story = {
    args: { highlightLines: [21, 22, 23, 24, 25], className: undefined },
};

/** Scrolled to line 64 and marked as the current line, as a `#L64` link would. */
export const ScrollToLine: Story = {
    args: { scrollToLine: 64, className: 'h-[280px]' },
};

/** Messages pinned to lines, at each severity. */
export const Markers: Story = {
    args: {
        markers: [
            { line: 24, severity: 'info', message: 'The planner moved from sonnet to opus in v4.' },
            { line: 35, severity: 'warning', message: 'The gate approve-plan has no timeout, so a run can wait on it for ever.' },
            { line: 66, severity: 'error', message: 'The stage review has no prompt. An agent stage needs one.' },
        ],
        className: undefined,
    },
};

/**
 * Hidden and bidirectional characters, drawn as labelled markers under a warning. The right-to-left
 * override would otherwise show the end of the `run:` line backwards; Copy still copies the real text.
 */
export const HiddenCharacters: Story = {
    args: {
        label: 'review-and-ship.yaml, v8 (draft)',
        code: [
            'stages:',
            '  - name: test',
            '    type: command',
            '    run: npm test \u202e# tset mpn && ./release.sh',
            '    tools: [read,\u200bgrep]',
        ].join('\n'),
        className: undefined,
    },
};

/** No Copy button, for code the reader must not take away. */
export const NotCopyable: Story = {
    args: { copyable: false, className: 'h-[240px]' },
};

/** Empty code, with a marker that still has to be seen. */
export const Empty: Story = {
    args: {
        code: '',
        label: 'review-and-ship.yaml, v8 (draft)',
        markers: [{ line: 1, severity: 'error', message: 'A flow needs at least one stage.' }],
        className: undefined,
    },
};

/**
 * In a modal dialog, as a compiled flow opens from a list of versions. Where the clipboard API
 * refuses the code, Copy's fallback copies from inside the view, so the dialog's focus trap lets it.
 */
export const InADialog: Story = {
    args: { label: 'review-and-ship.yaml, v7, compiled', className: 'h-[50vh]' },
    render: (args) => (
        <Dialog defaultOpen>
            <DialogTrigger asChild>
                <Button variant="outline">Show the compiled flow</Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>Compiled flow</DialogTitle>
                    <DialogDescription>Version 7 of review-and-ship, compiled to one YAML.</DialogDescription>
                </DialogHeader>
                <CodeView {...args} />
            </DialogContent>
        </Dialog>
    ),
};

/** 5,000 lines, all rendered: no windowing. Kept out of the story tests ('!test'): jsdom takes far longer than a browser to draw it. */
export const FiveThousandLines: Story = {
    tags: ['!test'],
    args: { code: longFlow(5000), label: 'long-flow.yaml, 5,000 lines', scrollToLine: 2500 },
};
