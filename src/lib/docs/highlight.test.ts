import { afterEach, describe, expect, it, vi } from 'vitest';

import { TERMINAL_PALETTE } from '../../components/docs/terminal';
import { below } from '../../test-contrast';
import type { ContrastPair } from '../../test-contrast';
import { DOCS_THEME, highlight, LANGUAGES, languageOf } from './highlight';

describe('languageOf', () => {
    it('reads the short names a block may give', () => {
        expect(languageOf('yml')).toBe('yaml');
        expect(languageOf('ts')).toBe('typescript');
        expect(languageOf('sh')).toBe('shellscript');
        expect(languageOf('json')).toBe('json');
    });

    it('is null for a language the docs do not colour', () => {
        expect(languageOf('jsonl')).toBeNull();
        expect(languageOf('text')).toBeNull();
        expect(languageOf('toString')).toBeNull();
    });

    it('reads only its own names, not an Object method or __proto__', () => {
        for (const name of ['constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
            expect(languageOf(name), name).toBeNull();
        }
    });
});

describe('the docs theme', () => {
    it('draws every token of YAML and TypeScript, comments too, at 4.5:1 on the terminal', async () => {
        const yaml = await highlight('# the flow\nname: change # its name\nat: 3', 'yaml');
        const ts = await highlight("// a listener\nexport const n: number = 1; // one\nconst s = 'x';", 'typescript');
        // Each token's colour as test-contrast names a hex one: `[#rrggbb]`.
        const colours = [...(yaml ?? []), ...(ts ?? [])]
            .flat()
            .map((token): ContrastPair => [token.content.trim() || 'space', `[${token.color ?? ''}]`, ['docs-terminal']]);

        expect(colours.some(([name]) => name.startsWith('#'))).toBe(true);
        expect(below(4.5, colours)).toEqual([]);
    }, 60000);

    it('keeps every colour it draws text in at 4.5:1 on its background', () => {
        const background = DOCS_THEME.colors?.['editor.background'] ?? '';
        const colours = (DOCS_THEME.settings ?? []).flatMap((rule) =>
            rule.settings.foreground === undefined
                ? []
                : [[String(rule.scope ?? 'plain'), `[${rule.settings.foreground}]`, ['docs-terminal']] as ContrastPair],
        );

        expect(background).toBe(TERMINAL_PALETTE.background);
        expect(colours.length).toBeGreaterThan(5);
        expect(below(4.5, colours)).toEqual([]);
    });
});

describe('highlight', () => {
    // Shiki stops colouring a line after 500ms, so on a slow machine part of
    // a line can come back plain: the test asks only for palette colours, after
    // a first call that loads and compiles the grammar.
    it("colours code in the terminal palette's theme, keeping every character", async () => {
        const code = 'name: change # the flow';
        await highlight(code, 'yaml');
        const [line = []] = (await highlight(code, 'yaml')) ?? [];
        const palette = Object.values(TERMINAL_PALETTE).map((colour) => colour.toLowerCase());

        expect(line.map((token) => token.content).join('')).toBe(code);

        for (const token of line) {
            expect(palette).toContain(token.color?.toLowerCase());
        }
    }, 60000);

    it('gives null for a language it does not load', async () => {
        expect(await highlight('{"seq":1}', 'jsonl')).toBeNull();
    });

    it('gives no empty last line for code that ends in a line end, as the plain code shows none', async () => {
        const lines = await highlight('name: change\nat: leave\n', 'yaml');

        expect(lines?.map((line) => line.map((token) => token.content).join(''))).toEqual(['name: change', 'at: leave']);
    }, 60000);

    it('reads lines that end in \\r\\n as lines that end in \\n', async () => {
        const lines = await highlight('name: change\r\nat: leave', 'yaml');

        expect(lines?.map((line) => line.map((token) => token.content).join(''))).toEqual(['name: change', 'at: leave']);
    }, 60000);
});

describe('highlight after a grammar fails to load', () => {
    const json = LANGUAGES.json!;

    afterEach(() => {
        LANGUAGES.json = json;
    });

    it('tries the grammar again next time, rather than keeping the failure', async () => {
        LANGUAGES.json = () => Promise.reject(new Error('Failed to fetch dynamically imported module'));

        await expect(highlight('{"seq":1}', 'json')).rejects.toThrow('Failed to fetch');

        LANGUAGES.json = json;

        expect(await highlight('{"seq":1}', 'json')).not.toBeNull();
    }, 60000);
});

describe('highlight after Shiki fails to load', () => {
    afterEach(() => {
        vi.doUnmock('@shikijs/engine-javascript');
        vi.resetModules();
    });

    it('loads Shiki again next time, rather than keeping the failure', async () => {
        vi.resetModules();
        let fail = true;
        vi.doMock('@shikijs/engine-javascript', async (importOriginal) => {
            const real = await importOriginal<typeof import('@shikijs/engine-javascript')>();

            return {
                ...real,
                createJavaScriptRegexEngine: (...args: Parameters<typeof real.createJavaScriptRegexEngine>) => {
                    if (fail) {
                        fail = false;
                        throw new Error('Failed to fetch dynamically imported module');
                    }

                    return real.createJavaScriptRegexEngine(...args);
                },
            };
        });
        const fresh = await import('./highlight');

        await expect(fresh.highlight('name: change', 'yaml')).rejects.toThrow('Failed to fetch');
        expect(await fresh.highlight('name: change', 'yaml')).not.toBeNull();
    }, 60000);
});
