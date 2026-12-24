import { afterEach, describe, expect, it, vi } from 'vitest';

import { inShadow } from '../../test-shadow';
import { cachedMermaid, cleanSvg, errorText, isDark, keepMermaid, mermaidKey, RENDER_TIME_LIMIT, renderMermaid, watchClasses } from './mermaid';

/*
 * Mermaid stands in here. Its first import fails, as a chunk the network
 * dropped would; after that, `stand.render` draws, and a test can change it.
 */
const stand = vi.hoisted(() => ({
    failNext: true,
    themes: [] as string[],
    theme: '',
    render: async (id: string, _source: string, _scratch: Element): Promise<{ svg: string }> => ({ svg: `<svg id="${id}"></svg>` }),
}));
const drawByDefault = stand.render;

vi.mock('mermaid', () => {
    if (stand.failNext) {
        stand.failNext = false;
        throw new Error('Failed to fetch the mermaid chunk');
    }

    return {
        default: {
            initialize: (config: { theme: string }) => {
                stand.theme = config.theme;
            },
            render: (id: string, source: string, scratch: Element) => {
                stand.themes.push(stand.theme);

                return stand.render(id, source, scratch);
            },
        },
    };
});

afterEach(() => {
    stand.render = drawByDefault;
    stand.themes = [];
    vi.useRealTimers();
    document.body.replaceChildren();
});

const SOURCE = 'flowchart TD\n    A --> B';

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

    it('stops waiting for a diagram after 10 seconds, removes its layout element, and draws the next', async () => {
        await renderMermaid(SOURCE, false, document, 0);
        vi.useFakeTimers();

        let scratch: Element | null = null;

        stand.render = (_id, _source, element) => {
            scratch = element;
            element.append(document.createElement('svg'));

            // A label image that never loads keeps mermaid waiting for ever.
            return new Promise(() => {});
        };

        const stuck = renderMermaid('flowchart TD\n    S[Stuck]', false, document, 0);

        await vi.advanceTimersByTimeAsync(0);
        stand.render = drawByDefault;

        const next = renderMermaid(SOURCE, false, document, 0);

        await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT - 1);
        expect(scratch!.isConnected).toBe(true);

        await vi.advanceTimersByTimeAsync(1);

        expect(RENDER_TIME_LIMIT).toBe(10_000);
        expect(await stuck).toEqual({ error: 'This diagram took more than 10 seconds to draw.', retry: true });
        expect(scratch!.isConnected).toBe(false);
        expect(await next).toEqual({ svg: expect.stringMatching(/^<svg id="ui-mermaid-\d+">/) });
        expect(document.body.children).toHaveLength(0);
    });

    it('removes what mermaid put in the body itself when a diagram fails, and nothing else there', async () => {
        const app = document.createElement('div');
        // An app's own graph, by the id mermaid's layouts use too.
        const graph = document.createElement('div');

        app.id = 'app';
        graph.id = 'cy';
        document.body.append(app, graph);
        stand.render = () => {
            const cy = document.createElement('div');

            // The mindmap and architecture layouts put a #cy element in the body, and remove it only when they draw.
            cy.id = 'cy';
            document.body.append(cy);

            return Promise.reject(new Error('Could not create canvas of type 2d'));
        };

        expect(await renderMermaid('mindmap\n  root', false, document, 0)).toEqual({ error: 'Could not create canvas of type 2d' });
        expect([...document.body.children]).toEqual([app, graph]);
    });

    it('draws one diagram at a time, each in its own theme, as mermaid’s settings are global', async () => {
        const events: string[] = [];
        let finishFirst: () => void = () => {};

        stand.render = async (id) => {
            events.push(`start ${stand.theme}`);

            if (events.length === 1) {
                await new Promise<void>((resolve) => (finishFirst = resolve));
            }

            events.push(`end ${stand.theme}`);

            return { svg: `<svg id="${id}"></svg>` };
        };

        const dark = renderMermaid(SOURCE, true, document, 0);
        const light = renderMermaid(SOURCE, false, document, 0);

        await new Promise((resolve) => setTimeout(resolve, 20));
        finishFirst();
        await Promise.all([dark, light]);

        expect(events).toEqual(['start dark', 'end dark', 'start neutral', 'end neutral']);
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
