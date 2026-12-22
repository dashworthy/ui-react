import { describe, expect, it } from 'vitest';

import { TERMINAL_PALETTE } from '../../components/docs/terminal';
import { highlight, languageOf } from './highlight';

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
});
