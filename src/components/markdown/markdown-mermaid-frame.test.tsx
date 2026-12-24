import { act, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { framesInJsdom } from '../../test-mermaid-frame';
import type { FramesInJsdom } from '../../test-mermaid-frame';
import { MarkdownPreview } from './markdown-preview';

/*
 * The preview with mermaid itself, laid out in its frame. Mermaid loads
 * what a diagram names while it lays it out: here, nothing of that may
 * reach the page, and the frame it reaches loads nothing in a browser. jsdom
 * loads nothing, so the page is watched for what would load: an image's
 * src, an SVG image's href, and url() in a style.
 */
const pageLoads: string[] = [];
const imageSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
const pageObserver = new MutationObserver((records) => {
    for (const added of records.flatMap((record) => [...record.addedNodes])) {
        if (!(added instanceof Element)) {
            continue;
        }

        for (const element of [added, ...added.querySelectorAll('*')]) {
            const href = element.getAttribute('href') ?? element.getAttribute('xlink:href');

            if (/^(image|img|use|feimage)$/i.test(element.tagName) && href && !href.startsWith('#')) {
                pageLoads.push(`${element.tagName.toLowerCase()} ${href}`);
            }

            if (element.tagName.toLowerCase() === 'style') {
                pageLoads.push(...(element.textContent?.match(/url\((?!\s*['"]?#)[^)]*\)/gi) ?? []).map((url) => `style ${url}`));
            }
        }
    }
});

let frames: FramesInJsdom | null = null;
const svgProto = SVGElement.prototype as unknown as Record<string, unknown>;
const kept = { getBBox: svgProto.getBBox, getComputedTextLength: svgProto.getComputedTextLength };

beforeAll(() => {
    // Text measures in the page too, so that a mermaid laying a diagram out in the page would get as far as loading what it names.
    svgProto.getBBox = () => ({ x: 0, y: 0, width: 40, height: 16 });
    svgProto.getComputedTextLength = () => 40;
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        get: imageSrc.get,
        set(value: string) {
            pageLoads.push(`img.src ${value}`);
            imageSrc.set!.call(this, value);
        },
    });
    pageObserver.observe(document, { childList: true, subtree: true });
});

afterAll(() => {
    Object.assign(svgProto, kept);
    pageObserver.disconnect();
    Object.defineProperty(HTMLImageElement.prototype, 'src', imageSrc);
});

afterEach(() => {
    frames?.stop();
    frames = null;
    pageLoads.length = 0;
    vi.useRealTimers();
    delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
    document.body.replaceChildren();
});

const fenced = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``;
/**
 * Waits, in act, until the frames have answered `count` diagrams, and the
 * preview has drawn what they gave: an answer reaches the preview through a
 * few promises, all settled a task later.
 */
const answered = (count: number) =>
    act(async () => {
        await frames!.answered(count);
        await new Promise((settle) => setImmediate(settle));
    });
const settled = (container: HTMLElement) => container.querySelectorAll('[data-mermaid="drawn"], [data-mermaid="failed"]');

/**
 * What a diagram can name for mermaid to load, each a way the review found
 * it fetched while laying the diagram out, and the address mermaid gives
 * the frame for it in jsdom (KaTeX, which jsdom cannot run, gives none).
 */
const VECTORS: [string, string, string | null][] = [
    ['a flowchart image shape', 'flowchart TD\n    A@{ img: "http://127.0.0.2/shape.png", label: "Logo" }', 'img.src http://127.0.0.2/shape.png'],
    ['an image shape on the page’s own site, which would send the viewer’s cookies', 'flowchart TD\n    A@{ img: "/logout", label: "Out" }', 'img.src /logout'],
    ['a sequence participant’s icon', 'sequenceDiagram\n    participant A\n    properties A: {"icon": "http://127.0.0.2/icon.png"}\n    A->>A: hi', 'image http://127.0.0.2/icon.png'],
    ['KaTeX beside an image in a sequence message', "sequenceDiagram\n    A->>B: $$x$$ <img src='http://127.0.0.2/katex.png'>", null],
    ['KaTeX beside an image in a class label', 'classDiagram\n    class A["$$x$$ <img src=\'http://127.0.0.2/class.png\'>"]', null],
    ['a state diagram’s classDef with url()', 'stateDiagram-v2\n    s1:::x --> s2\n    classDef x mask-image:url(//127.0.0.2/mask.png)', 'style url("//127.0.0.2/mask.png")'],
];

describe('the frame mermaid lays diagrams out in', () => {
    it.each(VECTORS)('gives the page nothing to load for %s: mermaid tries it only in the frame', async (_name, source, inFrame) => {
        frames = framesInJsdom();

        const { container } = render(<MarkdownPreview markdown={`${fenced(source)}\n\nAfter.`} />);

        await waitFor(() => expect(settled(container)).toHaveLength(1));

        expect(pageLoads).toEqual([]);
        expect(container.querySelectorAll('[data-mermaid] img, [data-mermaid] image, [data-mermaid] [href], [data-mermaid] [*|href]')).toHaveLength(0);
        expect(container).toHaveTextContent('After.');

        if (inFrame) {
            // Mermaid did try to load it, in the frame, where a browser's policy for the frame stops it.
            expect(frames.loads).toContain(inFrame);
        }
    });

    it('has an origin of its own and a policy that lets nothing load, and is gone once the diagrams are drawn', async () => {
        frames = framesInJsdom();

        const added: HTMLIFrameElement[] = [];
        const watch = new MutationObserver((records) => added.push(...records.flatMap((record) => [...record.addedNodes]).filter((node) => node instanceof HTMLIFrameElement)));

        watch.observe(document.body, { childList: true });

        const { container } = render(<MarkdownPreview markdown={`${fenced('flowchart LR\n    A[Plan] --> B[Build]')}\n\n${fenced('flowchart LR\n    C[Test] --> D[Ship]')}`} />);

        await waitFor(() => expect(container.querySelectorAll('[data-mermaid="drawn"]')).toHaveLength(2));
        watch.disconnect();

        // One frame drew both, and left the page once it had.
        expect(added).toHaveLength(1);

        const [frame] = added;

        expect(frame.isConnected).toBe(false);
        expect(document.querySelectorAll('iframe')).toHaveLength(0);
        // Scripts, and nothing else: no allow-same-origin, so the frame's origin is opaque, with no cookies and no reach into the page.
        expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
        expect(frame).toHaveAttribute('aria-hidden', 'true');
        expect(frame).toHaveAttribute('tabindex', '-1');

        const inside = new DOMParser().parseFromString(frame.srcdoc, 'text/html');
        const policy = inside.head.firstElementChild!;
        const directives = new Map(
            policy
                .getAttribute('content')!
                .split(';')
                .map((directive) => directive.trim().split(/\s+/))
                .map(([name, ...values]) => [name, values.join(' ')]),
        );
        const scripts = [...inside.querySelectorAll('script')];
        const nonce = /^'nonce-([\w+/=-]{16,})'$/.exec(directives.get('script-src') ?? '')?.[1];

        // The policy comes first, before anything that could load.
        expect(policy.tagName).toBe('META');
        expect(policy.getAttribute('http-equiv')).toBe('Content-Security-Policy');
        expect(Object.fromEntries([...directives].filter(([name]) => name !== 'script-src'))).toEqual({
            'default-src': "'none'",
            'style-src': "'unsafe-inline'",
            'img-src': "'none'",
            'font-src': "'none'",
            'connect-src': "'none'",
            'media-src': "'none'",
            'object-src': "'none'",
            'frame-src': "'none'",
            'worker-src': "'none'",
            'form-action': "'none'",
            'base-uri': "'none'",
        });
        // Only the frame's own two scripts run: mermaid, and what lays a diagram out with it. Neither loads from anywhere.
        expect(nonce).toBeDefined();
        expect(scripts).toHaveLength(2);
        expect(scripts.map((script) => [script.getAttribute('nonce'), script.hasAttribute('src')])).toEqual([
            [nonce, false],
            [nonce, false],
        ]);
        expect(inside.querySelectorAll('[src], [href], link, img, image, iframe, object, embed')).toHaveLength(0);
    });

    it('gives up on a diagram that never finishes after 10 seconds, and draws the diagram after it, and the next view’s, in a new frame', async () => {
        let stuckStarted: () => void = () => {};
        const started = new Promise<void>((settle) => (stuckStarted = settle));
        // An image shape whose image never loads: its decode never settles, so mermaid, and its own queue of renders, wait for ever.
        const never = () => new Promise<void>(() => {});

        HTMLImageElement.prototype.decode = never;
        frames = framesInJsdom((win) => {
            win.HTMLImageElement.prototype.decode = () => {
                stuckStarted();

                return never();
            };
        });
        // Only the page's timeouts stand still, so the 10 s limit passes when the test moves the clock on, and never while mermaid works,
        // however slow the machine. React and Testing Library keep their own tasks.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const first = render(<MarkdownPreview markdown={`${fenced('flowchart TD\n    A@{ img: "http://127.0.0.2/never.png", label: "Stuck" }')}\n\n${fenced('flowchart LR\n    P[Plan] --> Q[Build]')}`} />);

        // Mermaid has started on the stuck diagram, in the frame, and waits for its image.
        await started;
        expect(frames.loads).toContain('img.src http://127.0.0.2/never.png');
        await act(() => vi.advanceTimersByTimeAsync(10_000));
        await answered(1);

        const [stuck, after] = first.container.querySelectorAll('[data-mermaid]');

        expect(stuck).toHaveAttribute('data-mermaid', 'failed');
        expect(stuck).toHaveTextContent('This diagram took more than 10 seconds to draw.');
        expect(after).toHaveAttribute('data-mermaid', 'drawn');
        expect(after.querySelector('svg')).toHaveTextContent(/Plan[\s\S]*Build/);
        first.unmount();

        const next = render(<MarkdownPreview markdown={fenced('flowchart LR\n    X[Next page] --> Y[Diagram]')} />);

        await answered(2);
        expect(next.container.querySelector('[data-mermaid="drawn"] svg')).toHaveTextContent(/Next page[\s\S]*Diagram/);
        // The stuck diagram's frame was thrown away with mermaid's queue in it.
        expect(frames.windows.length).toBeGreaterThanOrEqual(2);
        expect(pageLoads).toEqual([]);
        expect(document.querySelectorAll('iframe')).toHaveLength(0);
    });
});
