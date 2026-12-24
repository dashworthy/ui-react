import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { BROKEN_DIAGRAM, CODE_AND_TABLE, DIAGRAM, INSTRUCTIONS, InShadowRoot } from './markdown-fixtures';
import { MarkdownPreview } from './markdown-preview';
import type { MarkdownPreviewLabels } from './markdown-preview';

const meta = {
    title: 'Markdown/MarkdownPreview',
    component: MarkdownPreview,
    parameters: { layout: 'padded' },
    args: { markdown: `${INSTRUCTIONS}\n${DIAGRAM}\n${CODE_AND_TABLE}`, 'aria-label': 'Worker instructions, version 4' },
    decorators: [
        (Story) => (
            <div className="w-[44rem] max-w-full">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof MarkdownPreview>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A saved version, read-only: headings, lists, a task list, a diagram, a table and coloured code. */
export const SavedVersion: Story = {};

/** A diagram mermaid cannot read: why, in its place, with its source. */
export const InvalidDiagram: Story = { args: { markdown: BROKEN_DIAGRAM } };

/** The dark theme. */
export const Dark: Story = {
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: [
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
};

/** Inside a shadow root whose host is dark: the diagram's SVG and its style draw there. */
export const InAShadowRoot: Story = {
    args: { markdown: `${DIAGRAM}\n${CODE_AND_TABLE}` },
    render: (args) => (
        <InShadowRoot dark>
            <MarkdownPreview {...args} />
        </InShadowRoot>
    ),
};

/** Every word the preview writes, in French, as an app in another language gives them. */
const FRENCH: Partial<MarkdownPreviewLabels> = {
    image: 'Image',
    imageNotLoaded: (host) => `Une image de ${host}, non chargée ici`,
    footnotes: 'Notes',
    backToReference: (reference, citation) => `Retour à l’appel ${reference}${citation > 1 ? `-${citation}` : ''}`,
    diagramFailed: 'Ce diagramme n’a pas pu être dessiné.',
    diagramTookTooLong: (seconds) => `Ce diagramme a mis plus de ${seconds} secondes à se dessiner.`,
    frameDidNotStart: 'Le cadre des diagrammes n’a pas démarré.',
    frameRemoved: 'Le cadre des diagrammes a été retiré.',
    mermaidDidNotStart: 'Mermaid n’a pas démarré dans le cadre des diagrammes.',
    mermaidHoldsScriptTag: 'Cette version de mermaid ne peut pas aller dans le cadre des diagrammes : son script contient une balise script.',
    mermaidGaveNoReason: 'Mermaid n’a donné aucune raison.',
};

/**
 * Every word in French: an image from a site not in `imageOrigins`, the
 * footnotes' heading and links back (for a screen reader), and a diagram
 * mermaid cannot read, whose reason is mermaid's own English, under the
 * French heading.
 */
export const InFrench: Story = {
    args: {
        'aria-label': 'Consignes de l’agent, version 4',
        markdown: `## Les étapes\n\nLancer les **tests**, puis corriger ce qui échoue.[^1]\n\n![](http://127.0.0.2/schema.png)\n\n\`\`\`mermaid\nflowchart LR\n    plan[Préparer] --> build[Construire\n\`\`\`\n\n[^1]: Sans toucher aux journaux.\n`,
        labels: FRENCH,
    },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getByRole('link', { name: 'Image (127.0.0.2)' })).toHaveAttribute('title', 'Une image de 127.0.0.2, non chargée ici');
        await expect(canvas.getByRole('heading', { level: 2, name: 'Notes' })).toBeInTheDocument();
        await expect(canvas.getByRole('link', { name: 'Retour à l’appel 1' })).toBeInTheDocument();
    },
};
