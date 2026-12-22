import type { Meta, StoryObj } from '@storybook/react-vite';

import { CodeBlock } from './code-block';
import type { CodeTab } from './code-block';
import { docsPage, docsStoryParameters } from './docs-story';

const meta = {
    title: 'Docs/CodeBlock',
    component: CodeBlock,
    decorators: [docsPage],
    parameters: docsStoryParameters,
} satisfies Meta<typeof CodeBlock>;

export default meta;

type Story = StoryObj<typeof meta>;

/** YAML under its file name, coloured by Shiki once it loads. */
export const YamlWithFileName: Story = {
    args: {
        title: 'loom/flows/default.yaml',
        lang: 'yaml',
        code: [
            '      gates:',
            '        plan-ok:',
            '          prompt: Build to this plan?',
            '          at: leave                # stop after the stage',
            '          onReject: plan           # a rejection goes back to plan',
        ].join('\n'),
    },
};

const listener: CodeTab[] = [
    {
        label: 'TypeScript',
        title: 'plugins/event-log/index.ts',
        lang: 'ts',
        code: [
            "import type { ListenerDelivery, LoomListener, LoomPlugin } from '@workflowable/loom/plugins'",
            '',
            'const eventLog: LoomListener = {',
            "  name: 'event-log',",
            '  async receive({ project, run, events }: ListenerDelivery) {',
            "    const folder = path.join(project, 'loom-events')",
            '    const file = path.join(folder, `${run}.jsonl`)',
            '    await mkdir(folder, { recursive: true })',
            '    const last = await lastSeq(file)',
            '    const lines = events.filter((event) => event.seq > last).map((event) => `${JSON.stringify(event)}\\n`)',
            "    await appendFile(file, lines.join(''))",
            '  },',
            '}',
            '',
            'export default { apiVersion: 1, listeners: [eventLog] } satisfies LoomPlugin',
        ].join('\n'),
    },
    {
        label: 'JavaScript',
        title: 'plugins/event-log/index.js',
        lang: 'js',
        code: [
            'const eventLog = {',
            "  name: 'event-log',",
            '  async receive({ project, run, events }) {',
            "    const folder = path.join(project, 'loom-events')",
            '    const file = path.join(folder, `${run}.jsonl`)',
            '    await mkdir(folder, { recursive: true })',
            '    const last = await lastSeq(file)',
            '    const lines = events.filter((event) => event.seq > last).map((event) => `${JSON.stringify(event)}\\n`)',
            "    await appendFile(file, lines.join(''))",
            '  },',
            '}',
            '',
            'export default { apiVersion: 1, listeners: [eventLog] }',
        ].join('\n'),
    },
];

/** Tabs: each tab shows its own file name. The reader's choice holds for every block with that tab, on every page. */
export const Tabs: Story = {
    args: { tabs: listener },
};

/** Two blocks with the same tabs: choose JavaScript on one, and the other shows it too. */
export const SharedTabChoice: Story = {
    args: { tabs: listener },
    render: (args) => (
        <>
            <CodeBlock {...args} />
            <CodeBlock tabs={[...listener].reverse()} />
        </>
    ),
};

/** A console block draws as a terminal: Copy copies the command, without the prompt or output. */
export const Shell: Story = {
    args: {
        lang: 'text',
        code: '$ loom validate\nloom/flows/default.yaml: no problems',
    },
};

/** A shell block with a file name sits in a figure with that caption. */
export const ShellWithFileName: Story = {
    args: {
        title: 'scripts/diff-size.sh',
        lang: 'sh',
        code: [
            '#!/bin/sh',
            '# Prints how many lines the branch changes, for the size stage.',
            'echo "counting changed lines"',
            "lines=$(git diff --numstat origin/main | awk '{ n += $1 + $2 } END { print n + 0 }')",
            'echo "{\\"lines\\": $lines}"   # one line: Loom reads the last line',
        ].join('\n'),
    },
};

/** Shell tabs, one for each program: the terminal holds the tabs in its title bar. */
export const ShellTabs: Story = {
    args: {
        tabs: (
            [
                ['TypeScript', 'node scripts/answer-ci-gate.ts r-0001 42'],
                ['Python', 'python3 scripts/answer-ci-gate.py r-0001 42'],
                ['Bash', 'scripts/answer-ci-gate.sh r-0001 42'],
                ['PHP', 'php scripts/answer-ci-gate.php r-0001 42'],
            ] as const
        ).map(([label, command]) => ({
            label,
            lang: 'text',
            code: [
                `$ ${command}`,
                'lint\tpass\t31s\thttps://github.com/acme/app/actions/runs/1/job/1',
                'test (24)\tpass\t1m52s\thttps://github.com/acme/app/actions/runs/1/job/2',
                'r-0001 ended: done',
            ].join('\n'),
        })),
    },
};

/** A long line scrolls sideways inside the block; the page does not. */
export const LongLine: Story = {
    args: {
        title: 'loom/flows/default.yaml',
        lang: 'yaml',
        code: [
            '    check:',
            '      type: parallel',
            '      over: scope.requirements     # one branch for each item: requirement-1, requirement-2, …',
            '      max: 5                        # a longer list fails the stage',
            '      branches:',
            '        requirement:',
            '          worker: tester',
            '          prompt: Check {{item.id}} (item {{item.index}}), "{{item.text}}", and save a screenshot in {{run.files}}.',
            '          records:',
            '            verdict: { type: enum, values: [VERIFIED, NOT_VERIFIED] }',
        ].join('\n'),
    },
};

/** A language Shiki is not loaded for shows plain, in the block's own colour. */
export const UnloadedLanguage: Story = {
    args: {
        title: 'loom-events/r-0001.jsonl',
        lang: 'jsonl',
        code: [
            '{"type":"run.started","at":"2026-05-04T09:12:03.120Z","run":"r-0001","seq":1}',
            '{"type":"stage.entered","at":"2026-05-04T09:12:03.164Z","run":"r-0001","seq":2}',
            '{"type":"gate.waiting","at":"2026-05-04T09:31:47.902Z","run":"r-0001","seq":3}',
        ].join('\n'),
    },
};

/** A block without a file name: Copy shows on hover, at the top right. */
export const Untitled: Story = {
    args: {
        lang: 'json',
        code: [
            '[',
            '  { "id": "R1", "verdict": "VERIFIED", "evidence": "export.png" },',
            '  { "id": "R2", "verdict": "NOT_VERIFIED", "evidence": "rows.png" }',
            ']',
        ].join('\n'),
    },
};
