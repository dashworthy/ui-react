import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inShadow } from '../../test-shadow';
import { framesInJsdom } from '../../test-mermaid-frame';
import type { FramesInJsdom } from '../../test-mermaid-frame';
import { cachedMermaid, cleanSvg, errorText, isDark, keepMermaid, mermaidKey, RENDER_TIME_LIMIT, watchClasses } from './mermaid';
import type { renderMermaid as RenderMermaid } from './mermaid';
import { DiagramFrame, FRAME_SANDBOX, FRAME_START_LIMIT, FrameDidNotStart, frameDocument, framePolicy } from './mermaid-frame';

/*
 * Mermaid stands in here, in the diagram frame: its script, as the frame
 * gets it, sets the frame's `mermaid` to `standIn`, which each frame is
 * given. Its first import fails, as a chunk the network dropped would;
 * after that, `stand.render` draws, and a test can change it, or the script.
 */
const stand = vi.hoisted(() => ({
    failNext: true,
    script: 'window.mermaid = window.mermaidStandIn;',
    themes: [] as string[],
    theme: '',
    render: async (id: string, _source: string, _scratch: Element): Promise<{ svg: string }> => ({ svg: `<svg id="${id}"></svg>` }),
}));
const drawByDefault = stand.render;
const STAND_IN = stand.script;

vi.mock('mermaid/dist/mermaid.min.js?raw', () => {
    if (stand.failNext) {
        stand.failNext = false;
        throw new Error('Failed to fetch the mermaid chunk');
    }

    return {
        get default() {
            return stand.script;
        },
    };
});

const standIn = {
    initialize: (config: { theme: string }) => {
        stand.theme = config.theme;
    },
    render: (id: string, source: string, scratch: Element) => {
        stand.themes.push(stand.theme);

        return stand.render(id, source, scratch);
    },
};

let frames: FramesInJsdom;
const giveStandIn = (win: Window) => Object.assign(win, { mermaidStandIn: standIn });
/** The module's renderMermaid, from a new copy of the module for each test. */
let renderMermaid: typeof RenderMermaid;

beforeEach(async () => {
    frames = framesInJsdom(giveStandIn);
    // A new copy for each test, so a frame or a queue of diagrams that a failed test left behind never reaches the next.
    renderMermaid = await freshRender();
});

afterEach(() => {
    frames.stop();
    stand.render = drawByDefault;
    stand.script = STAND_IN;
    stand.themes = [];
    vi.useRealTimers();
    document.body.replaceChildren();
});

const SOURCE = 'flowchart TD\n    A --> B';
/** An event a test can wait on, and the call that fires it. */
function signal(): { fire: () => void; happened: Promise<void> } {
    let fire: () => void = () => {};
    const happened = new Promise<void>((settle) => (fire = settle));

    return { fire, happened };
}
const frameIn = () => document.querySelector<HTMLIFrameElement>('iframe[data-mermaid-scratch]');
/** Waits, a promise step at a time so a faked clock stays where it is, until the page has added its `count`th frame, and gives it. */
async function frameAdded(count = 1): Promise<HTMLIFrameElement> {
    for (let step = 0; step < 100 && frames.elements.length < count; step++) {
        await Promise.resolve();
    }

    expect(frames.elements).toHaveLength(count);

    return frames.elements[count - 1];
}
/** Waits until the page has handed its frame the channel, and gives the frame's end of it. */
async function portGiven(): Promise<MessagePort> {
    for (let step = 0; step < 100 && frames.ports.length === 0; step++) {
        await Promise.resolve();
    }

    expect(frames.ports).toHaveLength(1);

    return frames.ports[0];
}
/** The next message on `port`, as the frame's runtime would get it. */
const nextMessage = (port: MessagePort) => new Promise<unknown>((settle) => (port.onmessage = (event) => settle(event.data)));
/** renderMermaid from a new copy of the module, which imports mermaid's script again, as `stand.script` has it now. */
async function freshRender() {
    vi.resetModules();

    return (await import('./mermaid')).renderMermaid;
}

