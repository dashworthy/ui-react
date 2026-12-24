import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { framesInJsdom } from '../../test-mermaid-frame';
import type { FramesInJsdom } from '../../test-mermaid-frame';
import { inShadow } from '../../test-shadow';
import { MarkdownEditor } from './markdown-editor';
import { MarkdownPreview } from './markdown-preview';

/*
 * Mermaid stands in here, in the diagram frame, so a test can see when it is
 * loaded and what it is asked: its script, as the frame gets it, sets the
 * frame's `mermaid` to the `mermaid` below, which each frame is given. The
 * factory runs when mermaid's script is first imported, so the first test,
 * which draws no diagram, finds it never loaded.
 */
const loads = vi.hoisted(() => ({ count: 0 }));
const mermaid = vi.hoisted(() => ({
    initialize: vi.fn(),
    render: vi.fn(async (id: string, _source: string, _scratch: Element) => ({
        svg: `<svg id="${id}" data-drawn="yes"><style>#${id} text { fill: currentColor; }</style><g><text>drawn</text></g></svg>`,
        diagramType: 'flowchart',
    })),
}));

vi.mock('mermaid/dist/mermaid.min.js?raw', () => {
    loads.count += 1;

    return { default: 'window.mermaid = window.mermaidStandIn;' };
});

let frames: FramesInJsdom;

beforeEach(() => {
    mermaid.initialize.mockClear();
    mermaid.render.mockClear();
    frames = framesInJsdom((win) => Object.assign(win, { mermaidStandIn: mermaid }));
});

afterEach(() => {
    frames.stop();
    document.body.replaceChildren();
});

let n = 0;
/** A diagram no test has drawn before, so none comes from the preview's cache. */
const newDiagram = () => `flowchart TD\n    A[Start] --> B[Step ${++n}]`;
const fenced = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``;
/**
 * Waits, in act, until the frames have answered `count` diagrams, and the
 * preview has drawn what they gave: an answer reaches the preview through a
 * few promises, all settled a task later.
 */
const answered = (count: number) =>
    act(async () => {
        await frames.answered(count);
        await new Promise((settle) => setImmediate(settle));
    });

