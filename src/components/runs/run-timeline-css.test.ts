import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { createElement } from 'react';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { cn } from '../../lib/utils';
import { buildTailwind as build, cssRules as rules, rulesOf, variantOf } from '../../test-tailwind';
import type { CssRule as Rule } from '../../test-tailwind';
import { badgeVariants } from '../badge';
import { buttonVariants } from '../button';
import { RunTimeline } from './run-timeline';

/*
 | The run timeline's classes, compiled as an app compiles them, after
 | Tailwind and the theme. A stylesheet in a shadow root registers none of
 | Tailwind's @property rules, so a --tw-* variable that only such a rule
 | gives a value has none there, and a declaration that reads it with no
 | fallback draws nothing: every `ring-*` and `shadow-*` (a box-shadow of
 | var(--tw-ring-shadow) and the rest), `outline-2` with no `outline-solid`,
 | `border` with no style, and a translate along one axis. The run tree's
 | and the docs' checks are of the same kind (src/docs-css.test.ts).
 */

const SRC = resolve(__dirname, '../..');

/** The timeline's own sources: the view, its step, and its stories, which draw it in Storybook. */
const SOURCES = ['components/runs/run-timeline.tsx', 'components/runs/run-timeline-step.tsx', 'components/runs/run-timeline.stories.tsx'];

/**
 * The class lists of the timeline's sources, each the words of the string
 * literals of one element's classes: a `className` attribute, or a `cn(…)`
 * call, with every branch in it; any other string literal is a list of its
 * own (a marker's classes in MARKERS, say). The value of another attribute,
 * such as `variant="outline"`, is no class.
 */
function classLists(): string[][] {
    const lists: string[][] = [];

    for (const path of SOURCES) {
        const file = resolve(SRC, path);
        const words = (node: ts.Node, into: Set<string>): void => {
            if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
                node.text.split(/\s+/).filter(Boolean).forEach((word) => into.add(word));
            }

            ts.forEachChild(node, (child) => words(child, into));
        };
        const visit = (node: ts.Node): void => {
            const isClassName = ts.isJsxAttribute(node) && node.name.getText() === 'className';
            const isCn = ts.isCallExpression(node) && node.expression.getText() === 'cn';

            if (isClassName || isCn) {
                const into = new Set<string>();

                words(node, into);
                lists.push([...into]);

                return;
            }

            if (ts.isJsxAttribute(node)) {
                return;
            }

            if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
                lists.push(node.text.split(/\s+/).filter(Boolean));
            }

            ts.forEachChild(node, visit);
        };

        visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    }

    return lists;
}

/**
 * Each class in a list whose rule reads a variable only an @property rule
 * gives a value, with no fallback, unless the rule or another class of the
 * list under the same variants sets it, as `class { property }`: `border`
 * passes beside `border-solid`, and `focus-visible:outline-2` beside
 * `focus-visible:outline-solid`, as those set the style themselves. A
 * declaration that another class of the list, under the same variants,
 * sets again later in the CSS, from values of its own, is overridden
 * there, and passes: the Alert's `[&>svg]:translate-y-0.5` beside
 * `[&>svg]:[translate:…]`.
 */
function shadowFaults(css: string, lists: string[][]): string[] {
    const registered = new Set([...css.matchAll(/@property\s+(--[\w-]+)/g)].map((match) => match[1]));
    const all = rules(css);
    const declarationsOf = (rule: Rule) =>
        rule.body
            .split(';')
            .map((declaration) => declaration.trim())
            .filter(Boolean);
    const setBy = (rule: Rule) => declarationsOf(rule).filter((declaration) => declaration.startsWith('--')).map((declaration) => declaration.split(':')[0].trim());
    const faults = new Set<string>();

    const propertyOf = (declaration: string) => declaration.split(':')[0].trim();
    const unset = (declaration: string, set: ReadonlySet<string>) =>
        [...declaration.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].some((match) => registered.has(match[1]) && !set.has(match[1]));

    for (const list of lists) {
        for (const name of list) {
            const beside = list.filter((other) => variantOf(other) === variantOf(name));
            const set = new Set(beside.flatMap((other) => rulesOf(all, other).flatMap(setBy)));
            /* Where a class beside it sets a property later in the CSS, from no unset variable. */
            const overrides = (property: string, after: number) =>
                beside.some((other) =>
                    rulesOf(all, other).some(
                        (rule) =>
                            all.indexOf(rule) > after &&
                            declarationsOf(rule).some((one) => propertyOf(one) === property && !unset(one, set)),
                    ),
                );

            for (const rule of rulesOf(all, name)) {
                for (const declaration of declarationsOf(rule).filter((one) => !one.startsWith('--'))) {
                    if (unset(declaration, set) && !overrides(propertyOf(declaration), all.indexOf(rule))) {
                        faults.add(`${name} { ${propertyOf(declaration)} }`);
                    }
                }
            }
        }
    }

    return [...faults];
}

