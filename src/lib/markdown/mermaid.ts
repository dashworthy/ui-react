import type { DOMPurify, WindowLike } from 'dompurify';
import type { MermaidConfig } from 'mermaid';

import { DiagramError, DiagramFrame, FrameDidNotStart, TookTooLong } from './mermaid-frame';
import type { FrameFailure } from './mermaid-frame';

/*
 * Mermaid, for the markdown preview's ```mermaid blocks. It runs in a frame
 * of its own that can load nothing (mermaid-frame.ts), never in the page,
 * and what it draws is cleaned with DOMPurify before the page shows it.
 * Both are loaded only when a block is drawn, so an app that never shows one
 * never loads them. Internal: the ./markdown entry exports the preview, not
 * these.
 */

/**
 * The settings a diagram's own `%%{init}%%` directive or front matter cannot
 * change. Mermaid takes each out of a directive at any depth, so `htmlLabels`
 * here also keeps `flowchart.htmlLabels`. The CSS keys are here because
 * mermaid writes their values into the diagram's style as they are.
 */
const SECURE = [
    'secure',
    'securityLevel',
    'startOnLoad',
    'suppressErrorRendering',
    'maxTextSize',
    'maxEdges',
    'htmlLabels',
    'dompurifyConfig',
    'arrowMarkerAbsolute',
    'themeCSS',
    'themeVariables',
    'fontFamily',
    'altFontFamily',
];

/**
 * The settings every diagram is drawn with. Labels are SVG text, never
 * HTML: HTML in a label shows as the text it is, and makes no link, image or
 * form control (`strict` alone would keep most HTML). Nothing is drawn on
 * load, and a diagram that fails throws its error instead of drawing
 * mermaid's error diagram, so the preview shows the error in its own words.
 */
export const MERMAID_CONFIG = {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    secure: SECURE,
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
} as const satisfies MermaidConfig;

/**
 * Why a diagram could not be drawn, when the English is the preview's own
 * and not mermaid's or the browser's: the name of MarkdownPreview's label
 * that it shows in place of `error`.
 */
export type MermaidFailure = FrameFailure | 'diagramTookTooLong' | 'mermaidGaveNoReason';

/**
 * A drawn diagram's SVG, or why it could not be drawn. `retry` marks an
 * error worth trying again next time (mermaid did not load or start, or the
 * diagram took too long), which is not kept with the drawn diagrams.
 * `reason` names an error whose words are the preview's own.
 */
export type MermaidResult = { svg: string } | { error: string; retry?: true; reason?: MermaidFailure };

/** At most this many characters of an error are shown. */
const ERROR_LENGTH = 1000;

/** The longest mermaid may take to draw one diagram, in milliseconds, before the preview stops waiting and throws its frame away. */
export const RENDER_TIME_LIMIT = 10_000;

/** Thrown when mermaid or DOMPurify cannot be imported, such as a chunk the network dropped. */
class ImportFailed extends Error {}

/** Mermaid's single-file build and the frame's runtime, as text for the frame, and DOMPurify for the page. */
type Libraries = { mermaidScript: string; runtimeScript: string; purify: DOMPurify };

let loading: Promise<Libraries> | null = null;

/** Mermaid, the runtime and DOMPurify, imported once. An import that fails is tried again next time. */
function load(): Promise<Libraries> {
    loading ??= Promise.all([import('mermaid/dist/mermaid.min.js?raw'), import('./mermaid-frame-runtime.js?raw'), import('dompurify')])
        .then(([mermaid, runtime, purify]) => ({ mermaidScript: mermaid.default, runtimeScript: runtime.default, purify: purify.default }))
        .catch((error: unknown) => {
            loading = null;
            throw new ImportFailed(errorText(error));
        });

    return loading;
}

/**
 * The tags the cleaned SVG never holds, and what they would do. DOMPurify's
 * SVG profile keeps `a`, `image` and `feImage`; the others are outside it
 * already, and are named so that no change of profile lets them in.
 */
const FORBID_TAGS = [
    'a', // follows a link: mermaid's click and link lines make these
    'image', // loads an image
    'feImage', // loads an image, in a filter
    'foreignObject', // holds HTML
    'input', // joins the form the preview is in
    'button', // submits it
    'form',
    'iframe',
    'script',
];

/** The attributes whose value CSS reads, where a url() could load from elsewhere. */
const CSS_ATTRIBUTES = new Set(['style', 'fill', 'stroke', 'filter', 'mask', 'clip-path', 'marker-start', 'marker-mid', 'marker-end', 'cursor']);

/**
 * Each CSS function that can load from elsewhere, in any case. Those that
 * take a list of images (`image-set()`, `-webkit-image-set()`, `image()`,
 * `cross-fade()`, `-webkit-cross-fade()`) always count, as any image in the
 * list can load; `url()`, `src()` and `element()`, which point at one thing,
 * count unless that is a `#fragment` of the diagram (`url(#d-arrow)`,
 * `element(#d-other)`).
 */