describe('mermaid in the markdown preview', () => {
    it('is not loaded for markdown with no mermaid block, nor for the editor', async () => {
        render(
            <>
                <MarkdownPreview markdown={'A word: mermaid.\n\n```mermaidjs\nnot mermaid\n```\n\n```sh\nnpm test\n```\n\n`mermaid`'} />
                <MarkdownEditor aria-label="Instructions" defaultValue={fenced(newDiagram())} />
            </>,
        );

        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(loads.count).toBe(0);
        expect(mermaid.initialize).not.toHaveBeenCalled();
    });

    it('loads mermaid once a block is drawn, in strict mode, with nothing drawn on load', async () => {
        const source = newDiagram();
        const { container } = render(<MarkdownPreview markdown={`Before.\n\n${fenced(source)}\n\nAfter.`} />);

        await waitFor(() => expect(container.querySelector('[data-mermaid="drawn"] svg[data-drawn="yes"]')).not.toBeNull());

        expect(loads.count).toBe(1);
        expect(mermaid.initialize).toHaveBeenCalledWith(
            expect.objectContaining({ securityLevel: 'strict', startOnLoad: false, suppressErrorRendering: true, htmlLabels: false, theme: 'neutral' }),
        );
        expect(mermaid.render).toHaveBeenCalledWith(expect.stringMatching(/^ui-mermaid-\d+$/), source, expect.anything());

        // Mermaid lays the diagram out in its frame, hidden, which is gone once it has drawn.
        const [frame] = frames.elements;

        expect((mermaid.render.mock.calls[0][2] as HTMLElement).ownerDocument).toBe(frames.windows[0].document);
        expect(frame).toHaveAttribute('aria-hidden', 'true');
        expect(frame.style.opacity).toBe('0');
        expect(frame.isConnected).toBe(false);
        expect(document.body.children).toHaveLength(1);
        expect(screen.getByText('Before.')).toBeInTheDocument();
        expect(screen.getByText('After.')).toBeInTheDocument();
    });

    it('shows the source while the diagram is drawing', async () => {
        let finish: (value: { svg: string; diagramType: string }) => void = () => {};

        mermaid.render.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));

        const source = newDiagram();
        const { container } = render(<MarkdownPreview markdown={fenced(source)} />);

        await waitFor(() => expect(mermaid.render).toHaveBeenCalled());
        expect(container.querySelector('[data-mermaid="drawing"] pre')).toHaveTextContent(source.split('\n')[0]);

        await act(async () => finish({ svg: '<svg data-drawn="late"></svg>', diagramType: 'flowchart' }));
        expect(container.querySelector('svg[data-drawn="late"]')).not.toBeNull();
    });

    it('shows why a diagram could not be drawn, in its place, with its source, and draws the rest', async () => {
        mermaid.render.mockRejectedValueOnce(new Error("Parse error on line 2:\n...A[Start] -->\nExpecting 'NODE_STRING', got 'EOF'"));

        const source = 'flowchart TD\n    A[Start] -->';
        const { container } = render(<MarkdownPreview markdown={`# Plan\n\n${fenced(source)}\n\nThen **ship**.`} />);

        await waitFor(() => expect(container.querySelector('[data-mermaid="failed"]')).not.toBeNull());

        const failed = container.querySelector('[data-mermaid="failed"]')!;

        expect(failed).toHaveTextContent('This diagram could not be drawn.');
        expect(failed).toHaveTextContent('Parse error on line 2:');
        expect(failed.querySelector('pre code')!.textContent).toBe(source);
        expect(screen.getByRole('heading', { name: 'Plan' })).toBeInTheDocument();
        expect(screen.getByText('ship').tagName).toBe('STRONG');
        expect(document.body.children).toHaveLength(1);
    });

    it('draws in mermaid’s dark theme on a dark page, and again when the page turns light', async () => {
        const source = newDiagram();
        const { container } = render(
            <div className="dark" data-testid="page">
                <MarkdownPreview markdown={fenced(source)} />
            </div>,
        );

        await waitFor(() => expect(container.querySelector('[data-mermaid="drawn"]')).not.toBeNull());
        expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }));

        act(() => screen.getByTestId('page').classList.remove('dark'));

        await waitFor(() => expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'neutral' })));
        expect(mermaid.render).toHaveBeenCalledTimes(2);
    });

    it('draws in a shadow root: laid out in the frame, shown in the root, dark when its host is', async () => {
        const { host, shadow, mount } = inShadow();
        const source = newDiagram();

        host.classList.add('dark');
        render(<MarkdownPreview markdown={fenced(source)} />, { container: mount });

        await waitFor(() => expect(shadow.querySelector('[data-mermaid="drawn"] svg')).not.toBeNull());
        // Mermaid lays out in its frame's document, and the SVG is shown in the root.
        expect((mermaid.render.mock.calls[0][2] as HTMLElement).ownerDocument).toBe(frames.windows[0].document);
        expect(shadow.querySelector('svg style')).not.toBeNull();
        expect(document.querySelector('svg')).toBeNull();
        expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }));
    });

    it('draws a diagram the Diagram button inserted, in Preview, and saves only the text', async () => {
        const onChange = vi.fn();

        render(<MarkdownEditor aria-label="Instructions" onChange={onChange} />);
        await userEvent.click(screen.getByRole('button', { name: 'Diagram' }));
        await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));

        await waitFor(() => expect(screen.getByRole('tabpanel').querySelector('[data-mermaid="drawn"] svg')).not.toBeNull());
        expect(mermaid.render).toHaveBeenCalledWith(expect.any(String), 'flowchart TD\n    A[Start] --> B[Finish]', expect.anything());
        expect(onChange).toHaveBeenLastCalledWith('```mermaid\nflowchart TD\n    A[Start] --> B[Finish]\n```');
    });

    it('draws a diagram shown again from what it drew before, without mermaid', async () => {
        const source = newDiagram();
        const first = render(<MarkdownPreview markdown={fenced(source)} />);

        await waitFor(() => expect(first.container.querySelector('[data-mermaid="drawn"]')).not.toBeNull());
        first.unmount();
        mermaid.render.mockClear();

        const again = render(<MarkdownPreview markdown={fenced(source)} />);

        await waitFor(() => expect(again.container.querySelector('[data-mermaid="drawn"]')).not.toBeNull());
        expect(mermaid.render).not.toHaveBeenCalled();
    });

    it('shows a diagram that failed to parse again from what it found before, without mermaid', async () => {
        mermaid.render.mockRejectedValueOnce(new Error('Parse error on line 2'));

        const source = `${newDiagram()} -->`;
        const first = render(<MarkdownPreview markdown={fenced(source)} />);

        await waitFor(() => expect(first.container.querySelector('[data-mermaid="failed"]')).not.toBeNull());
        first.unmount();
        mermaid.render.mockClear();

        const again = render(<MarkdownPreview markdown={fenced(source)} />);

        expect(again.container.querySelector('[data-mermaid="failed"]')).toHaveTextContent('Parse error on line 2');
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(mermaid.render).not.toHaveBeenCalled();
    });

    it('gives up on a diagram after 10 seconds, shows why, throws its frame away, and draws the diagrams after it and in the next view', async () => {
        const drawByDefault = mermaid.render.getMockImplementation()!;
        let stuckStarted: () => void = () => {};
        const started = new Promise<void>((settle) => (stuckStarted = settle));

        // Only the page's timeouts stand still, so the 10 s limit passes when the test moves the clock on, and never while a diagram draws,
        // however slow the machine. React and Testing Library keep their own tasks.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        mermaid.render.mockImplementation(async (id, source, scratch) => {
            if (source.includes('Stuck')) {
                scratch.append(scratch.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg'));
                stuckStarted();

                // A label image that never loads keeps mermaid waiting for ever.
                return new Promise(() => {});
            }

            return drawByDefault(id, source, scratch);
        });

        try {
            const first = render(<MarkdownPreview markdown={`${fenced(`${newDiagram()}\n    S[Stuck]`)}\n\n${fenced(newDiagram())}`} />);

            await started;
            expect(mermaid.render).toHaveBeenCalledTimes(1);
            expect(document.querySelectorAll('[data-mermaid-scratch]')).toHaveLength(1);

            await act(() => vi.advanceTimersByTimeAsync(10_000));
            await answered(1);

            const [stuck, after] = first.container.querySelectorAll('[data-mermaid]');

            expect(after).toHaveAttribute('data-mermaid', 'drawn');
            expect(stuck).toHaveAttribute('data-mermaid', 'failed');
            expect(stuck).toHaveTextContent('This diagram took more than 10 seconds to draw.');
            expect(document.querySelectorAll('[data-mermaid-scratch]')).toHaveLength(0);
            expect(frames.elements).toHaveLength(2);

            first.unmount();

            const next = render(<MarkdownPreview markdown={fenced(newDiagram())} />);

            await answered(2);
            expect(next.container.querySelector('[data-mermaid="drawn"]')).not.toBeNull();
        } finally {
            vi.useRealTimers();
            mermaid.render.mockImplementation(drawByDefault);
        }
    });
});

