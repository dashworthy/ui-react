import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { FOCUS } from './lib/docs/tokens';

/**
 * WCAG contrast for tests, read from the real theme: `src/theme.css` for the
 * theme's colours in light (`:root`) and dark (`.dark`), and Tailwind's own
 * palette for colours such as `red-400`. Colours are oklch, as both files give
 * them; a translucent one is laid over what is behind it in sRGB, as a browser
 * draws it. The docs components' colours, `docs-ink` and the rest, are hex,
 * set on `:root, :host` and drawn light in either mode; the docs helpers at
 * the end check them on the docs' backgrounds.
 */

export type ThemeMode = 'light' | 'dark';

/** An sRGB colour, each channel 0 to 1, as drawn on the screen. */
export type Rgb = readonly [number, number, number];

/** The custom properties set in the first block of `css` whose selector is `selector`. */
function properties(css: string, selector: string): Map<string, string> {
    const start = css.indexOf(`${selector} {`);

    if (start === -1) {
        throw new Error(`No ${selector} block.`);
    }

    const open = css.indexOf('{', start);
    let end = open + 1;

    for (let depth = 1; depth > 0; end++) {
        depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0;
    }

    // Only the block's own declarations, not those of the blocks inside it, such as keyframes.
    const body = css.slice(open + 1, end - 1).replace(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '');
    const found = new Map<string, string>();

    for (const match of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
        found.set(match[1], match[2].trim());
    }

    return found;
}

const root = resolve(__dirname, '..');
const theme = readFileSync(resolve(root, 'src/theme.css'), 'utf8');
const modes: Record<ThemeMode, Map<string, string>> = {
    light: properties(theme, ':root'),
    dark: properties(theme, '.dark'),
};
const themeColors = properties(theme, '@theme');
const palette = properties(readFileSync(resolve(root, 'node_modules/tailwindcss/theme.css'), 'utf8'), '@theme default');

/** The `--docs-*` properties of theme.css, from every block whose selectors include `:root`, such as `:root, :host`. */
const docs = new Map<string, string>(
    [...theme.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@;]+)\{([^{}]*)\}/g)]
        .filter((block) => block[1].split(',').some((selector) => selector.trim() === ':root'))
        .flatMap((block) => [...block[2].matchAll(/--(docs-[\w-]+):\s*([^;]+);/g)].map((match): [string, string] => [match[1], match[2].trim()])),
);

/**
 * The oklch value behind a colour utility's name, such as `muted-foreground`
 * or `red-400`, through the theme's `--color-*` mapping (and its fallback)
 * where it has one; null for a name that is no colour. A docs colour, such as
 * `docs-accent`, gives its hex value, and so does an arbitrary one, such as
 * `[#f1f2f4]`.
 */