const LOADS = /(?<![\w-])(?:(?:-webkit-image-set|image-set|-webkit-cross-fade|cross-fade|image)\s*\(|(?:element|src|url)\s*\((?![\s'"]*#))/gi;

/**
 * CSS with each way to load from elsewhere taken out: an `@import` goes,
 * and each function in LOADS that points anywhere but at a `#fragment` of
 * the diagram becomes a function CSS does not know, so its declaration is
 * dropped. Null for CSS with an escape in it, which could spell `url(`
 * where no pattern sees it.
 */
function cleanCss(css: string): string | null {
    if (css.includes('\\')) {
        return null;
    }

    return css.replace(/@import[^;]*;?/gi, '').replace(LOADS, 'blocked(');
}

const purifiers = new WeakMap<Window, DOMPurify>();

/** A DOMPurify of its own for `win`, so its hooks never touch the app's. */
function purifierFor(purify: DOMPurify, win: Window): DOMPurify {
    let purifier = purifiers.get(win);

    if (!purifier) {
        purifier = purify(win as unknown as WindowLike);
        purifier.addHook('uponSanitizeElement', (node, data) => {
            if (data.tagName === 'style') {
                node.textContent = cleanCss(node.textContent ?? '') ?? '';
            }
        });
        purifier.addHook('uponSanitizeAttribute', (_node, data) => {
            const name = data.attrName.toLowerCase();

            if (name.startsWith('on')) {
                data.keepAttr = false;
            } else if (name === 'href' || name === 'xlink:href') {
                data.keepAttr = data.attrValue.trim().startsWith('#');
            } else if (CSS_ATTRIBUTES.has(name) && cleanCss(data.attrValue) !== data.attrValue) {
                data.keepAttr = false;
            }
        });
        purifiers.set(win, purifier);
    }

    return purifier;
}

/**
 * Mermaid's SVG, cleaned before it is shown: no link (what it held stays),
 * image, foreignObject, form control, frame or script; no event handler; an
 * address only when it is a `#fragment` of the diagram; and no CSS that
 * loads from elsewhere. Mermaid's own shapes, text, markers and scoped
 * style stay.
 */
function clean(purify: DOMPurify, svg: string, doc: Document): string {
    return purifierFor(purify, doc.defaultView ?? window).sanitize(svg, {
        USE_PROFILES: { svg: true, svgFilters: true },
        ADD_ATTR: ['role'],
        FORBID_TAGS,
    });
}

/** `clean`, for a caller that has not loaded DOMPurify: it loads it first. */
export async function cleanSvg(svg: string, doc: Document): Promise<string> {
    const { purify } = await load();

    return clean(purify, svg, doc);
}

/** What errorText gives for an error with no words. */
const NO_REASON = 'Mermaid gave no reason.';

/** An error's text, from an Error, a mermaid parse error or anything else thrown, cut to its first 1,000 characters. */
export function errorText(error: unknown): string {
    const text =
        error instanceof Error
            ? error.message
            : typeof error === 'object' && error !== null && typeof (error as { str?: unknown }).str === 'string'
              ? (error as { str: string }).str
              : String(error);
    const trimmed = text.trim() || NO_REASON;

    return trimmed.length > ERROR_LENGTH ? `${trimmed.slice(0, ERROR_LENGTH)}…` : trimmed;
}

/** An error in mermaid's or the browser's words, named mermaidGaveNoReason when errorText found none, so the preview words that itself. */
function withReason(result: { error: string; retry?: true }): MermaidResult {
    return result.error === NO_REASON ? { ...result, reason: 'mermaidGaveNoReason' } : result;
}

let queue: Promise<unknown> = Promise.resolve();
let drawn = 0;
/** The diagrams asked for and not yet answered. */
let waiting = 0;
/** The frame diagrams are laid out in, while there are diagrams to draw. */
let frame: DiagramFrame | null = null;
/**
 * Why the frame did not start, for the diagrams still waiting when it did
 * not: each fails at once with the same error, not after a frame and a wait
 * of its own. Forgotten once none is left to draw, so the next view tries a
 * frame once more.
 */
let didNotStart: FrameDidNotStart | null = null;

function throwFrameAway(): void {
    frame?.dispose();
    frame = null;
}

/**
 * Draws one diagram, in mermaid's neutral theme or, on a dark page, its
 * dark one, and gives its SVG, cleaned, or why it could not be drawn.
 * Mermaid lays it out `width` pixels wide in the diagram frame, which is
 * added to `doc`'s body for the first diagram and removed once none is
 * left to draw. Diagrams are drawn one at a time, as mermaid's settings are
 * global. One that takes more than RENDER_TIME_LIMIT is given up on, and
 * its frame thrown away, with mermaid's own queue of renders in it, so the
 * next diagram is drawn in a new frame. When a frame does not start, the
 * diagrams waiting for it fail at once with the same error.
 */
export function renderMermaid(source: string, dark: boolean, doc: Document, width: number): Promise<MermaidResult> {
    waiting += 1;

    const task = queue.then(async (): Promise<MermaidResult> => {
        try {
            const { mermaidScript, runtimeScript, purify } = await load();

            if (didNotStart) {
                return { error: didNotStart.message, retry: true, reason: didNotStart.reason };
            }

            if (frame?.doc !== doc) {
                throwFrameAway();
                frame = new DiagramFrame(doc, mermaidScript, runtimeScript);
            }

            drawn += 1;

            const svg = await frame.draw({ id: `ui-mermaid-${drawn}`, source, width, config: { ...MERMAID_CONFIG, theme: dark ? 'dark' : 'neutral' } }, RENDER_TIME_LIMIT);

            return { svg: clean(purify, svg, doc) };
        } catch (error) {
            if (error instanceof DiagramError) {
                return withReason({ error: errorText(error) });
            }

            throwFrameAway();

            if (error instanceof TookTooLong) {
                return { error: `This diagram took more than ${RENDER_TIME_LIMIT / 1000} seconds to draw.`, retry: true, reason: 'diagramTookTooLong' };
            }

            if (error instanceof FrameDidNotStart) {
                didNotStart = error;

                return { error: error.message, retry: true, reason: error.reason };
            }

            return withReason({ error: error instanceof ImportFailed ? error.message : errorText(error), retry: true });
        } finally {
            waiting -= 1;

            if (waiting === 0) {
                throwFrameAway();
                didNotStart = null;
            }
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
