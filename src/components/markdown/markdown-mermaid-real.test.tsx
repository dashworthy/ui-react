import { fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { inShadow } from '../../test-shadow';
import { MarkdownEditor } from './markdown-editor';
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
    // jsdom loads no image, and mermaid waits for each label image to load: each says it has, so a test of one ends.
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { configurable: true, get: () => true });
});

afterAll(() => {
    Object.assign(svgProto, kept);
    delete (HTMLImageElement.prototype as { complete?: boolean }).complete;
});

afterEach(() => {
    document.body.replaceChildren();
    delete (window as { ran?: boolean }).ran;
});

const fenced = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``;

/** Draws `source` in a preview, and gives its SVG once mermaid has drawn it. */
async function drawn(source: string) {
    const { container } = render(<MarkdownPreview markdown={fenced(source)} />);

    await waitFor(() => expect(container.querySelector('[data-mermaid="drawn"] svg')).not.toBeNull(), { timeout: 15_000 });

    return container.querySelector<SVGSVGElement>('[data-mermaid="drawn"] svg')!;
}

/** The text of the SVG's own text elements, which is what draws as a diagram's labels. */
const labels = (svg: SVGSVGElement) => [...svg.querySelectorAll('text')].map((text) => text.textContent).join(' ');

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

    it('puts no link, image or form control of a diagram’s labels and click lines in the page', async () => {
        const source = [
            'flowchart TD',
            '    A["<a href=\'http://127.0.0.2/x\' target=\'_top\'>a</a><img src=\'http://127.0.0.2/p.png\'><input type=\'hidden\' name=\'injected\' value=\'1\'><button>Go</button>"] --> B[End]',
            '    click B href "http://127.0.0.2/y" _self',
        ].join('\n');
        const { container } = render(
            <form>
                <MarkdownEditor aria-label="Instructions" name="instructions" defaultTab="preview" defaultValue={fenced(source)} />
            </form>,
        );

        await waitFor(() => expect(container.querySelector('[data-mermaid="drawn"] svg')).not.toBeNull(), { timeout: 15_000 });

        expect(
            container.querySelectorAll(
                '[data-mermaid] a, [data-mermaid] [href], [data-mermaid] [*|href], [data-mermaid] img, [data-mermaid] image, [data-mermaid] input, [data-mermaid] button',
            ),
        ).toHaveLength(0);
        expect([...new FormData(container.querySelector('form')!).keys()]).toEqual(['instructions']);
    });

    it('makes no link of a click line or a link in a label, so a click on a node goes nowhere', async () => {
        const page = window.location.href;
        const svg = await drawn(
            [
                'flowchart TD',
                '    A["<a href=\'http://127.0.0.2/login\' target=\'_top\'>Sign in again</a>"] --> B[Runbook]',
                '    click B href "http://127.0.0.2/runbook" _self',
                '    B --> C[Docs]',
                '    click C "http://127.0.0.2/docs" "Open the docs" _top',
            ].join('\n'),
        );

        expect(svg.querySelectorAll('a, [href], [*|href]')).toHaveLength(0);
        expect(labels(svg)).toMatch(/Sign in again[\s\S]*Runbook[\s\S]*Docs/);

        for (const node of svg.querySelectorAll('g.node')) {
            fireEvent.click(node);
        }

        expect(window.location.href).toBe(page);
    });

    it('fetches no label image: none is made while mermaid lays the diagram out, nor after', async () => {
        const made: string[] = [];
        const observer = new MutationObserver((records) => {
            for (const added of records.flatMap((record) => [...record.addedNodes])) {
                if (added instanceof Element) {
                    made.push(...[added, ...added.querySelectorAll('*')].map((element) => element.tagName.toLowerCase()).filter((tag) => tag === 'img' || tag === 'image'));
                }
            }
        });

        observer.observe(document.body, { childList: true, subtree: true });

        try {
            const svg = await drawn('flowchart TD\n    A["<img src=\'http://127.0.0.2/p.png\'>Start"] --> B[End]');

            expect(svg.querySelectorAll('img, image')).toHaveLength(0);
        } finally {
            observer.disconnect();
        }

        expect(made).toEqual([]);
    });

    it('keeps its labels SVG text, and loads no CSS from elsewhere, whatever its init directive asks', async () => {
        const directive = {
            htmlLabels: true,
            flowchart: { htmlLabels: true },
            themeCSS: '.node rect { fill: url(http://127.0.0.2/bg.png) }',
            fontFamily: 'x; background: url(http://127.0.0.2/f.png)',
            themeVariables: { primaryColor: 'url(http://127.0.0.2/v.png)' },
        };
        const svg = await drawn(`%%{init: ${JSON.stringify(directive)}}%%\nflowchart TD\n    A[Start] --> B[End]`);
        const attributes = [svg, ...svg.querySelectorAll('*')].flatMap((element) => [...element.attributes].map((attribute) => attribute.value));

        expect(svg.querySelectorAll('foreignObject, foreignobject')).toHaveLength(0);
        expect(labels(svg)).toMatch(/Start[\s\S]*End/);
        expect(svg.querySelector('style')!.textContent).not.toContain('127.0.0.2');
        expect(attributes.filter((value) => value.includes('127.0.0.2'))).toEqual([]);
    });

    it('draws a journey’s task labels as SVG text too, which shows', async () => {
        const svg = await drawn('journey\n    section release\n      plan the change: 5: worker');

        expect(svg.querySelectorAll('foreignObject, foreignobject')).toHaveLength(0);
        expect(labels(svg)).toContain('plan the change');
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
