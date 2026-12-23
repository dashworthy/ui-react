import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { FolderTree } from './folder-tree';

/*
 * The folder trees from Loom's docs. Each plays in, row by row, when it
 * comes into view; ↻ at the top right, on hover, plays it again.
 */

const meta = {
    title: 'Docs/FolderTree',
    component: FolderTree,
    decorators: [docsPage],
    parameters: docsStoryParameters,
} satisfies Meta<typeof FolderTree>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Folders and files four levels deep, with a note beside most rows. */
export const Default: Story = {
    args: {
        source: [
            'caption: fig. 2 — the .loom folder',
            '.loom/',
            '  .gitignore  # holds *, so git ignores the runs',
            '  store/  # the run store: one SQLite file',
            '  runs/',
            '    r-0001/',
            "      run.json  # the run's id, title and flow",
            '      output/  # the logs of command stages',
        ].join('\n'),
    },
};

/** One level, a note on each row, and no caption. */
export const NoCaption: Story = {
    args: {
        source: [
            'loom/',
            '  flows/  # bugfix.yaml, default.yaml: one flow in each file',
            '  workers/  # triager.md, review/security.md: the files that workers name',
            '  prompts/  # triage.md: the files that prompts name',
            "  config.yaml  # the project's settings (optional)",
        ].join('\n'),
    },
};

/** Rows with no notes, under folders with siblings below them. */
export const Pack: Story = {
    args: {
        source: [
            "caption: fig. 1 — a pack in the project's packs/ folder",
            'packs/loom-standards/',
            "  loom-pack.yaml  # the pack's name, workers and stages",
            '  workers/',
            '    docs-writer.md',
            '    standards-checker.md',
            '  prompts/',
            "    docs-write.md  # the prompt of the pack's docs-write stage",
        ].join('\n'),
    },
};

/** A spec with an odd indent (three spaces) is shown as it is. */
export const DoesNotParse: Story = {
    args: {
        source: ['caption: fig. 2 — the .loom folder', '.loom/', '   store/  # the run store: one SQLite file'].join(
            '\n',
        ),
    },
};