describe('renderMermaid', () => {
    it('says so when mermaid cannot be loaded, to be tried again, and tries the import again next time', async () => {
        // Vitest wraps the factory's throw in its own message, so only an error's presence is checked.
        expect(await renderMermaid(SOURCE, false, document, 0)).toEqual({ error: expect.any(String), retry: true });
        expect(await renderMermaid(SOURCE, false, document, 0)).toEqual({ svg: expect.stringMatching(/^<svg id="ui-mermaid-\d+">/) });
        expect(document.body.children).toHaveLength(0);
    });

    it('gives a diagram mermaid cannot read as an error to keep, not to try again', async () => {
        stand.render = () => Promise.reject(new Error('Parse error on line 2'));

        expect(await renderMermaid(SOURCE, false, document, 0)).toEqual({ error: 'Parse error on line 2' });
    });

    it('says, with a reason the preview words itself, when mermaid gives an error with no words', async () => {
        stand.render = () => Promise.reject(new Error('  '));

        expect(await renderMermaid(SOURCE, false, document, 0)).toEqual({ error: 'Mermaid gave no reason.', reason: 'mermaidGaveNoReason' });
    });

    it('lays a diagram out in the frame, as wide as asked, and removes the frame once no diagram is left to draw', async () => {
        let scratch: HTMLElement | null = null;

        stand.render = async (id, _source, element) => {
            scratch = element as HTMLElement;

            return { svg: `<svg id="${id}"></svg>` };
        };

        await renderMermaid(SOURCE, false, document, 640);

        const [frame] = frames.elements;

        expect(frame.getAttribute('sandbox')).toBe(FRAME_SANDBOX);
        expect(scratch!.ownerDocument).toBe(frames.windows[0].document);
        expect(scratch!.style.width).toBe('640px');
        expect(frame.isConnected).toBe(false);
        expect(document.body.children).toHaveLength(0);
    });

    it('stops waiting for a diagram after 10 seconds, throws its frame away, and draws the next in a new one', async () => {
        await renderMermaid(SOURCE, false, document, 0);
        vi.useFakeTimers();

        const started = signal();

        stand.render = (id, source) => {
            if (!source.includes('Stuck')) {
                return drawByDefault(id, source, document.body);
            }

            started.fire();

            // A diagram that never finishes, such as one waiting for an image that never loads.
            return new Promise(() => {});
        };

        const stuck = renderMermaid('flowchart TD\n    S[Stuck]', false, document, 0);
        const next = renderMermaid(SOURCE, false, document, 0);

        // Mermaid has started on the diagram, and the faked clock has not moved since the page sent it.
        await started.happened;

        const first = frameIn()!;

        await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT - 1);
        expect(first.isConnected).toBe(true);

        await vi.advanceTimersByTimeAsync(1);

        expect(RENDER_TIME_LIMIT).toBe(10_000);
        expect(await stuck).toEqual({ error: 'This diagram took more than 10 seconds to draw.', retry: true, reason: 'diagramTookTooLong' });
        expect(first.isConnected).toBe(false);
        expect(await next).toEqual({ svg: expect.stringMatching(/^<svg id="ui-mermaid-\d+">/) });
        expect(frames.windows).toHaveLength(3);
        expect(document.body.children).toHaveLength(0);
    });

    it('stops a diagram’s 10 seconds when it answers, so the next in its frame draws when it answers after them', async () => {
        await renderMermaid(SOURCE, false, document, 0);
        vi.useFakeTimers();

        const started = { A: signal(), B: signal() };
        const finish = { A: signal(), B: signal() };

        stand.render = async (id, source) => {
            const which = source.includes('A1') ? 'A' : 'B';

            started[which].fire();
            await finish[which].happened;

            return { svg: `<svg id="${id}"></svg>` };
        };

        const drawn = { svg: expect.stringMatching(/^<svg id="ui-mermaid-\d+">/) };
        const first = renderMermaid('flowchart TD\n    A1 --> A2', false, document, 0);
        const second = renderMermaid('flowchart TD\n    B1 --> B2', false, document, 0);

        // A answers at 9 seconds of the faked clock, and the page sends B then.
        await started.A.happened;
        await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT - 1_000);
        finish.A.fire();
        expect(await first).toEqual(drawn);

        // B answers at 11 seconds, after A's 10 would have run out.
        await started.B.happened;
        await vi.advanceTimersByTimeAsync(2_000);
        finish.B.fire();
        await frames.answered(3);

        // Past B's own 10 seconds too: had its answer been dropped, B has failed by now, and the test does not wait for it.
        await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT);

        expect(await second).toEqual(drawn);
        expect(frames.windows).toHaveLength(2);
        expect(document.body.children).toHaveLength(0);
    });

    it('removes what mermaid leaves in the frame’s body after each diagram, and touches nothing in the page', async () => {
        const app = document.createElement('div');
        // An app's own graph, by the id mermaid's layouts use too.
        const graph = document.createElement('div');
        const left: number[] = [];

        app.id = 'app';
        graph.id = 'cy';
        document.body.append(app, graph);
        stand.render = (_id, _source, scratch) => {
            const body = scratch.ownerDocument.body;

            left.push(body.querySelectorAll('#cy').length);

            // The mindmap and architecture layouts put a #cy element in the body, and remove it only when they draw.
            const cy = scratch.ownerDocument.createElement('div');

            cy.id = 'cy';
            body.append(cy);

            return Promise.reject(new Error('Could not create canvas of type 2d'));
        };

        const first = renderMermaid('mindmap\n  root', false, document, 0);
        const second = renderMermaid('mindmap\n  other', false, document, 0);

        expect(await first).toEqual({ error: 'Could not create canvas of type 2d' });
        expect(await second).toEqual({ error: 'Could not create canvas of type 2d' });
        expect(left).toEqual([0, 0]);
        expect([...document.body.children]).toEqual([app, graph]);
    });

    it('draws one diagram at a time, each in its own theme, as mermaid’s settings are global', async () => {
        const events: string[] = [];
        const firstStarted = signal();
        let finishFirst: () => void = () => {};

        stand.render = async (id) => {
            events.push(`start ${stand.theme}`);

            if (events.length === 1) {
                firstStarted.fire();
                await new Promise<void>((resolve) => (finishFirst = resolve));
            }

            events.push(`end ${stand.theme}`);

            return { svg: `<svg id="${id}"></svg>` };
        };

        const dark = renderMermaid(SOURCE, true, document, 0);
        const light = renderMermaid(SOURCE, false, document, 0);

        await firstStarted.happened;
        expect(events).toEqual(['start dark']);
        await new Promise((resolve) => setTimeout(resolve, 20));
        finishFirst();
        await Promise.all([dark, light]);

        expect(events).toEqual(['start dark', 'end dark', 'start neutral', 'end neutral']);
        // One frame drew both.
        expect(frames.windows).toHaveLength(1);
    });

    it('gives each diagram an id of its own, so one’s scoped style and markers never apply to another', async () => {
        const first = await renderMermaid(SOURCE, false, document, 0);
        const second = await renderMermaid(SOURCE, false, document, 0);

        expect('svg' in first && 'svg' in second).toBe(true);
        expect((first as { svg: string }).svg).not.toBe((second as { svg: string }).svg);
    });

    it('cleans the SVG mermaid gives back', async () => {
        stand.render = async (id) => ({ svg: `<svg id="${id}"><a href="http://127.0.0.2/x"><text>Node</text></a></svg>` });

        const result = await renderMermaid(SOURCE, false, document, 0);

        expect(result).toEqual({ svg: expect.not.stringContaining('127.0.0.2') });
        expect((result as { svg: string }).svg).toContain('<text>Node</text>');
    });

    it('keeps the frame’s answers to itself: the page’s other message listeners never see a diagram', async () => {
        const seen: unknown[] = [];
        const listen = (event: MessageEvent) => seen.push(event.data);

        stand.render = async (id) => ({ svg: `<svg id="${id}"><text>Not yet cleaned</text></svg>` });
        window.addEventListener('message', listen);

        try {
            expect(await renderMermaid(SOURCE, false, document, 0)).toEqual({ svg: expect.stringContaining('Not yet cleaned') });
        } finally {
            window.removeEventListener('message', listen);
        }

        // The page heard the frame say it was ready, and nothing more: the diagram came on the frame's own channel.
        expect(seen).toEqual([{ kind: 'dui-mermaid-ready' }]);
    });

    it('takes the frame’s ready only from its frame, with origin "null", and only then hands that frame its channel', async () => {
        frames.stop();
        frames = framesInJsdom(giveStandIn, { runScripts: false });

        const result = renderMermaid(SOURCE, false, document, 0);
        const frame = await frameAdded();
        const other = document.createElement('iframe');
        const ready = { kind: 'dui-mermaid-ready' };

        document.body.append(other);

        const toOther = vi.spyOn(other.contentWindow!, 'postMessage');
        const forge = (source: unknown, origin = 'null') => window.dispatchEvent(new MessageEvent('message', { data: ready, source: source as Window, origin }));

        forge(other.contentWindow);
        forge(window);
        forge(null);
        forge(frame.contentWindow, window.location.origin);
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(frames.ports).toHaveLength(0);
        expect(toOther).not.toHaveBeenCalled();

        forge(frame.contentWindow);

        const job = await nextMessage(await portGiven());

        expect(job).toMatchObject({ kind: 'dui-mermaid-job', source: SOURCE });
        frames.ports[0].postMessage({ kind: 'dui-mermaid-result', id: (job as { id: string }).id, svg: '<svg data-from="frame"></svg>' });
        expect(await result).toEqual({ svg: expect.stringContaining('data-from="frame"') });
        other.remove();
    });

    it('takes an answer on the frame’s channel only for the diagram it sent, in the shape the frame sends', async () => {
        frames.stop();
        frames = framesInJsdom(giveStandIn, { runScripts: false });

        const result = renderMermaid(SOURCE, false, document, 0);
        const frame = await frameAdded();

        window.dispatchEvent(new MessageEvent('message', { data: { kind: 'dui-mermaid-ready' }, source: frame.contentWindow, origin: 'null' }));

        const port = await portGiven();
        const { id } = (await nextMessage(port)) as { id: string };
        const answer = (from: string) => ({ kind: 'dui-mermaid-result', id, svg: `<svg data-from="${from}"></svg>` });

        // From the frame's window, as the answers came before: the page no longer takes an answer that way.
        window.dispatchEvent(new MessageEvent('message', { data: answer('a message'), source: frame.contentWindow, origin: 'null' }));
        port.postMessage({ ...answer('another diagram'), id: 'ui-mermaid-0' });
        port.postMessage({ ...answer('an answer and an error'), error: 'Parse error' });
        port.postMessage({ kind: 'dui-mermaid-result', id, svg: 42 });
        port.postMessage({ ...answer('a job'), kind: 'dui-mermaid-job' });
        port.postMessage('<svg data-from="text"></svg>');
        port.postMessage(answer('the frame'));

        expect(await result).toEqual({ svg: expect.stringContaining('data-from="the frame"') });
    });
});

