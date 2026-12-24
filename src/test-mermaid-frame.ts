/*
 * For tests: the diagram frame (src/lib/markdown/mermaid-frame.ts), run as a
 * browser runs it. jsdom loads no srcdoc, and gives a message neither a source
 * nor an origin, so on its own the frame would never start there. While this
 * runs, each frame the preview adds to the page runs its own scripts, read
 * from its srcdoc, in its own window, and a message between the page and a
 * frame carries its source and origin, and a copy of its data, as in a
 * browser. jsdom enforces neither the frame's sandbox nor its
 * Content-Security-Policy: tests check that both are set, and a browser
 * enforces them. Test-only: no entry imports it.
 */

export type FrameWindow = Window & typeof globalThis;

export type FramesInJsdom = {
    /** Each frame the preview added to the page, in order. */
    elements: HTMLIFrameElement[];
    /** Each frame's window, in the same order. */
    windows: FrameWindow[];
    /** What a frame was given to load: an image's src, an SVG image's href, a url() in a style. jsdom loads none. */
    loads: string[];
    /**
     * Settles once the frames have answered `count` diagrams in all, each
     * with an SVG or an error, just after the page got the last answer: an
     * event to wait on where fake timers stand the clock still.
     */
    answered: (count: number) => Promise<void>;
    stop: () => void;
};

/*
 | The timers as the harness first finds them, before a test fakes the
 | page's. jsdom runs every window's timers on the test's own, so faked
 | timers would stand still mermaid's in a frame too. A browser's frame
 | keeps its own clock: so each frame here gets these.
 */
const REAL_TIMERS = { setTimeout, clearTimeout, setInterval, clearInterval };

const SVG_IMAGES = /^(image|img|use|feimage)$/i;
const OUTSIDE_URL = /url\((?!\s*['"]?#)[^)]*\)/gi;

/** Records in `loads` each address `win` is given to load, as `src` on an image, `href` on an SVG image, or url() in a style. */
function recordLoads(win: FrameWindow, loads: string[]): void {
    const src = Object.getOwnPropertyDescriptor(win.HTMLImageElement.prototype, 'src')!;

    Object.defineProperty(win.HTMLImageElement.prototype, 'src', {
        configurable: true,
        get: src.get,
        set(value: string) {
            loads.push(`img.src ${value}`);
            src.set!.call(this, value);
        },
    });

    new win.MutationObserver((records) => {
        for (const added of records.flatMap((record) => [...record.addedNodes])) {
            if (!(added instanceof win.Element)) {
                continue;
            }

            for (const element of [added, ...added.querySelectorAll('*')]) {
                const href = element.getAttribute('href') ?? element.getAttribute('xlink:href');

                if (SVG_IMAGES.test(element.tagName) && href && !href.startsWith('#')) {
                    loads.push(`${element.tagName.toLowerCase()} ${href}`);
                }

                if (element.tagName.toLowerCase() === 'style') {
                    loads.push(...(element.textContent?.match(OUTSIDE_URL) ?? []).map((url) => `style ${url}`));
                }
            }
        }
    }).observe(win.document, { childList: true, subtree: true });
}

/** Starts `frame` as a browser would: its window measures text, its messages carry their source, and its srcdoc's scripts run. */
function start(frame: HTMLIFrameElement, prepare: ((win: FrameWindow) => void) | undefined, runScripts: boolean, frames: FramesInJsdom, answer: () => void): void {
    const win = frame.contentWindow as FrameWindow | null;

    if (!win) {
        return;
    }

    frames.elements.push(frame);
    frames.windows.push(win);

    // jsdom lays nothing out, so SVG text has no size: each text measures 40 by 16, enough for mermaid to lay a diagram out.
    const svg = win.SVGElement.prototype as unknown as Record<string, unknown>;

    svg.getBBox = () => ({ x: 0, y: 0, width: 40, height: 16 });
    svg.getComputedTextLength = () => 40;
    Object.assign(win, REAL_TIMERS);
    // A browser's window has structuredClone; jsdom's frame window does not.
    win.structuredClone ??= structuredClone;
    // jsdom loads no image, and mermaid waits for each label image to load: each says it has.
    Object.defineProperty(win.HTMLImageElement.prototype, 'complete', { configurable: true, get: () => true });
    recordLoads(win, frames.loads);
    prepare?.(win);

    const page = window;
    // What the frame's scripts see as `parent`: the page, as far as a cross-origin frame can reach it.
    const parent = {
        postMessage(data: unknown, targetOrigin: string) {
            if (targetOrigin !== '*' && targetOrigin !== page.location.origin) {
                return;
            }

            const copy = structuredClone(data);

            queueMicrotask(() => {
                page.dispatchEvent(new MessageEvent('message', { data: copy, source: win, origin: 'null' }));

                if ((copy as { kind?: unknown } | null)?.kind === 'dui-mermaid-result') {
                    answer();
                }
            });
        },
    };

    Object.defineProperty(win, 'parent', { configurable: true, get: () => parent });
    win.postMessage = ((data: unknown) => {
        const copy = structuredClone(data);

        queueMicrotask(() => win.dispatchEvent(new win.MessageEvent('message', { data: copy, source: parent as unknown as Window, origin: page.location.origin })));
    }) as Window['postMessage'];

    for (const script of runScripts ? new DOMParser().parseFromString(frame.srcdoc, 'text/html').querySelectorAll('script') : []) {
        const copy = win.document.createElement('script');

        for (const attribute of script.attributes) {
            copy.setAttribute(attribute.name, attribute.value);
        }

        copy.textContent = script.textContent;
        win.document.body.append(copy);
    }
}

/**
 * Runs each diagram frame added to the page, until `stop`. `prepare` is
 * called with each frame's window before its scripts run, to change what
 * the frame's browser does, such as an image that never loads. With
 * `runScripts: false` a frame's scripts do not run, as on a page whose own
 * policy blocks them.
 */
export function framesInJsdom(prepare?: (win: FrameWindow) => void, { runScripts = true }: { runScripts?: boolean } = {}): FramesInJsdom {
    let answers = 0;
    const waiting: { count: number; settle: () => void }[] = [];
    const answer = () => {
        answers += 1;

        for (const waiter of waiting.filter(({ count }) => count <= answers)) {
            waiting.splice(waiting.indexOf(waiter), 1);
            waiter.settle();
        }
    };
    const frames: FramesInJsdom = {
        elements: [],
        windows: [],
        loads: [],
        answered: (count) => (count <= answers ? Promise.resolve() : new Promise((settle) => waiting.push({ count, settle }))),
        stop: () => observer.disconnect(),
    };
    const observer = new MutationObserver((records) => {
        for (const added of records.flatMap((record) => [...record.addedNodes])) {
            if (added instanceof HTMLIFrameElement && added.hasAttribute('data-mermaid-scratch')) {
                start(added, prepare, runScripts, frames, answer);
            }
        }
    });

    observer.observe(document.body, { childList: true });

    return frames;
}
