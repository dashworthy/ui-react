import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { buildTailwind, cssRules, rulesOf, variantOf } from '../../test-tailwind';
import type { CssRule } from '../../test-tailwind';

/*
 | The markdown editor's and preview's classes, compiled as an app compiles
 | them, after Tailwind and the theme. A stylesheet in a shadow root
 | registers none of Tailwind's @property rules, so a --tw-* variable that
 | only such a rule gives a value has none there, and a declaration that
 | reads it with no fallback draws nothing: a ring, a shadow, `border` with
 | no style, `outline-2` with no `outline-solid`, a one-axis translate. The
 | branch graph's check (branch-graph-css.test.ts) is of the same kind.
 | CodeMirror's own theme is CSS of its own, mounted in the root.
 */

const SRC = resolve(__dirname, '../..');

/** The sources whose classes the editor and the preview draw, and their stories'. */
const SOURCES = [
    'components/markdown/markdown-editor.tsx',
    'components/markdown/markdown-preview.tsx',
    'components/markdown/mermaid-diagram.tsx',
    'components/markdown/markdown-fixtures.tsx',
    'components/markdown/markdown-editor.stories.tsx',
    'components/markdown/markdown-preview.stories.tsx',
];

/**
 * The class lists of the sources: the words of the string literals of one
 * element's classes (a `className` attribute or a `cn(…)` call, every
 * branch in it), and each other string literal as a list of its own. The
 * value of another attribute is no class.
 */
function classLists(): string[][] {
    const lists: string[][] = [];
    const isText = (node: ts.Node) => ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
    const wordsOf = (node: ts.Node) => (node as ts.StringLiteral).text.split(/\s+/).filter(Boolean);

    for (const path of SOURCES) {
        const words = (node: ts.Node, into: Set<string>): void => {
            if (isText(node)) {
                wordsOf(node).forEach((word) => into.add(word));
            }

            ts.forEachChild(node, (child) => words(child, into));
        };
        const visit = (node: ts.Node): void => {
            if ((ts.isJsxAttribute(node) && node.name.getText() === 'className') || (ts.isCallExpression(node) && node.expression.getText() === 'cn')) {
                const into = new Set<string>();

                words(node, into);
                lists.push([...into]);

                return;
            }

            if (ts.isJsxAttribute(node)) {
                return;
            }

            if (isText(node)) {
                lists.push(wordsOf(node));
            }

            ts.forEachChild(node, visit);
        };

        visit(ts.createSourceFile(path, readFileSync(resolve(SRC, path), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    }

    return lists;
}

/**
 * Each class in a list whose rule reads a variable only an @property rule
 * gives a value, with no fallback, unless its rule or another class of the
 * list under the same variants sets it: `border` passes beside
 * `border-solid`, and `focus-visible:outline-2` beside
 * `focus-visible:outline-solid`.
 */
function shadowFaults(css: string, lists: string[][]): string[] {
    const registered = new Set([...css.matchAll(/@property\s+(--[\w-]+)/g)].map((match) => match[1]));
    const all = cssRules(css);
    const declarationsOf = (rule: CssRule) =>
        rule.body
            .split(';')
            .map((declaration) => declaration.trim())
            .filter(Boolean);
    const setBy = (rule: CssRule) => declarationsOf(rule).filter((declaration) => declaration.startsWith('--')).map((declaration) => declaration.split(':')[0].trim());
    const faults = new Set<string>();

    for (const list of lists) {
        for (const name of list) {
            const set = new Set(list.filter((other) => variantOf(other) === variantOf(name)).flatMap((other) => rulesOf(all, other).flatMap(setBy)));

            for (const rule of rulesOf(all, name)) {
                for (const declaration of declarationsOf(rule).filter((one) => !one.startsWith('--'))) {
                    const reads = [...declaration.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((match) => match[1]);

                    if (reads.some((variable) => registered.has(variable) && !set.has(variable))) {
                        faults.add(`${name} { ${declaration.split(':')[0].trim()} }`);
                    }
                }
            }
        }
    }

    return [...faults];
}

describe('the markdown editor and preview in a shadow root', () => {
    it('finds each kind of class that draws nothing there, and passes those that set their own values', async () => {
        const lists = [
            ['ring-2'],
            ['shadow-sm'],
            ['border'],
            ['focus-visible:outline-2'],
            ['border', 'border-solid'],
            ['focus-visible:outline-2', 'focus-visible:outline-solid'],
            ['has-[.cm-focused]:[box-shadow:0_0_0_1px_var(--color-primary)]', '[border-width:1px]', 'border-solid'],
        ];

        expect(shadowFaults(await buildTailwind(lists.flat()), lists)).toEqual([
            'ring-2 { box-shadow }',
            'shadow-sm { box-shadow }',
            'border { border-style }',
            'focus-visible:outline-2 { outline-style }',
        ]);
    });

    it('draws every class of the editor and the preview from no Tailwind variable that only an @property rule sets, unless a class beside it sets it', async () => {
        const lists = classLists();

        expect(lists.flat()).toContain('focus-visible:outline-solid');
        expect(shadowFaults(await buildTailwind(lists.flat()), lists)).toEqual([]);
    });
});
