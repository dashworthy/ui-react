import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * WCAG contrast for tests, read from the real theme: `src/theme.css` for the
 * theme's colours in light (`:root`) and dark (`.dark`), and Tailwind's own
 * palette for colours such as `red-400`. Colours are oklch, as both files give
 * them; a translucent one is laid over what is behind it in sRGB, as a browser
 * draws it.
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

/**
 * The oklch value behind a colour utility's name, such as `muted-foreground`
 * or `red-400`, through the theme's `--color-*` mapping (and its fallback)
 * where it has one; null for a name that is no colour.
 */
export function colorValue(name: string, mode: ThemeMode): string | null {
    const mapped = themeColors.get(`color-${name}`);

    if (mapped !== undefined) {
        // `var(--x)` or `var(--x, var(--y))`: the first that the mode sets.
        for (const match of mapped.matchAll(/var\(--([\w-]+)/g)) {
            const value = modes[mode].get(match[1]);

            if (value !== undefined) {
                return value;
            }
        }
    }

    return modes[mode].get(name) ?? palette.get(`color-${name}`) ?? null;
}

/** An `oklch(L C h)` colour in sRGB, clipped to the gamut as a browser draws it. */
export function srgb(oklch: string): Rgb {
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