describe('the diagram frame', () => {
    it('says it was removed, with a reason the preview words itself, when it is thrown away before it starts', async () => {
        const frame = new DiagramFrame(document, 'void 0;', 'void 0;');
        const drawing = frame.draw({ id: 'ui-mermaid-0', source: SOURCE, width: 0, config: {} }, RENDER_TIME_LIMIT);

        frame.dispose();

        await expect(drawing).rejects.toMatchObject({ message: 'The diagram frame was removed.', reason: 'frameRemoved' });
        expect(document.body.children).toHaveLength(0);
    });

    it('takes its channel from the page that made it, once, and lays out only the jobs that come on it', async () => {
        const sources: string[] = [];
        const laidOut = signal();
        const forgedLaidOut = signal();
        const finish: (() => void)[] = [];

        stand.render = (id, source) => {
            sources.push(source);
            laidOut.fire();

            if (source !== SOURCE) {
                forgedLaidOut.fire();
            }

            return new Promise((resolve) => finish.push(() => resolve({ svg: `<svg id="${id}"></svg>` })));
        };

        const job = { kind: 'dui-mermaid-job', id: 'ui-mermaid-0', source: 'flowchart TD\n    F[Forged]', width: 0, config: {} };
        const rogues: MessageChannel[] = [];
        // A channel from the page's own window, not the frame's parent, as soon as the frame's scripts have run: before the page's.
        const early = new MutationObserver(() => {
            const frameWindow = frames.windows[0];

            if (frameWindow !== undefined && rogues.length === 0) {
                const rogue = new MessageChannel();

                rogues.push(rogue);
                frameWindow.dispatchEvent(new frameWindow.MessageEvent('message', { data: { kind: 'dui-mermaid-port', port: rogue.port2 }, source: window, origin: window.location.origin }));
                rogue.port1.postMessage(job);
            }
        });

        early.observe(document.body, { childList: true });

        const drawing = renderMermaid(SOURCE, false, document, 0);

        await laidOut.happened;
        early.disconnect();
        expect(rogues).toHaveLength(1);
        expect(sources).toEqual([SOURCE]);

        const frameWindow = frames.windows[0];

        // A job by message, even from the page, as jobs came before; and a channel from anywhere else, or a second from the page.
        frameWindow.dispatchEvent(new frameWindow.MessageEvent('message', { data: job, source: frameWindow.parent, origin: window.location.origin }));

        for (const source of [window, frameWindow, null, frameWindow.parent]) {
            const rogue = new MessageChannel();

            rogues.push(rogue);
            frameWindow.dispatchEvent(new frameWindow.MessageEvent('message', { data: { kind: 'dui-mermaid-port', port: rogue.port2 }, source: source as Window | null, origin: window.location.origin }));
            rogue.port1.postMessage(job);
        }

        // A job the frame took would be laid out within a few milliseconds of its message; the frame's own job is still drawing.
        await Promise.race([forgedLaidOut.happened, new Promise((resolve) => setTimeout(resolve, 100))]);
        rogues.forEach((rogue) => rogue.port1.close());
        expect(sources).toEqual([SOURCE]);

        finish.forEach((draw) => draw());
        expect(await drawing).toEqual({ svg: expect.stringMatching(/^<svg id="ui-mermaid-\d+">/) });
    });
});

