import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/*
 * For tests: the WCAG contrast of the docs components' colours, read from
 * theme.css and Tailwind's palette as docs-contrast.test.tsx reads them.
 * Text needs 4.5:1 (WCAG 1.4.3). An icon, a state or a focus outline needs
 * 3:1 (WCAG 1.4.11). Each is checked on the three backgrounds a docs
 * component is drawn on: the page, the surface and white.
 */

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8');
const themeCss = read('../../theme.css');
const tailwindCss = read('../../../node_modules/tailwindcss/theme.css');

/** The custom properties set in a block of CSS, by name. */
function properties(css: string): Record<string, string> {
    return Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

const root = properties(themeCss.slice(themeCss.indexOf(':root {'), themeCss.indexOf('}', themeCss.indexOf(':root {'))));
const tailwind = properties(tailwindCss);

/** The backgrounds a docs component is drawn on. */
export const BACKGROUNDS: [string, string][] = [
    ['docs-page', 'var(--docs-page)'],
    ['docs-surface', 'var(--docs-surface)'],
    ['white', '#ffffff'],
];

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
        throw new Error(`Not a colour this test reads: ${value}`);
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
 * The colour a utility sets in a class list, such as `text` in
 * `text-slate-500`, `placeholder:text` in `placeholder:text-slate-500` or
 * `focus-visible:outline` in `focus-visible:outline-docs-accent`. A colour
 * with an opacity, such as `outline-docs-accent/25`, is refused: it is not
 * one colour on every background.
 */
export function colourOf(classes: string, utility: string): string {
    for (const name of classes.split(/\s+/)) {
        if (!name.startsWith(`${utility}-`)) {
            continue;
        }

        const value = name.slice(utility.length + 1);
        const arbitrary = /^\[(#[0-9a-f]{6})\]$/i.exec(value);

        if (arbitrary) {
            return arbitrary[1];
        }

        if (value === 'white') {
            return '#ffffff';
        }

        if (value.includes('/')) {
            throw new Error(`A colour with an opacity: ${name}`);
        }

        const docs = /^docs-([\w-]+)$/.exec(value);

        if (docs) {
            return `var(--docs-${docs[1]})`;
        }

        const named = /^([a-z]+-\d{2,3})$/.exec(value);

        if (named && tailwind[`color-${named[1]}`]) {
            return tailwind[`color-${named[1]}`];
        }
    }

    throw new Error(`No ${utility} colour in: ${classes}`);
}

/** A colour to check, by name, with the backgrounds it is drawn on. */
export type Pair = [name: string, colour: string, backgrounds?: [string, string][]];

/** Each colour below `minimum` on one of its backgrounds, as `name on background: ratio`. */
export function below(minimum: number, pairs: Pair[]): string[] {
    return pairs.flatMap(([name, colour, backgrounds = BACKGROUNDS]) =>
        backgrounds
            .filter(([, background]) => contrast(colour, background) < minimum)
            .map(([on, background]) => `${name} on ${on}: ${contrast(colour, background).toFixed(2)}`),
    );
}

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

/**
 * Each focusable element in `root` that does not draw the docs' focus ring:
 * one solid 2px outline in the accent, which is 3:1 on every docs
 * background. `outline-none` or `outline-hidden` beside it hides it, as in
 * Tailwind 4 they set the outline style that `outline-2` reads, and an
 * opacity, such as `outline-docs-accent/25`, takes it below 3:1. Elements
 * that match `skip`, such as the page's own links in a table's cells, are
 * left out.
 */
export function focusRingFaults(root: ParentNode, skip?: string): string[] {
    const focusable = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];

    return focusable.filter((element) => !skip || !element.matches(skip)).flatMap((element) => {
        const classes = [...element.classList];
        const name = `<${element.tagName.toLowerCase()}> ${element.textContent?.trim().slice(0, 40) || element.getAttribute('aria-label') || ''}`;
        const faults = [
            ...['focus-visible:outline-2', 'focus-visible:outline-docs-accent']
                .filter((ring) => !classes.includes(ring))
                .map((ring) => `no ${ring}`),
            ...classes.filter((token) => /(^|:)outline-(none|hidden)$/.test(token) || /(^|:)outline-docs-accent\//.test(token)),
        ];

        return faults.map((fault) => `${name}: ${fault}`);
    });
}
