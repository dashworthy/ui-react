import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderMermaid } from '../../lib/markdown/mermaid';
import type { MermaidFailure, MermaidResult } from '../../lib/markdown/mermaid';
import { MarkdownEditor } from './markdown-editor';
import { MarkdownPreview } from './markdown-preview';
import type { MarkdownPreviewLabels } from './markdown-preview';

/*
 * The words a diagram that cannot be drawn shows. renderMermaid answers here
 * as it does when a diagram fails, so each reason can be shown without a
 * frame or a clock; mermaid.test.ts covers when it gives each one.
 */
vi.mock('../../lib/markdown/mermaid', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/markdown/mermaid')>();

    return { ...actual, renderMermaid: vi.fn() };
});

const answer = vi.mocked(renderMermaid);

afterEach(() => {
    answer.mockReset();
    document.body.replaceChildren();
});

let n = 0;
/** A diagram no test has drawn before, so none comes from the preview's cache. */
const newDiagram = () => `\`\`\`mermaid\nflowchart TD\n    A --> B${++n}\n\`\`\``;

/** The words for a diagram that cannot be drawn, in French. */
const FRENCH: Partial<MarkdownPreviewLabels> = {
    diagramFailed: 'Ce diagramme n’a pas pu être dessiné.',
    diagramTookTooLong: (seconds) => `Ce diagramme a mis plus de ${seconds} secondes à se dessiner.`,
    frameDidNotStart: 'Le cadre des diagrammes n’a pas démarré.',
    frameRemoved: 'Le cadre des diagrammes a été retiré.',
    mermaidDidNotStart: 'Mermaid n’a pas démarré dans le cadre des diagrammes.',
    mermaidHoldsScriptTag: 'Cette version de mermaid ne peut pas aller dans le cadre des diagrammes : son script contient une balise script.',
    mermaidGaveNoReason: 'Mermaid n’a donné aucune raison.',
};

/** Each reason renderMermaid gives in its own words, with the English it gives and the French above. */
const REASONS: [MermaidFailure, string, string][] = [
    ['diagramTookTooLong', 'This diagram took more than 10 seconds to draw.', 'Ce diagramme a mis plus de 10 secondes à se dessiner.'],
    ['frameDidNotStart', 'The diagram frame did not start.', 'Le cadre des diagrammes n’a pas démarré.'],
    ['frameRemoved', 'The diagram frame was removed.', 'Le cadre des diagrammes a été retiré.'],
    ['mermaidDidNotStart', 'Mermaid did not start in the diagram frame.', 'Mermaid n’a pas démarré dans le cadre des diagrammes.'],
    [
        'mermaidHoldsScriptTag',
        'This version of mermaid cannot be put in the diagram frame: its script holds a script tag.',
        'Cette version de mermaid ne peut pas aller dans le cadre des diagrammes : son script contient une balise script.',
    ],
    ['mermaidGaveNoReason', 'Mermaid gave no reason.', 'Mermaid n’a donné aucune raison.'],
];

/** Draws a preview of one diagram that fails with `result`, and gives the block, once it shows why. */
async function failedWith(result: MermaidResult, labels?: Partial<MarkdownPreviewLabels>) {
    answer.mockResolvedValue(result);

    const { container } = render(<MarkdownPreview markdown={newDiagram()} labels={labels} />);

    await waitFor(() => expect(container.querySelector('[data-mermaid="failed"]')).not.toBeNull());

    return container.querySelector('[data-mermaid="failed"]')!;
}

describe('a diagram that cannot be drawn', () => {
    it.each(REASONS)('says why in the app’s language when the reason is %s', async (reason, english, french) => {
        const failed = await failedWith({ error: english, retry: true, reason }, FRENCH);

        expect(failed.querySelector('p')).toHaveTextContent('Ce diagramme n’a pas pu être dessiné.');
        expect(failed.querySelectorAll('p')[1]).toHaveTextContent(french);
        expect(failed).not.toHaveTextContent(english);
    });

    it.each(REASONS)('says why in English when not given the words, as renderMermaid writes it, for %s', async (reason, english) => {
        const failed = await failedWith({ error: english, retry: true, reason }, { image: 'Illustration' });

        expect(failed.querySelector('p')).toHaveTextContent('This diagram could not be drawn.');
        expect(failed.querySelectorAll('p')[1]!.textContent).toBe(english);
    });

    it('gives the time limit as a number of seconds', async () => {
        const diagramTookTooLong = vi.fn(FRENCH.diagramTookTooLong!);

        await failedWith({ error: 'This diagram took more than 10 seconds to draw.', retry: true, reason: 'diagramTookTooLong' }, { diagramTookTooLong });

        expect(diagramTookTooLong).toHaveBeenCalledWith(10);
    });

    it('shows mermaid’s own words, such as a parse error, as they are, under the app’s heading', async () => {
        const failed = await failedWith({ error: 'Parse error on line 2' }, FRENCH);

        expect(failed.querySelector('p')).toHaveTextContent('Ce diagramme n’a pas pu être dessiné.');
        expect(failed.querySelectorAll('p')[1]!.textContent).toBe('Parse error on line 2');
    });

    it('follows its words as they change', async () => {
        answer.mockResolvedValue({ error: 'The diagram frame did not start.', retry: true, reason: 'frameDidNotStart' });

        const markdown = newDiagram();
        const { container, rerender } = render(<MarkdownPreview markdown={markdown} />);

        await waitFor(() => expect(container.querySelector('[data-mermaid="failed"]')).toHaveTextContent('The diagram frame did not start.'));

        rerender(<MarkdownPreview markdown={markdown} labels={FRENCH} />);

        expect(container.querySelector('[data-mermaid="failed"]')).toHaveTextContent('Le cadre des diagrammes n’a pas démarré.');
    });

    it('says why in the editor’s Preview tab with the words the editor gives it', async () => {
        answer.mockResolvedValue({ error: 'The diagram frame did not start.', retry: true, reason: 'frameDidNotStart' });

        const { container } = render(<MarkdownEditor aria-label="Consignes" defaultValue={newDiagram()} defaultTab="preview" labels={{ markdownPreview: FRENCH }} />);

        await waitFor(() => expect(container.querySelector('[data-mermaid="failed"]')).not.toBeNull());

        const [heading, why] = container.querySelectorAll('[data-mermaid="failed"] p');

        expect(heading).toHaveTextContent('Ce diagramme n’a pas pu être dessiné.');
        expect(why!.textContent).toBe('Le cadre des diagrammes n’a pas démarré.');
    });
});