describe('the diagram frame’s document', () => {
    it('puts its policy first, and runs mermaid and the runtime alone, by a nonce', () => {
        const doc = new DOMParser().parseFromString(frameDocument('window.mermaid = {};', 'void 0;', 'abc123', 'https://app.example'), 'text/html');
        const [policy] = doc.head.children;

        expect(policy.getAttribute('http-equiv')).toBe('Content-Security-Policy');
        expect(policy.getAttribute('content')).toBe(framePolicy('abc123'));
        expect(framePolicy('abc123')).toContain("script-src 'nonce-abc123';");
        expect([...doc.querySelectorAll('script')].map((script) => [script.getAttribute('nonce'), script.textContent, script.dataset.origin ?? null])).toEqual([
            ['abc123', 'window.mermaid = {};', null],
            ['abc123', 'void 0;', 'https://app.example'],
        ]);
    });

    it('answers any origin when the page’s own is opaque, as a page in a sandbox or a file has', () => {
        const doc = new DOMParser().parseFromString(frameDocument('', '', 'n', 'null'), 'text/html');

        expect(doc.querySelectorAll('script')[1].getAttribute('data-origin')).toBe('*');
    });

    it('refuses a script that would end early in the srcdoc: one holding a script tag, or a NUL the parser would change', () => {
        for (const script of ['x = "</script><img src=//127.0.0.2/x>";', 'x = "<SCRIPT>";', 'x = "\0";']) {
            expect(() => frameDocument(script, '', 'n', 'https://app.example')).toThrow(FrameDidNotStart);
            expect(() => frameDocument('', script, 'n', 'https://app.example')).toThrow(FrameDidNotStart);
        }
    });
});

