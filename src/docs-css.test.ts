import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile, optimize } from '@tailwindcss/node';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/*
 * docs.css compiled as a site compiles it, after Tailwind and the theme, and
 * flattened, so each rule shows its whole selector and the layers it sits in.
 */

type Rule = { selector: string; layers: string[]; body: string };

const NOT_PROSE = ':not(:where(.not-prose, .not-prose *))';

async function build(candidates: string[]): Promise<string> {
    const compiler = await compile(
        "@import 'tailwindcss';\n@import './theme.css';\n@import './docs.css';\n",
        { base: __dirname, onDependency: () => {} },
    );

    return optimize(compiler.build(candidates)).code;
}

/** The style rules of compiled CSS, in order, with the @layer blocks around each. */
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
                found.push({
                    selector: prelude.replace(/\s+/g, ' '),
                    layers: open.filter((block) => block.startsWith('@layer')),
                    body: text.trim(),
                });
            }

            text = '';
        } else if (char === ';' && (open.length === 0 || open[open.length - 1].startsWith('@'))) {
            // A statement such as `@layer theme, base;`, or a declaration of an at-rule.
            text = '';
        } else {
            text += char;
        }
    }

    return found;
}

/** The docs entry's components, stories and helpers, tests left out. */
function docsSources(): string[] {
    return ['components/docs', 'lib/docs'].flatMap((folder) =>
        readdirSync(resolve(__dirname, folder))
            .filter((name) => /\.tsx?$/.test(name) && !/\.test(?:-d)?\./.test(name))
            .map((name) => resolve(__dirname, folder, name)),
    );
}

