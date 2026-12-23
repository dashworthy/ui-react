import { render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { inShadow } from '../../test-shadow';
import { MarkdownPreview } from './markdown-preview';

/*
 * The preview with mermaid itself, not a stand-in. jsdom lays nothing out,
 * so SVG text has no size: each text measures 40 by 16 here, which is
 * enough for mermaid to lay a flowchart out.
 */
const svgProto = SVGElement.prototype as unknown as Record<string, unknown>;
const kept = { getBBox: svgProto.getBBox, getComputedTextLength: svgProto.getComputedTextLength };

beforeAll(() => {
    svgProto.getBBox = () => ({ x: 0, y: 0, width: 40, height: 16 });
    svgProto.getComputedTextLength = () => 40;
});

afterAll(() => Object.assign(svgProto, kept));

afterEach(() => {
    document.body.replaceChildren();
    delete (window as { ran?: boolean }).ran;
});

const fenced = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``;

describe('mermaid in the preview, for real', () => {
    it('shows a parse error in place of the diagram, keeps the source, and leaves nothing of mermaid outside the preview', async () => {
        const source = 'flowchart TD\n    A[Start] -->';
        const { container } = render(<MarkdownPreview markdown={`${fenced(source)}\n\nStill drawn.`} />);

        await waitFor(() => expect(container.querySelector('[data-mermaid="failed"]')).not.toBeNull(), { timeout: 15_000 });

        const failed = container.querySelector('[data-mermaid="failed"]')!;

        expect(failed).toHaveTextContent('Parse error on line');
        expect(failed.querySelector('pre code')!.textContent).toBe(source);
        expect(container).toHaveTextContent('Still drawn.');
        // No error diagram, temporary element or iframe of mermaid's, in the page or the preview.
        expect(document.body.children).toHaveLength(1);
        expect(container.querySelectorAll('svg:not(.lucide), iframe, [id^="dui-mermaid"]')).toHaveLength(0);
        expect(document.body.textContent).not.toMatch(/Syntax error in text/);
    });

    it('draws a flowchart in strict mode: HTML in a label runs nothing, and a click binds nothing', async () => {
        const source = [
            'flowchart TD',
            '    A["<script>window.ran = true</script>Start"] --> B["<b onmouseover=\'window.ran = true\'>Finish</b>"]',
            '    click A call alert()',
            '    click B href "javascript:window.ran = true"',
        ].join('\n');
        const { container } = render(<MarkdownPreview markdown={fenced(source)} />);

        await waitFor(() => expect(container.querySelector('[data-mermaid="drawn"] svg')).not.toBeNull(), { timeout: 15_000 });

        const svg = container.querySelector('[data-mermaid="drawn"] svg')!;

        expect(svg.querySelectorAll('script, [onmouseover], [onclick], a[href^="javascript"], a[*|href^="javascript"]')).toHaveLength(0);
        expect(svg.querySelector('style')!.textContent).toMatch(new RegExp(`#${svg.id}`));
        expect((window as { ran?: boolean }).ran).toBeUndefined();
    });

    it('shows the diagram inside a shadow root, with its own style, and leaves nothing in the page', async () => {
        const { shadow, mount } = inShadow();

        render(<MarkdownPreview markdown={fenced('flowchart LR\n    A[Plan] --> B[Build]')} />, { container: mount });

        await waitFor(() => expect(shadow.querySelector('[data-mermaid="drawn"] svg')).not.toBeNull(), { timeout: 15_000 });

        const svg = shadow.querySelector<SVGSVGElement>('[data-mermaid="drawn"] svg')!;

        expect(svg.id).toMatch(/^ui-mermaid-\d+$/);
        expect(svg.querySelector('style')!.textContent).toMatch(new RegExp(`#${svg.id}`));
        expect(svg.textContent).toMatch(/Plan[\s\S]*Build/);
        expect(document.body.children).toHaveLength(1);
    });
});
