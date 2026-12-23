import type { Meta, StoryObj } from '@storybook/react-vite';
import { screen, userEvent, within } from 'storybook/test';

import { DocsSearch } from './docs-search';
import type { DocsSearchPage } from './docs-search';
import { docsPage, docsStoryParameters } from './docs-story';

/** A heading's id, as the Loom docs make it: lower case, without punctuation, spaces as hyphens. */
const slug = (title: string) =>
    title
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
        .trim()
        .replaceAll(' ', '-');

/** A page of Loom's 0.x docs and its headings. */
const page = (title: string, group: string, path: string, headings: string[]): DocsSearchPage => ({
    title,
    group,
    url: `/docs/0.x/${path}`,
    headings: headings.map((heading) => ({ title: heading, url: `/docs/0.x/${path}#${slug(heading)}` })),
});

/** Some of Loom's 0.x docs pages, with their headings, as the search gets them. */
const pages: DocsSearchPage[] = [
    page('Getting started', 'Get started', 'getting-started', [
        'Install Loom',
        '1. Write the flow',
        '2. Write the workers',
        '3. Check the flow',
        '4. Run a task',
        '5. Approve the plan',
        'Commands you use most',
        "Words you'll see",
        'Next steps',
    ]),
    page('Workers', 'Write a flow', 'workers', [
        'Add a worker',
        'Choose the model, skills or session',
        'Stop a worker from changing files',
        'With Claude Code, Loom enforces it',
        'With other tools, it is an instruction',
        'Put a long prompt in its own file',
        'If something goes wrong',
    ]),
    page('Gates', 'Write a flow', 'gates', [
        'Add a gate to a stage',
        'Show the values and files to check',
        'The gate warns when HEAD moved',
        'The run always stops, even with a when',
        'Your coding agent stops and gives you the command',
        'Answer a gate in your own terminal',
        'Loom has two gates of its own',
        'If something goes wrong',
    ]),
    page('Runs', 'Run work', 'runs', [
        'Start a run',
        'See where each run waits',
        'Continue a run after you close your session',
        'Change a flow during a run',
        'Runs are kept in the .loom folder',
        'Loom records the commit at each move',
        'End a run that will not finish',
        'If something goes wrong',
    ]),
    page('Batches and dependencies', 'Run work', 'batches', [
        'Make a stage wait for other runs',
        'Start a run after another run',
        'A waiting run stops before its stage',
        'If a run ends too early, a person decides',
        'Start a whole batch from a slices file',
        "Stack each slice's worktree on the one before",
        'If something goes wrong',
    ]),
    page('Configuration', 'Reference', 'configuration', [
        'Settings and their defaults',
        'Keep runs outside the project',
        'Describe how to verify your app',
        'If something goes wrong',
    ]),
];

/** Opens the search from its button, and types the query in one go, if there is one. */
async function openSearch(canvasElement: HTMLElement, query?: string) {
    await userEvent.click(within(canvasElement).getByRole('button', { name: /Search docs/ }));

    if (query) {
        await userEvent.click(await screen.findByPlaceholderText('Search the 0.x docs…'));
        await userEvent.paste(query);
    }
}

const meta = {
    title: 'Docs/DocsSearch',
    component: DocsSearch,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: { pages, version: '0.x' },
} satisfies Meta<typeof DocsSearch>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The button in the header. It opens the search, as ⌘K or Ctrl+K do. */
export const Trigger: Story = {
    decorators: [
        (Story) => (
            <div className="w-[320px]">
                <Story />
            </div>
        ),
    ],
};

/** The search open: each page and its headings, filtered as the reader types. */
export const Open: Story = {
    play: async ({ canvasElement }) => {
        await openSearch(canvasElement);
    },
};

/** Every word typed must be in a title, in any order: "run start" finds the two headings with both words. */
export const Results: Story = {
    play: async ({ canvasElement }) => {
        await openSearch(canvasElement, 'run start');
    },
};

/** Nothing matches. */
export const NoResults: Story = {
    play: async ({ canvasElement }) => {
        await openSearch(canvasElement, 'webhook');
    },
};
