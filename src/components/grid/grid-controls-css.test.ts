import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile, optimize } from '@tailwindcss/node';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/*
 * The grid's quick search, quick filter and row menu draw in a shadow root
 * too. A stylesheet there registers none of Tailwind's @property rules, so a
 * --tw-* variable that only such a rule gives a value has none, and a
 * declaration that reads one with no fallback draws nothing: a ring, a
 * shadow, a border with no style of its own, outline-2 without outline-solid,
 * a one-axis translate. This compiles every class these files may draw, as a
 * site compiles them, and finds each such read.
 */

const SRC = resolve(__dirname, '../..');

/** The files whose classes the new controls draw. */
const CONTROLS = [
    'components/grid/grid-search.tsx',
    'components/grid/grid-quick-filter.tsx',
    'components/grid/grid-row-menu.tsx',
    'lib/grid/control-styles.ts',
];

type Rule = { selector: string; body: string };

async function build(candidates: string[]): Promise<string> {
    const compiler = await compile("@import 'tailwindcss';\n@import './theme.css';\n", { base: SRC, onDependency: () => {} });

    return optimize(compiler.build(candidates)).code;
}

/** The style rules of compiled CSS, flattened out of their at-rules. */
function rules(css: string): Rule[] {
    const found: Rule[] = [];
    const open: string[] = [];
    let text = '';

    for (const char of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
        if (char === '{') {
            open.push(text.trim());
            text = '';
        } else if (char === '}') {
            const prelude = open.pop() ?? '';

            if (!prelude.startsWith('@')) {
                found.push({ selector: prelude.replace(/\s+/g, ' '), body: text.trim() });
            }

            text = '';
        } else if (char === ';' && (open.length === 0 || open[open.length - 1].startsWith('@'))) {
            text = '';
        } else {
            text += char;
        }
    }

    return found;
}

/** Each declaration that reads a --tw-* variable only an @property rule gives a value, with no fallback, unless its own rule sets it. */
function shadowBlindReads(css: string): string[] {
    const registered = new Set([...css.matchAll(/@property\s+(--[\w-]+)/g)].map((match) => match[1]));

    return rules(css).flatMap((rule) => {
        const declarations = rule.body
            .split(';')
            .map((declaration) => declaration.trim())
            .filter(Boolean);
        const own = new Set(declarations.filter((declaration) => declaration.startsWith('--')).map((declaration) => declaration.split(':')[0].trim()));

        return declarations
            .filter((declaration) => !declaration.startsWith('--'))
            .filter((declaration) =>
                [...declaration.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].some((match) => registered.has(match[1]) && !own.has(match[1])),
            )
            .map((declaration) => `${rule.selector} { ${declaration.split(':')[0].trim()} }`);
    });
}

/** Each word in the string literals of `files`: every class they may draw, and words Tailwind ignores. */
function candidatesOf(files: readonly string[]): string[] {
    const words = new Set<string>();

    for (const file of files) {
        const path = resolve(SRC, file);
        const visit = (node: ts.Node): void => {
            if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
                node.text.split(/\s+/).filter(Boolean).forEach((word) => words.add(word));
            }

            ts.forEachChild(node, visit);
        };

        visit(ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    }

    return [...words];
}

describe("the grid's quick search, quick filter and row menu in a shadow root", () => {
    it('finds each kind of read it is for, and passes what draws in a shadow root', async () => {
        expect(
            shadowBlindReads(
                await build([
                    'border',
                    'shadow-md',
                    'focus-visible:ring-[3px]',
                    'outline-2',
                    '-translate-y-1/2',
                    'border-solid',
                    '[border-width:1px]',
                    '[box-shadow:0_1px_0_#000]',
                    'outline-solid',
                    '[outline-width:2px]',
                    '[translate:0_-50%]',
                ]),
            ),
        ).toEqual([
            '.-translate-y-1\\/2 { translate }',
            '.border { border-style }',
            '.shadow-md { box-shadow }',
            '.outline-2 { outline-style }',
            '.focus-visible\\:ring-\\[3px\\]:focus-visible { box-shadow }',
        ]);
    });

    it('draws every border, outline, shadow and offset from no Tailwind variable only @property sets', async () => {
        expect(shadowBlindReads(await build(candidatesOf(CONTROLS)))).toEqual([]);
    });
});
