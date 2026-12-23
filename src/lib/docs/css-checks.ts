import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile, optimize } from '@tailwindcss/node';

/*
 * For tests: the docs' CSS compiled as a site compiles it, after Tailwind
 * and the theme, and the colours a component's classes draw with, measured
 * as WCAG measures contrast. docs-contrast.test.tsx reads colours the same
 * way: from theme.css's `:root` blocks and Tailwind's own theme.
 */

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8');

/** The custom properties set in a block of CSS, by name. */
function properties(css: string): Record<string, string> {
    return Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

const themeCss = read('theme.css');
// Every block for :root, such as `:root, :host`, where the --docs-* colours are set.
const root = Object.assign(
    {},
    ...[...themeCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(:root\b[^{}]*)\{([^}]*)\}/g)].map((block) => properties(block[2])),
) as Record<string, string>;
const tailwind = properties(read('../node_modules/tailwindcss/theme.css'));

/** The backgrounds the docs components sit on, as colours this module reads. */
export const DOCS_BACKGROUNDS = {
    'docs-page': 'var(--docs-page)',
    'docs-surface': 'var(--docs-surface)',
    white: '#ffffff',
} as const;

/** The terminal's background. */
export const TERMINAL_BACKGROUND = 'var(--docs-terminal)';

/** A colour as sRGB channels from 0 to 1: hex, `oklch(L% C h)`, or `var(--docs-…)` from the theme. */
function srgb(value: string): number[] {
    const variable = /^var\(--([\w-]+)\)$/.exec(value);

    if (variable) {
        return srgb(root[variable[1]] ?? '');
    }

    const hex = /^#([0-9a-f]{6})$/i.exec(value);

    if (hex) {
        return [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16) / 255);
    }

    const oklch = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/.exec(value);

    if (!oklch) {
        throw new Error(`Not a colour this module reads: ${value}`);
    }

    const [lightness, chroma, hue] = [Number(oklch[1]) / 100, Number(oklch[2]), Number(oklch[3])];
    const a = chroma * Math.cos((hue * Math.PI) / 180);
    const b = chroma * Math.sin((hue * Math.PI) / 180);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const linear = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];

    return linear.map((channel) => {
        const clamped = Math.min(1, Math.max(0, channel));

        return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
    });
}

/** WCAG's contrast ratio between two colours. */
export function contrast(first: string, second: string): number {
    const luminance = (value: string) => {
        const [r, g, b] = srgb(value).map((channel) =>
            channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
        );

        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x);

    return (high + 0.05) / (low + 0.05);
}

/**
 * The colour a class list sets for `kind`, such as `text-slate-500`,
 * `bg-[#7c8aa0]`, `border-docs-line` or `focus-visible:outline-docs-accent`
 * for `outline`. A variant before the class counts; an opacity after it
 * does not read.
 */
export function colourOf(classes: string, kind: 'text' | 'bg' | 'border' | 'outline'): string {
    for (const name of classes.split(/\s+/)) {
        const utility = name.slice(name.lastIndexOf(':') + 1);

        if (!utility.startsWith(`${kind}-`)) {
            continue;
        }

        const value = utility.slice(kind.length + 1);
        const arbitrary = /^\[(#[0-9a-f]{6})\]$/i.exec(value);

        if (arbitrary) {
            return arbitrary[1];
        }

        if (value === 'white') {
            return '#ffffff';
        }

        const docs = /^docs-([\w-]+)$/.exec(value);

        if (docs) {
            return `var(--docs-${docs[1]})`;
        }

        if (/^[a-z]+-\d{2,3}$/.test(value) && tailwind[`color-${value}`]) {
            return tailwind[`color-${value}`];
        }
    }

    throw new Error(`No ${kind} colour in: ${classes}`);
}

/** Each pair below `minimum`, as `name on background: ratio`. */
export function below(minimum: number, pairs: [name: string, colour: string, on: string, background: string][]): string[] {
    return pairs
        .filter(([, colour, , background]) => contrast(colour, background) < minimum)
        .map(([name, colour, on, background]) => `${name} on ${on}: ${contrast(colour, background).toFixed(2)}`);
}

/** Pairs of a colour with each of the docs backgrounds. */
export function onDocsBackgrounds(name: string, colour: string): [string, string, string, string][] {
    return Object.entries(DOCS_BACKGROUNDS).map(([on, background]) => [name, colour, on, background]);
}

/** A style rule of compiled CSS, with its whole selector and the @layer blocks around it. */
export type Rule = { selector: string; layers: string[]; body: string };

/** Compiles Tailwind, the theme and docs.css for these class names, as a site would. */
export async function compileDocsCss(candidates: string[]): Promise<Rule[]> {
    const compiler = await compile("@import 'tailwindcss';\n@import './theme.css';\n@import './docs.css';\n", {
        base: resolve(__dirname, '../..'),
        onDependency: () => {},
    });
    const css = optimize(compiler.build(candidates)).code;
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
            text = '';
        } else {
            text += char;
        }
    }

    return found;
}

/** Whether an element matches a selector; false for one jsdom cannot read, such as a pseudo-element's. */
function matches(element: Element, selector: string): boolean {
    try {
        return element.matches(selector);
    } catch {
        return false;
    }
}

/** The compiled rules whose selector matches the element, for each selector in a list. */
export function rulesFor(element: Element, rules: Rule[]): Rule[] {
    return rules.filter((rule) => rule.selector.split(/,(?![^(]*\))/).some((one) => matches(element, one.trim())));
}

/**
 * The outline an element draws when focused from the keyboard: its
 * declarations, in the order of the compiled CSS, from every rule that
 * matches it, with `:focus-visible` taken as true. `var(--tw-outline-style)`
 * reads the custom property the same rules set, else Tailwind's `solid`.
 */
export function focusOutline(element: Element, rules: Rule[]): { style: string; width: string; colour: string } {
    const declared: Record<string, string> = {};

    for (const rule of rules) {
        const selectors = rule.selector.split(/,(?![^(]*\))/).map((one) => one.trim().replaceAll(':focus-visible', ''));

        if (!selectors.some((one) => matches(element, one))) {
            continue;
        }

        for (const declaration of rule.body.split(';')) {
            const colon = declaration.indexOf(':');

            if (colon !== -1) {
                declared[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim();
            }
        }
    }

    const style = declared['outline-style'] ?? 'none';

    return {
        style: style === 'var(--tw-outline-style)' ? (declared['--tw-outline-style'] ?? 'solid') : style,
        width: declared['outline-width'] ?? '',
        colour: declared['outline-color'] ?? '',
    };
}
