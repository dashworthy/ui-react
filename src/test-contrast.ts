import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * WCAG contrast for tests, read from the real theme: `src/theme.css` for the
 * theme's colours in light (`:root`) and dark (`.dark`), and Tailwind's own
 * palette for colours such as `red-400`. Colours are oklch, as both files give them.
 */

export type ThemeMode = 'light' | 'dark';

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
const palette = properties(readFileSync(resolve(root, 'node_modules/tailwindcss/theme.css'), 'utf8'), '@theme default');

/** The oklch value behind a colour utility's name, such as `muted-foreground` or `red-400`; null for a name that is no colour. */
export function colorValue(name: string, mode: ThemeMode): string | null {
    return modes[mode].get(name) ?? palette.get(`color-${name}`) ?? null;
}

/** Relative luminance (WCAG 2) of an `oklch(L C h)` colour, clipped to sRGB as a browser draws it. */
export function luminance(oklch: string): number {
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

    const clip = (value: number) => Math.min(1, Math.max(0, value));
    const red = clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
    const green = clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
    const blue = clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);

    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The contrast ratio of two named colours in a theme mode, such as `primary` on `background`. */
export function contrast(name: string, against: string, mode: ThemeMode): number {
    const front = colorValue(name, mode);
    const back = colorValue(against, mode);

    if (front === null || back === null) {
        throw new Error(`No colour named ${front === null ? name : against} in ${mode}.`);
    }

    const [lighter, darker] = [luminance(front), luminance(back)].sort((x, y) => y - x);

    return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The colour a utility sets for one state, from an element's classes: the
 * `x` of `${variant}${property}-x` (`border-muted-foreground`,
 * `focus-visible:outline-primary`), or null when no class sets one. Throws
 * when more than one does, or when one is translucent, which this check cannot weigh.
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

    if (names[0]?.includes('/')) {
        throw new Error(`A translucent ${prefix} colour: ${names[0]}`);
    }

    return names[0] ?? null;
}
