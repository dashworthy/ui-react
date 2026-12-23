import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import type { ShellCli } from './shell-code';
import { TroubleshootCards } from './troubleshoot';

/** Loom's CLI, as a Loom docs site names it to colour its commands. */
const loom: ShellCli = {
    name: 'loom',
    subcommands: ['help', 'validate', 'flows', 'start', 'next', 'advance', 'status', 'end', 'init', 'update'],
    groups: { gate: ['approve', 'reject'], batch: ['start'] },
    pairFlags: ['--record', '--rename'],
};

/*
 * The troubleshooting entries from Loom's docs. The first is open; open
 * another for its fix and its terminal.
 */

const meta = {
    title: 'Docs/TroubleshootCards',
    component: TroubleshootCards,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: { cli: loom },
} satisfies Meta<typeof TroubleshootCards>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Problems starting and finding a run: errors, successes, comments and output. */
export const Default: Story = {
    args: {
        source: [
            'symptom: Loom does not know which flow to use',
            'message: there are several flows and no default; give one with -f',
            'fix: Name the flow with `-f`.',
            'try:',
            '  $ loom start --title "Fix the login redirect"',
            '  ✕ loom: there are several flows and no default; give one with -f:',
            '    -f review  (loom/flows/review.yaml)',
            '    -f ship  (loom/flows/ship.yaml)',
            'then:',
            '  $ loom start -f review --title "Fix the login redirect"',
            '  ✓ r-0001',
            '',
            'symptom: A run does not start because there is no flow',
            'message: no flows found in loom/flows/, so no run was started',
            'fix: Run `loom init` to write a starter flow.',
            'try:',
            '  $ loom start --title "Add a --version flag"',
            '  ✕ loom: no flows found in loom/flows/, so no run was started',
            'then:',
            '  $ loom init --tools claude',
            '  wrote loom/flows/default.yaml',
            '  …',
            '  linked .claude/skills/loom-status',
            '  $ loom start --title "Add a --version flag"',
            '  ✓ r-0001',
            '',
            'symptom: A run does not start',
            'message: no run was started',
            'fix: Fix the problems that Loom shows, then start the run again.',
            'try:',
            '  $ loom start --title "Fix the login redirect"',
            '  loom/flows/default.yaml:25:7 · blueprint.stages.review.worker · unknown worker "reveiwer"',
            '  ✕ no run was started',
            'then:',
            '  # correct the worker name to reviewer',
            '  $ loom start --title "Fix the login redirect"',
            '  ✓ r-0001',
            '',
            'symptom: Loom cannot find the run',
            'message: there is no run <run> in this project',
            "fix: Check the run id with `loom status`. Run Loom from the project's root.",
            'try:',
            '  $ loom next r-0009',
            '  ✕ loom: there is no run r-0009 in this project',
            'then:',
            '  $ loom status',
            '  ✓ r-0001 · Fix the login redirect · loom/flows/default.yaml · waiting at build for 0s',
        ].join('\n'),
    },
};

/** One entry with a long fix and long lines, which wrap. */
export const LongFix: Story = {
    args: {
        source: [
            "symptom: Loom cannot read the Mac's id",
            "message: could not read this machine's id: ioreg gave no answer in 10s",
            "fix: Loom asks `ioreg` for the Mac's hardware id, to know which machine runs each command. It reads the id when `loom next` starts a command or checks on one, and when `loom end` ends a run. It waits 10 seconds. Check that `ioreg -rd1 -c IOPlatformExpertDevice` answers, then try again.",
            'try:',
            '  $ loom next r-0001',
            "  ✕ loom: could not read this machine's id: ioreg gave no answer in 10s",
            'then:',
            '  # ioreg answers again',
            '  $ loom next r-0001 | tail -1',
            '  ✓ running: 0s, pid 80356, output in .loom/runs/r-0001/stages/tests/1/1/output.log',
        ].join('\n'),
    },
};

/** A gate's entries, with the prompt a person answers in their terminal. */
export const Gates: Story = {
    args: {
        source: [
            'symptom: You typed the wrong run id',
            'message: you typed "<text>", not <run>: nothing was answered',
            'fix: Type the run id that Loom shows.',
            'try:',
            '  $ loom gate approve r-0001 --reason "The plan is good"',
            '  r-0001 · Add a --version flag',
            '  gate plan-ok (on leaving plan):',
            '    Build to this plan?',
            '  ✔ Type r-0001 to approve it: r-0002',
            '  ✕ loom: you typed "r-0002", not r-0001: nothing was answered',
            'then:',
            '  $ loom gate approve r-0001 --reason "The plan is good"',
            '  ✔ Type r-0001 to approve it: r-0001',
            '  ✓ r-0001 waits at build (visit 1)',
            '',
            'symptom: loom gate refuses to run in your coding agent',
            'message: loom gate is for a person: it refuses to run in an agent’s shell (CLAUDECODE is set)',
            'fix: Run the command in your own terminal.',
            'try:',
            "  # in your coding agent's shell",
            '  $ loom gate approve r-0001 --reason "The plan is good"',
            '  ✕ loom: loom gate is for a person: it refuses to run in an agent’s shell (CLAUDECODE is set)',
            'then:',
            '  # in your own terminal',
            '  $ loom gate approve r-0001 --reason "The plan is good"',
            '  r-0001 · Fix the login redirect',
            '  gate plan-ok (on leaving plan):',
            '    Build to this plan?',
            '  ✔ Type r-0001 to approve it: r-0001',
            '  ✓ r-0001 waits at build (visit 1)',
        ].join('\n'),
    },
};

/** Without a CLI, no word is coloured as a subcommand and a fix's code stays quiet. */
export const WithoutCli: Story = {
    args: {
        cli: null,
        source: [
            'symptom: The run moved since you read it',
            'message: run <run> waits at <stage>, not <stage>',
            'fix: Run `loom next` to see where the run waits now.',
            'try:',
            '  $ loom advance r-0001 --from build --to review --reason "built" --handoff "Fixed"',
            '  ✕ loom: run r-0001 waits at review, not build',
            'then:',
            '  $ loom next r-0001 | head -1',
            '  r-0001 · Fix the login redirect · review (agent, visit 1)',
            '  $ loom advance r-0001 --from review --record result=pass --reason "reviewed" --handoff "Looks good"',
            '  ✓ r-0001 ended: done',
        ].join('\n'),
    },
};

/** An entry with no `then:` lines is shown as it is. */
export const DoesNotParse: Story = {
    args: {
        source: [
            'symptom: The run has ended',
            'message: run <run> has ended: <outcome>',
            'fix: Start a new run.',
            'try:',
            '  $ loom advance r-0002 --to end --reason "small fix" --handoff "Fixed"',
            '  ✕ loom: run r-0002 has ended: abandoned',
        ].join('\n'),
    },
};