describe('RunTimeline in a shadow root', () => {
    it('finds each kind of class that draws nothing there, and passes those that set their own values', async () => {
        const lists = [
            ['ring-2'],
            ['shadow-sm'],
            ['outline-2'],
            ['border', 'border-l-4'],
            ['-translate-y-1/2'],
            ['focus-visible:outline-2', 'outline-solid'],
            ['border', 'border-solid'],
            ['focus-visible:outline-2', 'focus-visible:outline-solid'],
            ['[box-shadow:0_0_0_1px_currentColor]', 'border-dashed', '[border-width:1.5px]'],
            // An arbitrary property's own colon is no variant: it sets the style beside `border-l-2`.
            ['border-l-2', '[--tw-border-style:solid]'],
            // A translate written out, later in the CSS, overrides the one-axis utility beside it.
            ['[&>svg]:translate-y-0.5', '[&>svg]:[translate:0_calc(var(--spacing)*0.5)]'],
        ];

        expect(shadowFaults(await build(lists.flat()), lists)).toEqual([
            'ring-2 { box-shadow }',
            'shadow-sm { box-shadow }',
            'outline-2 { outline-style }',
            'border { border-style }',
            'border-l-4 { border-left-style }',
            '-translate-y-1/2 { translate }',
            'focus-visible:outline-2 { outline-style }',
        ]);
    });

    /*
     | The alerts' classes are the shared Alert's as well as the timeline's,
     | so they are checked as drawn: the load error, and a message not taken
     | over the timeline (#26's NotTaken). The Alert draws its border with no
     | style, and nudges its icon down with a translate along one axis.
     */
    it.each([
        ['the load error', { run: null, error: 'The server answered 502.' }],
        ['a message not taken', { run: null, answerError: 'The server did not take the answer.' }],
    ])('draws %s’s alert from no variable a shadow root leaves unset', async (_what, props) => {
        const { container } = render(createElement(RunTimeline, props));
        const list = container.querySelector('[role="alert"]')!.className.split(/\s+/).filter(Boolean);

        expect(list).toContain('border-solid');
        expect(shadowFaults(await build(list), [list])).toEqual([]);
    });

    it('draws every class of the timeline from no Tailwind variable that only an @property rule sets, unless it or a class beside it sets it', async () => {
        const lists = classLists();

        expect(shadowFaults(await build(lists.flat()), lists)).toEqual([]);
    });
});

/*
 | The timeline draws the shared Badge (its visit, attempt and Answered
 | badges) and Button (Try again), and every run view is held to the same
 | bar, so each variant of both draws all it draws in a shadow root: its
 | border with a style of its own, and its focus ring, its aria-invalid
 | ring and its shadow from no Tailwind variable that only an @property
 | rule sets. Each variant's classes, with the base, as `cn` merges them.
 */
describe('Badge and Button in a shadow root', () => {
    const faults = async (classes: string) => {
        const list = cn(classes).split(/\s+/).filter(Boolean);

        return shadowFaults(await build(list), [list]);
    };

    it.each(['default', 'secondary', 'destructive', 'outline', 'success', 'info', 'warning', 'contrast'] as const)(
        'draws the %s badge from no variable a shadow root leaves unset',
        async (variant) => {
            expect(await faults(badgeVariants({ variant }))).toEqual([]);
        },
    );

    it.each(
        (['default', 'destructive', 'outline', 'secondary', 'ghost', 'link'] as const).flatMap((variant) =>
            (['default', 'sm', 'lg', 'icon'] as const).map((size) => [variant, size] as const),
        ),
    )('draws the %s button, at size %s, from no variable a shadow root leaves unset', async (variant, size) => {
        expect(await faults(buttonVariants({ variant, size }))).toEqual([]);
    });
});