describe('a diagram frame that does not start', () => {
    it('says so, to be tried again, when mermaid’s script cannot be put in the frame', async () => {
        stand.script = 'window.mermaid = window.mermaidStandIn; // </script>';

        expect(await (await freshRender())(SOURCE, false, document, 0)).toEqual({
            error: 'This version of mermaid cannot be put in the diagram frame: its script holds a script tag.',
            retry: true,
            reason: 'mermaidHoldsScriptTag',
        });
        expect(document.body.children).toHaveLength(0);
    });

    it('says so, to be tried again, when mermaid did not start in the frame', async () => {
        stand.script = 'void 0;';

        expect(await (await freshRender())(SOURCE, false, document, 0)).toEqual({ error: 'Mermaid did not start in the diagram frame.', retry: true, reason: 'mermaidDidNotStart' });
        expect(document.body.children).toHaveLength(0);
    });

    it('gives up on a frame whose scripts never run, as on a page whose own policy blocks them, after 20 seconds', async () => {
        frames.stop();
        frames = framesInJsdom(giveStandIn, { runScripts: false });
        vi.useFakeTimers();

        const drawing = renderMermaid(SOURCE, false, document, 0);

        // The frame is added within a few promise steps; waiting so, the faked clock stays where the frame's start began.
        for (let step = 0; step < 50 && !frameIn(); step++) {
            await Promise.resolve();
        }

        expect(frameIn()).not.toBeNull();
        await vi.advanceTimersByTimeAsync(FRAME_START_LIMIT - 1);
        expect(frameIn()).not.toBeNull();
        await vi.advanceTimersByTimeAsync(1);

        expect(FRAME_START_LIMIT).toBe(20_000);
        expect(await drawing).toEqual({ error: 'The diagram frame did not start.', retry: true, reason: 'frameDidNotStart' });
        expect(document.body.children).toHaveLength(0);
    });

    it('fails the diagrams waiting behind a frame that did not start at once, with the same error, and tries once more for the next view', async () => {
        frames.stop();
        frames = framesInJsdom(giveStandIn, { runScripts: false });
        vi.useFakeTimers();

        const answers: unknown[] = [];
        const failed = { error: 'The diagram frame did not start.', retry: true, reason: 'frameDidNotStart' };

        for (const step of [1, 2, 3]) {
            void renderMermaid(`flowchart TD\n    A --> B${step}`, false, document, 0).then((answer) => answers.push(answer));
        }

        await frameAdded();
        await vi.advanceTimersByTimeAsync(FRAME_START_LIMIT);

        // One frame was tried, and each diagram waiting for it failed when it did, not 20 seconds after the one before.
        expect(answers).toEqual([failed, failed, failed]);
        expect(frames.elements).toHaveLength(1);
        expect(document.body.children).toHaveLength(0);

        const next = renderMermaid(SOURCE, false, document, 0);

        await frameAdded(2);
        await vi.advanceTimersByTimeAsync(FRAME_START_LIMIT);

        expect(await next).toEqual(failed);
        expect(frames.elements).toHaveLength(2);
    });
});

