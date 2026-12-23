import type { Mermaid, MermaidConfig } from 'mermaid';

/*
 * Mermaid, for the markdown preview's ```mermaid blocks. It is imported
 * only when a block is drawn, so an app that never shows one never loads
 * it. Internal: the ./markdown entry exports the preview, not these.
 */

/**
 * The settings every diagram is drawn with. `strict` HTML-escapes the
 * labels, turns click handlers off and sanitises the SVG, and a diagram's
 * own init directive cannot change it. Nothing is drawn on load, and a
 * diagram that fails throws its error instead of drawing mermaid's error
 * diagram, so the preview shows the error in its own words.
 */
export const MERMAID_CONFIG = {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
} as const satisfies MermaidConfig;

/** A drawn diagram's SVG, or why it could not be drawn. */
export type MermaidResult = { svg: string } | { error: string };

/** At most this many characters of an error are shown. */
const ERROR_LENGTH = 1000;

let loading: Promise<Mermaid> | null = null;

/** Mermaid, imported once. An import that fails, such as a chunk the network dropped, is tried again next time. */
function load(): Promise<Mermaid> {
    loading ??= import('mermaid')
        .then((module) => module.default)
        .catch((error: unknown) => {
            loading = null;
            throw error;
        });

    return loading;
}

/** An error's text, from an Error, a mermaid parse error or anything else thrown, cut to its first 1,000 characters. */
export function errorText(error: unknown): string {
    const text =
        error instanceof Error
            ? error.message
            : typeof error === 'object' && error !== null && typeof (error as { str?: unknown }).str === 'string'
              ? (error as { str: string }).str
              : String(error);
    const trimmed = text.trim() || 'Mermaid gave no reason.';

    return trimmed.length > ERROR_LENGTH ? `${trimmed.slice(0, ERROR_LENGTH)}…` : trimmed;
}

let queue: Promise<unknown> = Promise.resolve();
let drawn = 0;

/**
 * A hidden element at the end of the document's body, `width` pixels wide,
 * for mermaid to lay a diagram out in. Mermaid finds its own elements by id
 * in the document, so it cannot lay a diagram out inside a shadow root; the
 * SVG it gives back is shown there instead.
 */
function scratchIn(doc: Document, width: number): HTMLElement {
    const scratch = doc.createElement('div');

    scratch.setAttribute('aria-hidden', 'true');
    scratch.dataset.mermaidScratch = '';
    Object.assign(scratch.style, { position: 'absolute', top: '0', left: '-10000px', width: `${width}px`, visibility: 'hidden' });
    doc.body.append(scratch);

    return scratch;
}

/**
 * Draws one diagram, in mermaid's neutral theme or, on a dark page, its
 * dark one, and gives its SVG, or why it could not be drawn. Mermaid lays
 * it out in a hidden element of `doc`'s body, removed after, whether it
 * drew or not. Diagrams are drawn one at a time, as mermaid's settings are
 * global.
 */
export function renderMermaid(source: string, dark: boolean, doc: Document, width: number): Promise<MermaidResult> {
    const task = queue.then(async (): Promise<MermaidResult> => {
        const scratch = scratchIn(doc, width > 0 ? width : 800);

        try {
            const mermaid = await load();

            mermaid.initialize({ ...MERMAID_CONFIG, theme: dark ? 'dark' : 'neutral' });
            drawn += 1;

            const { svg } = await mermaid.render(`ui-mermaid-${drawn}`, source, scratch);

            return { svg };
        } catch (error) {
            return { error: errorText(error) };
        } finally {
            scratch.remove();
        }
    });

    queue = task;

    return task;
}

/** The diagrams drawn already, by theme and source, newest last: a preview shown again draws at once. */
const drawnBefore = new Map<string, MermaidResult>();
const KEEP = 50;

export const mermaidKey = (source: string, dark: boolean) => `${dark ? 'dark' : 'light'}\u0000${source}`;

export function cachedMermaid(key: string): MermaidResult | undefined {
    return drawnBefore.get(key);
}

export function keepMermaid(key: string, result: MermaidResult): void {
    drawnBefore.delete(key);
    drawnBefore.set(key, result);

    if (drawnBefore.size > KEEP) {
        const [oldest] = drawnBefore.keys();

        drawnBefore.delete(oldest!);
    }
}

/** Whether `element` is on a dark page: inside a .dark element, or in a shadow root whose host is, at any depth. */
export function isDark(element: Element): boolean {
    for (let at: Element | null = element; at; ) {
        if (at.closest('.dark')) {
            return true;
        }

        const root = at.getRootNode();

        at = typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root.host : null;
    }

    return false;
}

/** Calls `onChange` when a class changes on `element` or on any element round it, through shadow roots. */
export function watchClasses(element: Element, onChange: () => void): () => void {
    const observer = new MutationObserver(onChange);

    for (let at: Element | null = element; at; ) {
        observer.observe(at, { attributes: true, attributeFilter: ['class'] });

        const parent: ParentNode | null = at.parentNode;

        at = parent instanceof Element ? parent : typeof ShadowRoot !== 'undefined' && parent instanceof ShadowRoot ? parent.host : null;
    }

    return () => observer.disconnect();
}
