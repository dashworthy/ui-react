import type { Meta, StoryObj } from '@storybook/react-vite';
import {
    BookOpen,
    Bot,
    Braces,
    CirclePlay,
    CodeXml,
    Columns3,
    FileCode,
    FileText,
    GitBranch,
    Layers,
    Package,
    Plug,
    ShieldCheck,
    SlidersHorizontal,
    Split,
    SquareTerminal,
    Terminal,
    Workflow,
} from 'lucide-react';

import { writeStored } from '../../lib/docs/stored';
import { DocsSidebar, sidebarKey } from './docs-sidebar';
import type { DocsNavGroup, DocsPageIcon } from './docs-sidebar';
import { docsPage, docsStoryParameters } from './docs-story';

/** Loom's 0.x sidebar (resources/docs/loom/0.x/navigation.php): groups in order, each with its pages as slug => label. */
const LOOM = {
    'Get started': {
        'getting-started': 'Getting started',
        'coding-agents': 'Use Loom with your coding agent',
    },
    'Write a flow': {
        'flows-and-stages': 'Flows and stages',
        workers: 'Workers',
        routes: 'Routes',
        gates: 'Gates',
        'recorded-values': 'Recorded values',
    },
    'Do the work': {
        'command-stages': 'Command stages',
        'parallel-stages': 'Parallel stages',
        worktrees: 'Work in a worktree',
    },
    'Run work': {
        runs: 'Runs',
        'stage-files': 'Stage files',
        batches: 'Batches and dependencies',
    },
    'Share it': {
        packs: 'Packs',
        plugins: 'Plugins',
    },
    Reference: {
        commands: 'Commands',
        'flow-format': 'The flow format',
        configuration: 'Configuration',
    },
};

/** Loom's sidebar with `current` the page being read, and the pages Loom marks new in 0.x. */
function navigation(current: string, marked: string[] = []): DocsNavGroup[] {
    return Object.entries(LOOM).map(([title, pages]) => ({
        title,
        current: current in pages,
        items: Object.entries(pages).map(([slug, label]) => ({
            slug,
            title: label,
            url: `/docs/0.x/${slug}`,
            current: slug === current,
            new: marked.includes(slug),
        })),
    }));
}

/** The icons the Loom docs give their pages, by slug. */
const LOOM_ICONS: Record<string, DocsPageIcon> = {
    'getting-started': BookOpen,
    'coding-agents': CodeXml,
    'flows-and-stages': Workflow,
    workers: Bot,
    routes: Split,
    gates: ShieldCheck,
    'recorded-values': Braces,
    'command-stages': SquareTerminal,
    'parallel-stages': Columns3,
    worktrees: GitBranch,
    runs: CirclePlay,
    'stage-files': FileText,
    batches: Layers,
    packs: Package,
    plugins: Plug,
    commands: Terminal,
    'flow-format': FileCode,
    configuration: SlidersHorizontal,
};

const meta = {
    title: 'Docs/DocsSidebar',
    component: DocsSidebar,
    // The sidebar's width on a docs page, inside the page.
    decorators: [
        (Story) => (
            <div className="w-[186px]">
                <Story />
            </div>
        ),
        docsPage,
    ],
    parameters: docsStoryParameters,
    // Every story starts with every group open.
    beforeEach: () => {
        writeStored(sidebarKey('0.x'), null);
    },
    args: {
        navigation: navigation('gates', ['packs']),
        version: '0.x',
        icons: LOOM_ICONS,
    },
} satisfies Meta<typeof DocsSidebar>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Reading Gates, with Loom's page icons, and Packs marked new as Loom marks it in 0.x. */
export const WithIcons: Story = {};

/** Without `icons`, every page shows a plain page. */
export const WithoutIcons: Story = {
    args: { icons: undefined },
};

/** Reading a page in the first group, with no page marked new. */
export const FirstPage: Story = {
    args: { navigation: navigation('getting-started') },
};

/** Groups the reader closed stay closed for the version; the current page's group stays open. */
export const SomeGroupsClosed: Story = {
    beforeEach: () => {
        writeStored(
            sidebarKey('0.x'),
            JSON.stringify({ 'Do the work': false, 'Share it': false, Reference: false }),
        );
    },
};