describe('cleanSvg', () => {
    const clean = async (svg: string) => {
        const holder = document.createElement('div');

        holder.innerHTML = await cleanSvg(svg, document);

        return holder.querySelector('svg')!;
    };

    it('unwraps a link, keeping what it held, and drops every handler', async () => {
        const svg = await clean(
            '<svg id="d" onload="window.ran = true"><a href="http://127.0.0.2/login" target="_top"><g class="node" onclick="window.ran = true" onmouseover="x()"><rect width="10" height="10"/><text>Sign in</text></g></a></svg>',
        );

        expect(svg.querySelector('a')).toBeNull();
        expect(svg.querySelector('g.node rect')).not.toBeNull();
        expect(svg).toHaveTextContent('Sign in');
        expect([...svg.querySelectorAll('*'), svg].flatMap((element) => [...element.attributes].map((attribute) => attribute.name)).filter((name) => name.startsWith('on'))).toEqual([]);
    });

    it('removes images, foreign objects, form controls, frames and scripts', async () => {
        const svg = await clean(
            [
                '<svg id="d">',
                '<image href="http://127.0.0.2/i.png"/>',
                '<foreignObject><div><img src="http://127.0.0.2/p.png"><input type="hidden" name="injected" value="1"><button>Go</button><form></form><iframe src="http://127.0.0.2"></iframe></div></foreignObject>',
                '<filter id="f"><feImage href="http://127.0.0.2/f.png"/></filter>',
                '<script>window.ran = true</script>',
                '<text>Kept</text>',
                '</svg>',
            ].join(''),
        );

        expect(svg.querySelectorAll('image, foreignObject, img, input, button, form, iframe, feImage, script')).toHaveLength(0);
        expect(svg.querySelector('filter#f')).not.toBeNull();
        expect(svg.querySelector('text')).toHaveTextContent('Kept');
    });

    it('keeps an address only when it points into the diagram, at a #fragment', async () => {
        const svg = await clean(
            [
                '<svg id="d"><defs><path id="p" d="M0 0"/><linearGradient id="g"/>',
                '<linearGradient id="h" href="#g"/><linearGradient id="i" href="http://127.0.0.2/s.svg#g"/></defs>',
                '<text><textPath href="#p">On a path</textPath><textPath xlink:href="//127.0.0.2/s.svg#p">Off it</textPath></text></svg>',
            ].join(''),
        );
        const addresses = [...svg.querySelectorAll('*')].map((element) => element.getAttribute('href') ?? element.getAttribute('xlink:href')).filter(Boolean);

        expect(addresses).toEqual(['#g', '#p']);
        expect(svg).toHaveTextContent('Off it');
    });

    it('takes out of its CSS whatever would load from elsewhere, and keeps the rest', async () => {
        const svg = await clean(
            [
                '<svg id="d"><style>',
                '@import url(http://127.0.0.2/x.css);',
                '#d .node rect { fill: #eee; stroke: url(#d-gradient); }',
                '#d .a { background-image: url(http://127.0.0.2/a.png); }',
                '#d .b { background-image: image-set("http://127.0.0.2/b.png" 1x); }',
                '#d .c { cursor: url(/c.cur), auto; }',
                '</style>',
                '<rect class="x" style="fill: url(http://127.0.0.2/s.svg#g)" />',
                '<rect class="y" fill="url(http://127.0.0.2/f.svg#g)" />',
                '<rect class="z" fill="url(#d-gradient)" style="stroke: #999" marker-end="url(#d-arrow)" />',
                '</svg>',
            ].join(''),
        );
        const css = svg.querySelector('style')!.textContent!;

        expect(css).not.toMatch(/127\.0\.0\.2\/x\.css|@import/);
        expect(css).toContain('#d .node rect { fill: #eee; stroke: url(#d-gradient); }');
        expect(css).not.toMatch(/url\(https|url\(\/c|image-set\(/);
        expect(svg.querySelector('rect.x')).not.toHaveAttribute('style');
        expect(svg.querySelector('rect.y')).not.toHaveAttribute('fill');
        expect(svg.querySelector('rect.z')).toHaveAttribute('fill', 'url(#d-gradient)');
        expect(svg.querySelector('rect.z')).toHaveAttribute('style', 'stroke: #999');
        expect(svg.querySelector('rect.z')).toHaveAttribute('marker-end', 'url(#d-arrow)');
    });

    it('turns off every CSS function that can load, src(), image() and -webkit-cross-fade() among them, unless it points into the diagram', async () => {
        const svg = await clean(
            [
                '<svg id="d"><style>',
                '#d .s { mask-image: src("http://127.0.0.2/s.png"); }',
                '#d .w { mask-image: -webkit-image-set("http://127.0.0.2/w.png" 1x); }',
                '#d .i { mask-image: image("http://127.0.0.2/i.png"); }',
                '#d .c { mask-image: cross-fade(50% url(http://127.0.0.2/c.png), src("//127.0.0.2/d.png")); }',
                '#d .e { mask-image: element(other); }',
                '#d .u { cursor: URL( http://127.0.0.2/u.cur ), auto; mask-image: Image-Set("http://127.0.0.2/v.png" 1x); }',
                '#d .k { fill: url(#d-gradient); mask-image: src( "#d-mask" ); background: element(#d-other); }',
                '#d .l { mask-image: image-set("#d-mask" 1x, "http://127.0.0.2/l.png" 2x); }',
                '#d .f { mask-image: -webkit-cross-fade("http://127.0.0.2/f.png", "http://127.0.0.2/g.png", 50%); }',
                '</style>',
                '<rect class="x" style="mask-image: src(http://127.0.0.2/a.png)" />',
                '<rect class="y" mask="image(http://127.0.0.2/m.png)" />',
                '<rect class="z" mask="src(#d-mask)" />',
                '</svg>',
            ].join(''),
        );
        const css = svg.querySelector('style')!.textContent!;
        const loaders = /(?<![\w-])(-webkit-image-set|image-set|-webkit-cross-fade|cross-fade|element|image|src|url)\s*\(\s*['"]?\s*(.)/gi;

        // What is left of each such function, and the first character it points at: a # only.
        expect([...css.matchAll(loaders)].map((match) => `${match[1]} ${match[2]}`)).toEqual(['url #', 'src #', 'element #']);
        expect(svg.querySelector('rect.x')).not.toHaveAttribute('style');
        expect(svg.querySelector('rect.y')).not.toHaveAttribute('mask');
        expect(svg.querySelector('rect.z')).toHaveAttribute('mask', 'src(#d-mask)');
    });

    it('drops CSS with an escape in it, which could spell url( where no pattern can see it', async () => {
        const svg = await clean('<svg id="d"><style>#d .a { background: \\75 rl(http://127.0.0.2/e.png); }</style><rect style="fill: \\75 rl(http://127.0.0.2/s.svg)"/></svg>');

        expect(svg.querySelector('style')?.textContent ?? '').toBe('');
        expect(svg.querySelector('rect')).not.toHaveAttribute('style');
    });

    it('keeps what mermaid draws: its role, data and aria attributes, and its scoped style', async () => {
        const svg = await clean(
            '<svg id="ui-mermaid-1" role="graphics-document document" aria-roledescription="flowchart-v2" viewBox="0 0 10 10"><style>#ui-mermaid-1 .node rect{fill:#eee;}</style><g class="node" data-id="A" data-look="classic"><text dominant-baseline="middle">Start</text></g></svg>',
        );

        expect(svg).toHaveAttribute('role', 'graphics-document document');
        expect(svg).toHaveAttribute('aria-roledescription', 'flowchart-v2');
        expect(svg).toHaveAttribute('viewBox', '0 0 10 10');
        expect(svg.querySelector('style')).toHaveTextContent('#ui-mermaid-1 .node rect{fill:#eee;}');
        expect(svg.querySelector('g')).toHaveAttribute('data-id', 'A');
        expect(svg.querySelector('text')).toHaveAttribute('dominant-baseline', 'middle');
    });
});

describe('errorText', () => {
    it('reads an Error, a mermaid parse error, or anything else thrown, and cuts it to 1,000 characters', () => {
        expect(errorText(new Error('Parse error on line 2'))).toBe('Parse error on line 2');
        expect(errorText({ str: 'Lexical error on line 1', hash: {} })).toBe('Lexical error on line 1');
        expect(errorText('plain')).toBe('plain');
        expect(errorText(new Error('  '))).toBe('Mermaid gave no reason.');
        expect(errorText(new Error('x'.repeat(1500)))).toBe(`${'x'.repeat(1000)}…`);
    });
});

describe('the drawn diagrams it keeps', () => {
    it('keeps the last 50, by theme and source, and drops the oldest', () => {
        for (let n = 0; n < 51; n++) {
            keepMermaid(mermaidKey(`kept ${n}`, n % 2 === 0), { svg: `<svg>${n}</svg>` });
        }

        expect(cachedMermaid(mermaidKey('kept 0', true))).toBeUndefined();
        expect(cachedMermaid(mermaidKey('kept 1', false))).toEqual({ svg: '<svg>1</svg>' });
        expect(cachedMermaid(mermaidKey('kept 50', true))).toEqual({ svg: '<svg>50</svg>' });
        expect(cachedMermaid(mermaidKey('kept 50', false))).toBeUndefined();
    });
});

describe('isDark and watchClasses', () => {
    it('finds .dark round an element, through a shadow root to its host', () => {
        const { host, mount } = inShadow();
        const inside = document.createElement('div');

        mount.append(inside);
        expect(isDark(inside)).toBe(false);

        host.classList.add('dark');
        expect(isDark(inside)).toBe(true);

        host.classList.remove('dark');
        document.body.classList.add('dark');
        expect(isDark(inside)).toBe(true);
        document.body.classList.remove('dark');
    });

    it('calls back when a class changes on the element or round it, through a shadow root, until it stops', async () => {
        const { host, mount } = inShadow();
        const onChange = vi.fn();
        const stop = watchClasses(mount, onChange);

        host.classList.add('dark');
        await Promise.resolve();
        expect(onChange).toHaveBeenCalledTimes(1);

        document.documentElement.classList.add('dark');
        await Promise.resolve();
        expect(onChange).toHaveBeenCalledTimes(2);

        stop();
        document.documentElement.classList.remove('dark');
        await Promise.resolve();
        expect(onChange).toHaveBeenCalledTimes(2);
    });
});
