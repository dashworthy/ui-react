/*
 * For tests: classes compiled as an app compiles them, with Tailwind and the
 * theme, and the compiled rules read back, so a test can say what a class
 * draws: in a shadow root, which registers none of Tailwind's @property
 * rules, or against another class on the same element. Test-only: no entry
 * imports it.
 */
import { resolve } from 'node:path';
import { compile, optimize } from '@tailwindcss/node';

const SRC = __dirname;

/** The CSS Tailwind and the theme compile for `candidates`. */
export async function buildTailwind(candidates: string[]): Promise<string> {
    const compiler = await compile("@import 'tailwindcss';\n@import './theme.css';\n", { base: resolve(SRC), onDependency: () => {} });

    return optimize(compiler.build(candidates)).code;
}

export type CssRule = { selector: string; body: string };

/** The style rules of compiled CSS, in order, flattened out of their at-rules. */
export function cssRules(css: string): CssRule[] {
    const found: CssRule[] = [];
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

/** A class's rules in compiled CSS: those whose selector holds the class as a whole. */
export function rulesOf(all: CssRule[], name: string): CssRule[] {
    const escaped = CSS.escape(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const holds = new RegExp(`(^|[^\\w\\\\-])\\.${escaped}(?![\\w\\\\-])`);

    return all.filter((rule) => holds.test(rule.selector));
}

/**
 * The variants a class is drawn under, such as `focus-visible:` for
 * `focus-visible:outline-2`: the part before its last colon outside
 * brackets, so `[box-shadow:x]` has none.
 */
export function variantOf(name: string): string {
    let depth = 0;
    let last = -1;

    for (let at = 0; at < name.length; at += 1) {
        if (name[at] === '[') {
            depth += 1;
        } else if (name[at] === ']') {
            depth -= 1;
        } else if (name[at] === ':' && depth === 0) {
            last = at;
        }
    }

    return name.slice(0, last + 1);
}
