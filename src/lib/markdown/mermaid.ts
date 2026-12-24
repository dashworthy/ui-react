import type { DOMPurify, WindowLike } from 'dompurify';
import type { Mermaid, MermaidConfig } from 'mermaid';

/*
 * Mermaid, for the markdown preview's ```mermaid blocks. It is imported
 * only when a block is drawn, so an app that never shows one never loads
 * it, and DOMPurify, which cleans what it draws, with it. Internal: the
 * ./markdown entry exports the preview, not these.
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
    'textPlacement',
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
 * form control (`strict` alone would keep most HTML). A journey's labels are
 * SVG text too, as its default puts them in a foreignObject. Nothing is
 * drawn on load, and a diagram that fails throws its error instead of
 * drawing mermaid's error diagram, so the preview shows the error in its own
 * words.
 */
export const MERMAID_CONFIG = {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    journey: { textPlacement: 'tspan' },
    secure: SECURE,
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
} as const satisfies MermaidConfig;

/**
 * A drawn diagram's SVG, or why it could not be drawn. `retry` marks an
 * error worth trying again next time (mermaid did not load, or took too
 * long), which is not kept with the drawn diagrams.
 */
export type MermaidResult = { svg: string } | { error: string; retry?: true };

/** At most this many characters of an error are shown. */
const ERROR_LENGTH = 1000;

/** The longest mermaid may take to draw one diagram, in milliseconds, before the preview stops waiting. */
export const RENDER_TIME_LIMIT = 10_000;

/** Thrown when mermaid or DOMPurify cannot be imported, such as a chunk the network dropped. */
class ImportFailed extends Error {}

type Libraries = { mermaid: Mermaid; purify: DOMPurify };

let loading: Promise<Libraries> | null = null;

/** Mermaid and DOMPurify, imported once. An import that fails is tried again next time. */
function load(): Promise<Libraries> {
    loading ??= Promise.all([import('mermaid'), import('dompurify')])
        .then(([mermaid, purify]) => ({ mermaid: mermaid.default, purify: purify.default }))
        .catch((error: unknown) => {
            loading = null;
            throw new ImportFailed(errorText(error));
        });

    return loading;
}

/** The tags the cleaned SVG never holds, though DOMPurify's SVG profile would keep some, and what they would do. */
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
 * CSS with each way to load from elsewhere taken out: an `@import` goes,
 * and a `url()` that is not a `#fragment` of the diagram, or an
 * `image-set()`, becomes a function CSS does not know, so that declaration
 * is dropped. Null for CSS with an escape in it, which could spell `url(`
 * where no pattern sees it.
 */
function cleanCss(css: string): string | null {
    if (css.includes('\\')) {
        return null;
    }

    return css
        .replace(/@import[^;]*;?/gi, '')
        .replace(/url\((?!\s*['"]?#)/gi, 'blocked(')
        .replace(/image-set\(/gi, 'blocked(');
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
 * The elements mermaid adds to the body itself, outside the element it lays
 * out in: the mindmap and architecture layouts' #cy, which they remove only
 * when they draw, a tooltip, and the element a render with no container
 * makes.
 */
const MERMAID_LEFTOVERS = '#cy, .mermaidTooltip, [id^="dui-mermaid-"]';

class TookTooLong extends Error {}

/** `promise`, or a TookTooLong after `limit` milliseconds. */
function within<T>(promise: Promise<T>, limit: number): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new TookTooLong()), limit);

        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error: unknown) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

/**
 * Draws one diagram, in mermaid's neutral theme or, on a dark page, its
 * dark one, and gives its SVG, cleaned, or why it could not be drawn.
 * Mermaid lays it out in a hidden element of `doc`'s body, which is removed
 * after, with anything mermaid put in the body itself, whether it drew,
 * failed or took too long. Diagrams are drawn one at a time, as mermaid's
 * settings are global; one that takes more than RENDER_TIME_LIMIT is given
 * up on, so the next is drawn.
 */
export function renderMermaid(source: string, dark: boolean, doc: Document, width: number): Promise<MermaidResult> {
    const task = queue.then(async (): Promise<MermaidResult> => {
        const before = new Set(doc.body.children);
        const scratch = scratchIn(doc, width > 0 ? width : 800);

        try {
            const { mermaid, purify } = await load();

            mermaid.initialize({ ...MERMAID_CONFIG, theme: dark ? 'dark' : 'neutral' });
            drawn += 1;

            const { svg } = await within(mermaid.render(`ui-mermaid-${drawn}`, source, scratch), RENDER_TIME_LIMIT);

            return { svg: clean(purify, svg, doc) };
        } catch (error) {
            if (error instanceof TookTooLong) {
                return { error: `This diagram took more than ${RENDER_TIME_LIMIT / 1000} seconds to draw.`, retry: true };
            }

            return error instanceof ImportFailed ? { error: error.message, retry: true } : { error: errorText(error) };
        } finally {
            scratch.remove();

            for (const element of [...doc.body.children]) {
                if (!before.has(element) && element.matches(MERMAID_LEFTOVERS)) {
                    element.remove();
                }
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
