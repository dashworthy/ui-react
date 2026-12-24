import type { MermaidConfig } from 'mermaid';

/*
 * The frame diagrams are laid out in. While mermaid lays a diagram out it
 * loads what the diagram names (an image shape's image, a participant's
 * icon, an image beside KaTeX, a url() in a classDef), before anything it
 * draws can be cleaned. So mermaid never runs in the page: it runs in an
 * iframe of its own, which
 *
 * - is sandboxed with scripts alone, so its origin is opaque: it has no
 *   cookies, no storage and no reach into the page, and can submit no form,
 *   open no popup and navigate no other frame;
 * - holds a Content-Security-Policy, before anything else in it, that lets
 *   it load nothing at all: no image, font, stylesheet, fetch, frame or
 *   worker, and no script but its own two, by a nonce;
 * - talks to the page on a channel of its own: once the frame says it is
 *   ready, by a message the page takes only from that frame and only from an
 *   opaque origin, the page hands it one end of a MessageChannel. Each job
 *   and each answer then goes on that channel, where no other listener on
 *   the page hears mermaid's SVG before it is cleaned. The page sends one
 *   diagram at a time, and takes back an answer only in the shape it
 *   expects, and only for the diagram it sent.
 *
 * Its document is a srcdoc of mermaid's single-file build and
 * mermaid-frame-runtime.js. Internal: the ./markdown entry exports neither.
 */

/** Scripts run, and nothing else is allowed: without allow-same-origin the frame's origin is opaque. */
export const FRAME_SANDBOX = 'allow-scripts';

/** The longest the frame may take to start, in milliseconds: from being added to the page until mermaid is ready in it. */
export const FRAME_START_LIMIT = 20_000;

const JOB = 'dui-mermaid-job';
const READY = 'dui-mermaid-ready';
const PORT = 'dui-mermaid-port';
const RESULT = 'dui-mermaid-result';

/**
 * The frame's policy. Everything is 'none' but the frame's own two scripts,
 * allowed by their nonce, and inline style: mermaid writes a <style> and
 * style attributes into each diagram, which lay its labels out. With images,
 * fonts and stylesheets refused, that style can load nothing.
 */
export function framePolicy(nonce: string): string {
    return [
        "default-src 'none'",
        `script-src 'nonce-${nonce}'`,
        "style-src 'unsafe-inline'",
        "img-src 'none'",
        "font-src 'none'",
        "connect-src 'none'",
        "media-src 'none'",
        "object-src 'none'",
        "frame-src 'none'",
        "worker-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
    ].join('; ');
}

/** What would end a script in the srcdoc early, or change it: a script tag, or a NUL, which the HTML parser replaces. */
const ENDS_A_SCRIPT = /<\/?script|\0/i;

/** Text for an HTML attribute's value in double quotes. */
const attribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * The frame's document: its policy first, then mermaid's script and the
 * runtime, each inline with the nonce. `origin` is the page's, which the
 * runtime answers. Throws if either script holds what would end it early.
 */
export function frameDocument(mermaidScript: string, runtimeScript: string, nonce: string, origin: string): string {
    if (ENDS_A_SCRIPT.test(mermaidScript) || ENDS_A_SCRIPT.test(runtimeScript)) {
        throw new FrameDidNotStart('This version of mermaid cannot be put in the diagram frame: its script holds a script tag.', 'mermaidHoldsScriptTag');
    }

    return [
        '<!doctype html><html><head>',
        `<meta http-equiv="Content-Security-Policy" content="${attribute(framePolicy(nonce))}">`,
        '</head><body>',
        `<script nonce="${nonce}">${mermaidScript}</script>`,
        `<script nonce="${nonce}" data-origin="${attribute(origin === 'null' ? '*' : origin)}">${runtimeScript}</script>`,
        '</body></html>',
    ].join('');
}

