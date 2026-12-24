import { afterEach, describe, expect, it, vi } from 'vitest';

import { inShadow } from '../../test-shadow';
import { cachedMermaid, errorText, isDark, keepMermaid, mermaidKey, renderMermaid, watchClasses } from './mermaid';

/* Mermaid stands in here. Its first import fails, as a chunk the network dropped would. */
const state = vi.hoisted(() => ({ failNext: true }));

vi.mock('mermaid', () => {
    if (state.failNext) {
        state.failNext = false;
        throw new Error('Failed to fetch the mermaid chunk');
    }

    return {
        default: {
            initialize: () => {},
            render: async (id: string) => ({ svg: `<svg id="${id}"></svg>`, diagramType: 'flowchart' }),
        },
    };
});

afterEach(() => document.body.replaceChildren());

describe('renderMermaid', () => {
    it('says so when mermaid cannot be loaded, and tries the import again next time', async () => {
        // Vitest wraps the factory's throw in its own message, so only an error's presence is checked.
        expect(await renderMermaid('flowchart TD\n    A --> B', false, document, 0)).toEqual({ error: expect.any(String) });
        expect(await renderMermaid('flowchart TD\n    A --> B', false, document, 0)).toEqual({ svg: expect.stringMatching(/^<svg id="ui-mermaid-\d+">/) });
        expect(document.body.children).toHaveLength(0);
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
