import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';

import { DocsLink } from './docs-router';
import { docsPage, docsStoryParameters } from './docs-story';
import { FieldTable } from './field-table';
import type { FieldTableNested, FieldTableRow } from './field-table';

/*
 * The tables of Loom's flow format and configuration pages. A page defines
 * a table's rows once, and gives them to its own table and to each row
 * that opens it in place, such as `to` and the routes.
 */

const HEAD = ['Field', 'Required', 'Meaning'];

const ROUTES: FieldTableRow[] = [
    { id: 'routes-stage', cells: [<code>stage</code>, 'yes', <>A stage in the same list, or <code>end</code>.</>] },
    {
        id: 'routes-when',
        cells: [
            <code>when</code>,
            'no',
            <>
                <code>{'{ type: prose, prompt: "…" }'}</code>: a question that your coding agent answers.{' '}
                <code>{'{ type: value, key, op, value }'}</code>: a test of a recorded value.{' '}
                <code>{'{ type: result, op, value }'}</code>: a test of a command or parallel stage&apos;s result.
                The route with no <code>when</code> is the default, and comes last.
            </>,
        ],
    },
    {
        id: 'routes-outcome',
        cells: [
            <code>outcome</code>,
            'no',
            <>
                On a route to <code>end</code>: <code>done</code> (the default), <code>blocked</code> or{' '}
                <code>failed</code>. Inside a group, it ends the run.
            </>,
        ],
    },
];

const GATES: FieldTableRow[] = [
    { id: 'gates-prompt', cells: [<code>prompt</code>, 'yes', 'The question that you answer.'] },
    {
        id: 'gates-at',
        cells: [
            <code>at</code>,
            'no',
            <>
                <code>enter</code> (the default): before the stage starts. <code>leave</code>: after the agent
                picks a route, before the run goes on.
            </>,
        ],
    },
    {
        id: 'gates-when',
        cells: [
            <code>when</code>,
            'no',
            <>
                <code>{'{ type: prose, prompt: "…" }'}</code>: when the gate applies. The run always stops, and you
                see the condition with the question.
            </>,
        ],
    },
    {
        id: 'gates-onreject',
        cells: [
            <code>onReject</code>,
            'no',
            <>
                A stage in the same list to send the run to on a rejection. Without it, a rejection ends the run
                as <code>blocked</code>.
            </>,
        ],
    },
];

const nested = (section: string, title: string, rows: FieldTableRow[]): FieldTableNested => ({
    section,
    title,
    head: HEAD,
    rows,
});

const AGENT_STAGES: FieldTableRow[] = [
    { id: 'agent-stages-type', cells: [<code>type</code>, 'no', <><code>agent</code>, the default.</>] },
    { id: 'agent-stages-worker', cells: [<code>worker</code>, 'yes', <>A name under <code>workers</code>.</>] },
    {
        id: 'agent-stages-prompt',
        cells: [
            <code>prompt</code>,
            'yes',
            <>
                The instructions. One line that ends in <code>.md</code> names a file in <code>loom/prompts/</code>.
            </>,
        ],
    },
    {
        id: 'agent-stages-inputs-outputs',
        cells: [
            <>
                <code>inputs</code>, <code>outputs</code>
            </>,
            'no',
            'What the stage starts from, and what it leaves, in prose.',
        ],
    },
    {
        id: 'agent-stages-records',
        cells: [
            <code>records</code>,
            'no',
            <>
                The values that the stage records. See <a href="#recorded-values">Recorded values</a>.
            </>,
        ],
    },
    {
        id: 'agent-stages-cwd',
        cells: [
            <code>cwd</code>,
            'no',
            <>
                The folder that the stage works in. See{' '}
                <a href="#the-folder-a-stage-works-in">The folder a stage works in</a>.
            </>,
        ],
    },
    {
        id: 'agent-stages-to',
        cells: [
            <code>to</code>,
            'yes',
            <>
                Where the run goes next. See <a href="#routes">Routes</a>.
            </>,
        ],
        nested: nested('routes', 'Routes', ROUTES),
    },
    {
        id: 'agent-stages-gates',
        cells: [
            <code>gates</code>,
            'no',
            <>
                The gates, by name. See <a href="#gates">Gates</a>.
            </>,
        ],
        nested: nested('gates', 'Gates', GATES),
    },
    {
        id: 'agent-stages-maxvisits',
        cells: [<code>maxVisits</code>, 'no', 'How many times a run can enter the stage, from 1.'],
    },
    {
        id: 'agent-stages-waitfordependencies',
        cells: [
            <code>waitForDependencies</code>,
            'no',
            <>
                <code>true</code>: a run started with <code>--after</code> waits before this stage until those
                runs reach <code>dependencies.waitFor</code>.
            </>,
        ],
    },
];