/** Each word in the string literals of the docs sources: every class they may draw, and words Tailwind ignores. */
function docsCandidates(): string[] {
    const words = new Set<string>();

    for (const path of docsSources()) {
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

/** The custom properties named `--docs-*` that the rules for a selector, such as `:root`, set. */
function docsVariablesOn(all: Rule[], selector: string): string[] {
    return all
        .filter((rule) => rule.selector.split(',').map((part) => part.trim()).includes(selector))
        .flatMap((rule) => [...rule.body.matchAll(/(?:^|[;\s])(--docs-[\w-]+)\s*:/g)].map((match) => match[1]));
}

const ARTICLE = ['prose', 'docs-prose', 'not-prose', 'mt-0', 'mb-0', 'no-underline', 'font-normal', 'text-sm'];

describe('docs.css', () => {
    it('keeps every article rule off a not-prose element and what it holds', async () => {
        const inside = rules(await build(ARTICLE)).filter((rule) => rule.selector.startsWith('.docs-prose '));

        expect(inside.length).toBeGreaterThan(5);
        expect(inside.filter((rule) => !rule.selector.includes(NOT_PROSE)).map((rule) => rule.selector)).toEqual([]);
    });

    it("sits in the utilities layer, after .prose and before a writer's own classes", async () => {
        const all = rules(await build(ARTICLE));
        const at = (selector: string) => all.findIndex((rule) => rule.selector === selector);
        const article = all.filter((rule) => rule.selector.startsWith('.docs-prose'));

        expect(article.filter((rule) => !rule.layers.includes('@layer utilities')).map((rule) => rule.selector)).toEqual([]);

        const first = all.indexOf(article[0]);
        const last = all.indexOf(article[article.length - 1]);

        expect(at('.prose')).toBeGreaterThan(-1);
        expect(at('.prose')).toBeLessThan(first);

        for (const own of ['.mt-0', '.mb-0', '.no-underline', '.font-normal', '.text-sm']) {
            expect(at(own), own).toBeGreaterThan(last);
        }
    });

    it("puts m-0, mx-auto and my-0 before it, where they lose, and p-0 after it, as its header says", async () => {
        const all = rules(await build([...ARTICLE, 'm-0', 'mx-auto', 'my-0', 'p-0']));
        const at = (selector: string) => all.findIndex((rule) => rule.selector === selector);
        const first = all.findIndex((rule) => rule.selector.startsWith('.docs-prose'));

        for (const before of ['.m-0', '.mx-auto', '.my-0']) {
            expect(at(before), before).toBeGreaterThan(-1);
            expect(at(before), before).toBeLessThan(first);
        }

        expect(at('.p-0')).toBeGreaterThan(first);
    });

    it('underlines an article link at all times, not only on hover', async () => {
        const links = rules(await build(ARTICLE)).filter(
            (rule) => rule.selector === `.docs-prose :where(a)${NOT_PROSE}` || rule.selector === '.docs-prose :where(a)',
        );

        expect(links.length).toBeGreaterThan(0);
        expect(links.some((rule) => /text-decoration-line:\s*underline/.test(rule.body))).toBe(true);
        expect(links.some((rule) => /text-decoration-line:\s*none/.test(rule.body))).toBe(false);
    });

    it('outlines a table frame that has the keyboard focus, as a frame given tabindex="0" can', async () => {
        const focus = rules(await build(ARTICLE)).filter(
            (rule) => rule.selector.startsWith('.docs-prose :where(.table-wrap)') && rule.selector.includes(':focus-visible'),
        );

        expect(focus.map((rule) => rule.selector)).toEqual([`.docs-prose :where(.table-wrap)${NOT_PROSE}:focus-visible`]);
        expect(focus[0]?.body).toMatch(/outline-width:\s*2px/);
        expect(focus[0]?.body).toMatch(/outline-color:\s*var\(--color-docs-accent\)/);
    });

    it("draws a table frame's focus solid, from no Tailwind variable that only an @property rule sets, so it shows in a shadow root", async () => {
        const focus = rules(await build(ARTICLE)).filter(
            (rule) => rule.selector.startsWith('.docs-prose :where(.table-wrap)') && rule.selector.includes(':focus-visible'),
        );
        const declarations = focus.flatMap((rule) => rule.body.split(';').map((declaration) => declaration.trim()));

        expect(focus).toHaveLength(1);
        expect(declarations).toContain('outline-style: solid');
        // A stylesheet in a shadow root does not register Tailwind's @property rules, so a --tw-* variable with no fallback has no value there.
        expect(declarations.filter((declaration) => /var\(\s*--tw-[\w-]+\s*\)/.test(declaration))).toEqual([]);
    });

    it('sets the --docs-* variables on :host as on :root, so a shadow root that holds the CSS has them', async () => {
        const all = rules(await build([]));
        const onRoot = docsVariablesOn(all, ':root');

        expect(onRoot.length).toBeGreaterThan(5);
        expect(onRoot.filter((name) => !docsVariablesOn(all, ':host').includes(name))).toEqual([]);
    });

    it('draws every border of the docs components from no Tailwind variable that only an @property rule sets, so it shows in a shadow root', async () => {
        const reads = rules(await build(docsCandidates())).filter((rule) => /var\(\s*--tw-border-style\s*\)/.test(rule.body));

        expect(reads.map((rule) => rule.selector)).toEqual([]);
    });

    it("draws every shadow and outline of the docs components from no Tailwind variable that only an @property rule sets, so they show in a shadow root", async () => {
        // Every `shadow-*` utility, `shadow-sm` and `shadow-[…]` alike, is a box-shadow of var(--tw-inset-shadow), var(--tw-ring-shadow)
        // and the rest, with no fallback; `outline` and `outline-2` read var(--tw-outline-style). A shadow root registers no @property
        // rule, so each of those variables has no value there, and the whole declaration draws nothing. `[box-shadow:…]` and
        // `outline-solid` set their values themselves.
        const reads = (css: string) => {
            // The variables only an @property rule gives a value; not those a rule sets itself, such as .prose's --tw-prose-*.
            const registered = new Set([...css.matchAll(/@property\s+(--[\w-]+)/g)].map((match) => match[1]));

            return rules(css).flatMap((rule) =>
                rule.body
                    .split(';')
                    .map((declaration) => declaration.trim())
                    .filter(
                        (declaration) =>
                            /^(box-shadow|outline-style)\s*:/.test(declaration) &&
                            [...declaration.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].some((match) => registered.has(match[1])),
                    )
                    .map((declaration) => `${rule.selector} { ${declaration.split(':')[0]} }`),
            );
        };

        // The check finds each kind it is for.
        expect(reads(await build(['shadow-sm', 'shadow-[0_1px_0_#000]', 'outline-2', '[box-shadow:0_1px_0_#000]', 'outline-solid']))).toEqual([
            '.shadow-\\[0_1px_0_\\#000\\] { box-shadow }',
            '.shadow-sm { box-shadow }',
            '.outline-2 { outline-style }',
        ]);
        expect(reads(await build(docsCandidates()))).toEqual([]);
    });

    it('draws every declaration of the docs components from no Tailwind variable that only an @property rule sets, unless its own rule sets it, so each shows in a shadow root', async () => {
        // Beyond box-shadow, outline-style and border-style: translate, scale, gradients, divide-* and the rest read --tw-*
        // variables too. -translate-y-1/2 sets --tw-translate-y but reads --tw-translate-x, which only @property gives a value,
        // so in a shadow root its translate is none. A read with a fallback, such as rotate-x-45's var(--tw-rotate-y, ), and a
        // value set alone, such as [translate:0_-50%], draw there.
        const reads = (css: string) => {
            const registered = new Set([...css.matchAll(/@property\s+(--[\w-]+)/g)].map((match) => match[1]));

            return rules(css).flatMap((rule) => {
                const declarations = rule.body
                    .split(';')
                    .map((declaration) => declaration.trim())
                    .filter(Boolean);
                const own = new Set(declarations.filter((declaration) => declaration.startsWith('--')).map((declaration) => declaration.split(':')[0].trim()));

                return declarations
                    .filter((declaration) => !declaration.startsWith('--'))
                    .filter((declaration) => [...declaration.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].some((match) => registered.has(match[1]) && !own.has(match[1])))
                    .map((declaration) => `${rule.selector} { ${declaration.split(':')[0].trim()} }`);
            });
        };

        // The check finds each kind it is for, and passes what draws in a shadow root.
        expect(
            reads(await build(['-translate-y-1/2', 'scale-x-50', 'bg-linear-to-r', 'from-white', 'divide-y', 'shadow-sm', '[translate:0_-50%]', 'rotate-x-45', 'scale-50', '[box-shadow:0_1px_0_#000]'])),
        ).toEqual([
            '.-translate-y-1\\/2 { translate }',
            '.scale-x-50 { scale }',
            ':where(.divide-y > :not(:last-child)) { border-bottom-style }',
            ':where(.divide-y > :not(:last-child)) { border-top-style }',
            '.bg-linear-to-r { background-image }',
            '.shadow-sm { box-shadow }',
        ]);
        expect(reads(await build(docsCandidates()))).toEqual([]);
    });

    it('paints the terminal from the --docs-terminal tokens, so a site can set its own', async () => {
        const all = rules(await build(['bg-docs-terminal', 'bg-docs-terminal-bar']));
        const body = (selector: string) => all.find((rule) => rule.selector === selector)?.body ?? '';

        expect(body('.bg-docs-terminal')).toMatch(/background-color:\s*var\(--color-docs-terminal\)/);
        expect(body('.bg-docs-terminal-bar')).toMatch(/background-color:\s*var\(--color-docs-terminal-bar\)/);
        expect(body(':root, :host')).toMatch(/--color-docs-terminal:\s*var\(--docs-terminal\)/);
        expect(body(':root, :host')).toMatch(/--color-docs-terminal-bar:\s*var\(--docs-terminal-bar\)/);
    });
});