describe('the markdown entry’s sources', () => {
    /** Each file the ./markdown entry is built from that is not a test or a story. */
    const sources = ['markdown.ts', ...['components/markdown', 'lib/markdown'].flatMap((folder) =>
        readdirSync(resolve(__dirname, '../..', folder))
            .filter((name) => /\.tsx?$/.test(name) && !/\.(test|test-d|stories)\./.test(name))
            .map((name) => `${folder}/${name}`),
    )];

    it('import mermaid’s script and DOMPurify only with import(), so they are chunks of their own that load when a diagram is drawn', () => {
        const found: string[] = [];

        for (const path of sources) {
            const file = ts.createSourceFile(path, readFileSync(resolve(__dirname, '../..', path), 'utf8'), ts.ScriptTarget.Latest, true);

            for (const statement of file.statements) {
                if ((ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) && statement.moduleSpecifier) {
                    const from = (statement.moduleSpecifier as ts.StringLiteral).text;
                    const typeOnly = ts.isImportDeclaration(statement) ? statement.importClause?.isTypeOnly : statement.isTypeOnly;

                    if ((from.startsWith('mermaid') || from.startsWith('dompurify')) && !typeOnly) {
                        found.push(`${path}: ${statement.getText(file)}`);
                    }
                }
            }
        }

        expect(sources).toContain('lib/markdown/mermaid.ts');
        expect(found).toEqual([]);
        expect(readFileSync(resolve(__dirname, '../../lib/markdown/mermaid.ts'), 'utf8')).toMatch(/import\('mermaid\/dist\/mermaid\.min\.js\?raw'\)[\s\S]*import\('dompurify'\)/);
    });
});
