import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { framesInJsdom } from '../../test-mermaid-frame';
import type { FramesInJsdom } from '../../test-mermaid-frame';
import { MarkdownPreview } from './markdown-preview';

/*
 * Mermaid stands in here, in the diagram frame, and the first import of its
 * script fails, as a chunk the network dropped would. The preview keeps what
 * mermaid drew, and what it could not read, but not a failed import.
 */
const state = vi.hoisted(() => ({ failNext: true }));

vi.mock('mermaid/dist/mermaid.min.js?raw', () => {
    if (state.failNext) {
        state.failNext = false;
        throw new Error('Failed to fetch dynamically imported module');
    }

    return { default: 'window.mermaid = window.mermaidStandIn;' };
});

const standIn = {
    initialize: () => {},
    render: async (id: string) => ({ svg: `<svg id="${id}" data-drawn="yes"></svg>`, diagramType: 'flowchart' }),
};

let frames: FramesInJsdom;

beforeEach(() => {
    frames = framesInJsdom((win) => Object.assign(win, { mermaidStandIn: standIn }));
});

afterEach(() => {
    frames.stop();
    document.body.replaceChildren();
});

const markdown = '```mermaid\nflowchart TD\n    A --> B\n```';

describe('a mermaid import that fails', () => {
    it('shows the error, and is tried again when the same diagram is shown again', async () => {
        const first = render(<MarkdownPreview markdown={markdown} />);

        await waitFor(() => expect(first.container.querySelector('[data-mermaid="failed"]')).not.toBeNull());
        first.unmount();

        const again = render(<MarkdownPreview markdown={markdown} />);

        await waitFor(() => expect(again.container.querySelector('[data-mermaid="drawn"] svg[data-drawn="yes"]')).not.toBeNull());
    });
});