export function colorValue(name: string, mode: ThemeMode): string | null {
    const arbitrary = /^\[(#(?:[0-9a-f]{3}){1,2})\]$/i.exec(name);

    if (arbitrary !== null) {
        return arbitrary[1];
    }

    const mapped = themeColors.get(`color-${name}`);

    if (mapped !== undefined) {
        // `var(--x)` or `var(--x, var(--y))`: the first that the mode sets.
        for (const match of mapped.matchAll(/var\(--([\w-]+)/g)) {
            const value = modes[mode].get(match[1]);

            if (value !== undefined) {
                return value;
            }
        }

        // Then a docs colour, which no mode sets: the docs are drawn light in either.
        for (const match of mapped.matchAll(/var\(--([\w-]+)/g)) {
            const value = docs.get(match[1]);

            if (value !== undefined) {
                return value;
            }
        }
    }

    return modes[mode].get(name) ?? palette.get(`color-${name}`) ?? null;
}

/** An `oklch(L C h)` colour in sRGB, clipped to the gamut as a browser draws it; or a `#rgb` or `#rrggbb` one. */
export function srgb(oklch: string): Rgb {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(oklch.trim());

    if (hex !== null) {
        const digits = hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join('') : hex[1];

        return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16) / 255) as unknown as Rgb;
    }

    const match = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(oklch);

    if (match === null) {
        throw new Error(`Not an opaque oklch colour: ${oklch}`);
    }

    const lightness = Number(match[1]) / (match[2] === '%' ? 100 : 1);
    const chroma = Number(match[3]);
    const hue = (Number(match[4]) * Math.PI) / 180;
    const a = chroma * Math.cos(hue);
    const b = chroma * Math.sin(hue);

    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;

    const encode = (linear: number) => {
        const clipped = Math.min(1, Math.max(0, linear));

        return clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055;
    };

    return [
        encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ];
}

/** `front` at `alpha` laid over `back`. */
export function over(front: Rgb, alpha: number, back: Rgb): Rgb {
    return [0, 1, 2].map((channel) => front[channel] * alpha + back[channel] * (1 - alpha)) as unknown as Rgb;
}

/** Relative luminance (WCAG 2). */
export function luminance([red, green, blue]: Rgb): number {
    const linear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);

    return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

/** The contrast ratio of two colours. */
export function ratio(one: Rgb, other: Rgb): number {
    const [lighter, darker] = [luminance(one), luminance(other)].sort((x, y) => y - x);

    return (lighter + 0.05) / (darker + 0.05);
}

/** A named colour, with any `/NN` opacity, in a theme mode: `primary`, `input/30`. */
export function paint(name: string, mode: ThemeMode): { rgb: Rgb; alpha: number } {
    const [base, percent] = name.split('/');
    const value = colorValue(base, mode);

    if (value === null) {
        throw new Error(`No colour named ${base} in ${mode}.`);
    }

    return { rgb: srgb(value), alpha: percent === undefined ? 1 : Number(percent) / 100 };
}

/** The contrast ratio of two named, opaque colours in a theme mode, such as `primary` on `background`. */
export function contrast(name: string, against: string, mode: ThemeMode): number {
    return ratio(paint(name, mode).rgb, paint(against, mode).rgb);
}

/**
 * The colour a utility sets for one state, from an element's classes: the
 * `x` of `${variant}${property}-x` (`border-control`,
 * `focus-visible:outline-primary`, `dark:bg-input/30`), or null when no class
 * sets one. Throws when more than one does.
 */
export function stateColor(classes: readonly string[], variant: string, property: string): string | null {
    const prefix = `${variant}${property}-`;
    const names = classes
        .filter((name) => name.startsWith(prefix))
        .map((name) => name.slice(prefix.length))
        .filter((name) => colorValue(name.split('/')[0], 'light') !== null);

    if (names.length > 1) {
        throw new Error(`More than one ${prefix} colour: ${names.join(', ')}`);
    }

    return names[0] ?? null;
}

/** A state's colour in a mode: the `dark:` form of the variant first in dark, then the plain one. */
export function modeColor(classes: readonly string[], variant: string, property: string, mode: ThemeMode): string | null {
    return (mode === 'dark' ? stateColor(classes, `dark:${variant}`, property) : null) ?? stateColor(classes, variant, property);
}

/*
 * The docs components, which are drawn light on three backgrounds: the page,
 * the surface and white. Text needs 4.5:1 there (WCAG 1.4.3); an icon, a
 * state's mark or a focus outline needs 3:1 (WCAG 1.4.11).
 */

/** The backgrounds a docs component is drawn on, by colour name. */
export const DOCS_BACKGROUNDS: readonly string[] = ['docs-page', 'docs-surface', 'white'];

/**
 * The colour a utility sets in a docs component's classes, by name: the
 * `docs-ink` of `text-docs-ink` for `text`, or the `docs-accent` of
 * `focus-visible:outline-docs-accent` for `focus-visible:outline`. Throws
 * when no class sets one, and for a colour with an opacity, such as
 * `outline-docs-accent/25`, which is not one colour on every background.
 */
export function docsColor(classes: string, utility: string): string {
    const at = utility.lastIndexOf(':') + 1;
    const name = stateColor(classes.split(/\s+/).filter(Boolean), utility.slice(0, at), utility.slice(at));

    if (name === null) {
        throw new Error(`No ${utility} colour in: ${classes}`);
    }

    if (name.includes('/')) {
        throw new Error(`A colour with an opacity: ${utility}-${name}`);
    }

    return name;
}

/** A docs colour to check: what it is, its name, and the backgrounds it is drawn on, which are the docs' three unless given. */
export type ContrastPair = [label: string, color: string, backgrounds?: readonly string[]];

/** Each docs colour under `minimum` on one of its backgrounds, as `label on background: ratio`. */
export function below(minimum: number, pairs: readonly ContrastPair[]): string[] {
    return pairs.flatMap(([label, color, backgrounds = DOCS_BACKGROUNDS]) =>
        backgrounds
            .map((background): [string, number] => [background, contrast(color, background, 'light')])
            .filter(([, value]) => value < minimum)
            .map(([background, value]) => `${label} on ${background}: ${value.toFixed(2)}`),
    );
}

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

/**
 * The faults in the focus of each focusable element in `root`, but those that
 * match `skip`. Each must draw the docs' focus, FOCUS.ring from
 * lib/docs/tokens, a white ring at its edge inside a solid docs-accent
 * outline: each of its classes that is missing is a fault. So is each of
 * these classes beside it, with any variant prefix:
 * - `outline` and `outline-<n>`, whose style is `var(--tw-outline-style)`,
 *   and any `ring` or `ring-*`, which reads `--tw-*` variables: a shadow root
 *   never sets them;
 * - `outline-none` and `outline-hidden`, which hide the outline;
 * - an outline colour with an opacity, such as `outline-white/40`, which is
 *   not one colour on every background;
 * - `transition`, `transition-all` and `transition-colors`, whose properties
 *   include `outline-color`, so the outline fades in from the text's colour.
 *   A transition that leaves it out, such as `transition-opacity` or
 *   `transition-[color,background-color]`, is not a fault.
 */
export function focusRingFaults(root: ParentNode, skip?: string): string[] {
    const ring = FOCUS.ring.split(' ');

    return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((element) => skip === undefined || !element.matches(skip))
        .flatMap((element) => {
            const classes = [...element.classList];
            const name = `<${element.tagName.toLowerCase()}> ${element.textContent?.trim().slice(0, 40) || element.getAttribute('aria-label') || ''}`;
            const faults = [
                ...ring.filter((token) => !classes.includes(token)).map((token) => `no ${token}`),
                ...classes.filter(
                    (token) =>
                        /(^|:)outline(-(none|hidden|\d+))?$/.test(token) ||
                        /(^|:)ring(-.+)?$/.test(token) ||
                        /(^|:)outline-(?!offset)[\w-]+\/\d+$/.test(token) ||
                        /(^|:)transition(-all|-colors)?$/.test(token),
                ),
            ];

            return faults.map((fault) => `${name}: ${fault}`);
        });
}