/** A nonce no one can guess: 16 random bytes, in hex. */
function newNonce(): string {
    return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Why the frame did not start, by the name of MarkdownPreview's label for it, which the preview shows in place of the English. */
export type FrameFailure = 'frameDidNotStart' | 'frameRemoved' | 'mermaidDidNotStart' | 'mermaidHoldsScriptTag';

/** The frame did not start: it took longer than FRAME_START_LIMIT, or mermaid did not load in it. */
export class FrameDidNotStart extends Error {
    readonly reason: FrameFailure;

    constructor(message: string, reason: FrameFailure) {
        super(message);
        this.reason = reason;
    }
}

/** A diagram took longer than the limit it was given. */
export class TookTooLong extends Error {}

/** Mermaid's own error for a diagram, such as a parse error, from the frame. */
export class DiagramError extends Error {}

/** One diagram for the frame to lay out: mermaid's id for it, its source, the width to lay it out at, and mermaid's settings. */
export type FrameJob = { id: string; source: string; width: number; config: MermaidConfig };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** A diagram frame in `doc`'s body, hidden, that lays out one diagram at a time until it is disposed of. */
export class DiagramFrame {
    readonly doc: Document;
    private readonly element: HTMLIFrameElement;
    private readonly started: Promise<void>;
    private start!: { resolve: () => void; reject: (error: Error) => void };
    private startTimer: ReturnType<typeof setTimeout> | undefined;
    /** The page's end of the frame's channel, once the frame is ready. */
    private port: MessagePort | null = null;
    private waiting: { id: string; resolve: (svg: string) => void; reject: (error: Error) => void } | null = null;

    constructor(doc: Document, mermaidScript: string, runtimeScript: string) {
        this.doc = doc;
        this.element = doc.createElement('iframe');
        this.started = new Promise((resolve, reject) => {
            this.start = { resolve, reject };
        });
        // A frame thrown away before its first job leaves no unhandled rejection; draw still sees it.
        this.started.catch(() => {});

        const html = frameDocument(mermaidScript, runtimeScript, newNonce(), doc.defaultView?.location.origin ?? 'null');

        this.element.setAttribute('sandbox', FRAME_SANDBOX);
        this.element.setAttribute('aria-hidden', 'true');
        this.element.setAttribute('referrerpolicy', 'no-referrer');
        this.element.tabIndex = -1;
        this.element.title = 'Diagram layout';
        this.element.dataset.mermaidScratch = '';
        // In the viewport, but transparent and under the page: a browser throttles the timers of a cross-origin frame it sees as hidden or off the screen.
        Object.assign(this.element.style, { position: 'fixed', top: '0', left: '0', width: '16px', height: '16px', border: '0', opacity: '0', pointerEvents: 'none', zIndex: '-1' });
        this.element.srcdoc = html;
        this.startTimer = setTimeout(() => this.start.reject(new FrameDidNotStart('The diagram frame did not start.', 'frameDidNotStart')), FRAME_START_LIMIT);
        doc.defaultView?.addEventListener('message', this.listen);
        doc.body.append(this.element);
    }

    /**
     * Takes the frame's ready from this frame alone, from its opaque origin,
     * and hands it its end of the channel. The page listens for nothing
     * more by message.
     */
    private readonly listen = (event: MessageEvent) => {
        const data: unknown = event.data;
        const frame = this.element.contentWindow;

        if (frame === null || event.source !== frame || event.origin !== 'null' || !isRecord(data) || data.kind !== READY) {
            return;
        }

        this.doc.defaultView?.removeEventListener('message', this.listen);
        clearTimeout(this.startTimer);

        if (typeof data.error === 'string') {
            this.start.reject(new FrameDidNotStart(data.error, 'mermaidDidNotStart'));

            return;
        }

        const channel = new MessageChannel();

        this.port = channel.port1;
        this.port.onmessage = this.answer;
        frame.postMessage({ kind: PORT, port: channel.port2 }, '*', [channel.port2]);
        this.start.resolve();
    };

    /** Takes an answer on the channel in a shape the frame sends, and only for the diagram it was sent. */
    private readonly answer = (event: MessageEvent) => {
        const data: unknown = event.data;

        if (!isRecord(data) || data.kind !== RESULT || this.waiting === null || data.id !== this.waiting.id) {
            return;
        }

        if (typeof data.svg === 'string' && !('error' in data)) {
            this.waiting.resolve(data.svg);
        } else if (typeof data.error === 'string' && !('svg' in data)) {
            this.waiting.reject(new DiagramError(data.error));
        }
    };

    /**
     * Lays one diagram out, once the frame has started, and gives mermaid's
     * SVG, not yet cleaned. Rejects with mermaid's DiagramError, with
     * FrameDidNotStart, or with TookTooLong after `limit` milliseconds.
     */
    async draw(job: FrameJob, limit: number): Promise<string> {
        await this.started;

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.waiting = null;
                reject(new TookTooLong());
            }, limit);
            const settle = () => {
                clearTimeout(timer);
                this.waiting = null;
            };

            this.waiting = {
                id: job.id,
                resolve: (svg) => {
                    settle();
                    resolve(svg);
                },
                reject: (error) => {
                    settle();
                    reject(error);
                },
            };
            this.port?.postMessage({ kind: JOB, ...job });
        });
    }

    /** Removes the frame from the page, with mermaid and anything still running in it. */
    dispose(): void {
        clearTimeout(this.startTimer);
        this.doc.defaultView?.removeEventListener('message', this.listen);
        this.port?.close();
        this.port = null;
        this.element.remove();
        this.start.reject(new FrameDidNotStart('The diagram frame was removed.', 'frameRemoved'));
    }
}