const SETTINGS: FieldTableRow[] = [
    {
        id: 'settings-and-their-defaults-skillsscope',
        cells: [
            <code>skillsScope</code>,
            'not set',
            <>
                Loom no longer reads it. Older versions of <code>loom init</code> set it.
            </>,
        ],
    },
    {
        id: 'settings-and-their-defaults-runsdir',
        cells: [
            <code>runs.dir</code>,
            <>
                <code>.loom</code> in the project
            </>,
            'The folder for runs.',
        ],
    },
    {
        id: 'settings-and-their-defaults-stale',
        cells: [
            <code>stale</code>,
            <code>24h</code>,
            <>
                How long a run can wait before <code>loom status</code> marks it <code>stale</code>. Use a number
                and <code>s</code>, <code>m</code>, <code>h</code> or <code>d</code>.
            </>,
        ],
    },
    {
        id: 'settings-and-their-defaults-imports',
        cells: [
            <code>imports</code>,
            'none',
            <>
                The packs that the flows can use: npm package names, or folders that start with <code>./</code> or{' '}
                <code>../</code>. See <DocsLink href="/docs/loom/0.x/packs">Packs</DocsLink>.
            </>,
        ],
    },
    {
        id: 'settings-and-their-defaults-plugins',
        cells: [
            <code>plugins</code>,
            'none',
            <>
                Plugins that add agent tools or listeners: npm package names, or paths that start with{' '}
                <code>./</code>. See <DocsLink href="/docs/loom/0.x/plugins">Plugins</DocsLink>.
            </>,
        ],
    },
    {
        id: 'settings-and-their-defaults-allowcommands',
        cells: [
            <code>allowCommands</code>,
            'none',
            <>
                The pack commands that you allow, each mapped to the command as the pack writes it, with its
                settings filled in. See{' '}
                <DocsLink href="/docs/loom/0.x/packs#a-packs-command-runs-only-after-you-allow-it">Packs</DocsLink>.
            </>,
        ],
    },
    {
        id: 'settings-and-their-defaults-verify',
        cells: [
            <code>verify</code>,
            'none',
            <>
                How to start, check and stop your app for verification. See{' '}
                <a href="#describe-how-to-verify-your-app">Describe how to verify your app</a>.
            </>,
        ],
    },
];

const verify = (id: string, field: ReactNode, holds: ReactNode): FieldTableRow => ({
    id: `describe-how-to-verify-your-app-${id}`,
    cells: [field, holds],
});

const VERIFY: FieldTableRow[] = [
    verify(
        'launch',
        <code>launch</code>,
        'A command that starts a seeded copy of the app that you can throw away, with its own data folder.',
    ),
    verify(
        'doctor',
        <code>doctor</code>,
        'A read-only command that checks the copy: the process runs, the build and port are right, sign-in works, the seed data is there.',
    ),
    verify(
        'cleanup',
        <code>cleanup</code>,
        <>
            A command that stops what <code>launch</code> started and removes its data.
        </>,
    ),
    verify(
        'appurl',
        <code>appUrl</code>,
        <>
            The address of the copy, <code>http</code> or <code>https</code>.
        </>,
    ),
    verify('mailurl', <code>mailUrl</code>, 'The address of the mail catcher, such as Mailpit.'),
    verify('db', <code>db</code>, "A command that runs a read-only query on the copy's database."),
    verify('accountuser', <code>account.user</code>, 'The test user from your seed data.'),
    verify(
        'accountpasswordenv',
        <code>account.passwordEnv</code>,
        "The name of the environment variable that holds that user's password.",
    ),
    verify('drive', <code>drive</code>, 'How to work the app, in your words.'),
    verify('features', <code>features</code>, 'Where each feature is in the app: a file, or text.'),
    verify(
        'e2erunner-e2erun',
        <>
            <code>e2e.runner</code>, <code>e2e.run</code>
        </>,
        'Your Playwright or Cypress tests, and the command that runs them.',
    ),
    verify('synccommit', <code>syncCommit</code>, 'The commit on which the profile last worked, in quotes.'),
];

const meta = {
    title: 'Docs/FieldTable',
    component: FieldTable,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: { head: HEAD, rows: AGENT_STAGES },
} satisfies Meta<typeof FieldTable>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * The agent stage's fields: a filter, as the table is long, and Required as
 * a badge with a toggle. `to` and `gates` open the Routes and Gates tables.
 */
export const AgentStages: Story = {};

/** `to` opened in place: the Routes table, smaller, with a link to its section. */
export const NestedOpen: Story = {
    play: async ({ canvasElement }) => {
        canvasElement.querySelector<HTMLButtonElement>('button[aria-controls]')?.click();
    },
};

/** A Default column becomes a line under each setting; `none` shows no line. */
export const SettingsWithDefaults: Story = {
    args: { head: ['Setting', 'Default', 'What it does'], rows: SETTINGS },
};

/** Two columns and no Required: the filter only. On a phone, each row stacks with no labels. */
export const VerifyProfile: Story = {
    args: { head: ['Field', 'What it holds'], rows: VERIFY },
};

/** A short table of required and optional fields: the toggle, and no filter. */
export const Routes: Story = {
    args: { rows: ROUTES },
};
