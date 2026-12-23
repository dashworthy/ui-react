import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/*
 * For tests: WCAG contrast between the docs' colours, read as the browser
 * would read them, in the way docs-contrast.test.tsx reads them. A colour is
 * hex, `rgb(…)`, `oklch(L% C h)` from Tailwind's theme, or `var(--docs-…)`
 * from theme.css; a Tailwind class names one, such as `text-slate-500`,
 * `text-[#7c8aa0]`, `text-docs-ink` or `text-white/40`.
 */

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8');
const themeCss = read('../../theme.css');
const tailwindCss = read('../../../node_modules/tailwindcss/theme.css');

/** The custom properties set in a block of CSS, by name. */
function properties(css: string): Map<string, string> {
    return new Map([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

/** The custom properties theme.css sets on `:root`, in every block whose selectors include it, such as `:root, :host`. */
const root = new Map(
    [...themeCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@;]+)\{([^{}]*)\}/g)]
        .filter((block) => block[1].split(',').map((selector) => selector.trim()).includes(':root'))
        .flatMap((block) => [...properties(block[2])]),
);
const tailwind = properties(tailwindCss);

/** The docs' backgrounds, as colours this module reads. */
export const BACKGROUNDS = {
    'docs-page': 'var(--docs-page)',
    'docs-surface': 'var(--docs-surface)',
    white: '#ffffff',
    'docs-terminal': 'var(--docs-terminal)',
    'docs-terminal-bar': 'var(--docs-terminal-bar)',
} as const;

export type Background = keyof typeof BACKGROUNDS;

/** The light backgrounds a docs part may sit on. */
export const LIGHT: readonly Background[] = ['docs-page', 'docs-surface', 'white'];

/** A colour as sRGB channels from 0 to 1. */
export function srgb(value: string): number[] {
    const variable = /^var\(--([\w-]+)\)$/.exec(value);

    if (variable) {
        return srgb(root.get(variable[1]) ?? '');
    }

    const hex = /^#([0-9a-f]{6})$/i.exec(value);

    if (hex) {
        return [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16) / 255);
    }

    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);

    if (rgb) {
        return [rgb[1], rgb[2], rgb[3]].map((channel) => Number(channel) / 255);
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

/** A colour drawn at `alpha` over a background, as hex. */
export function over(colour: string, alpha: number, background: string): string {
    const top = srgb(colour);
    const bottom = srgb(background);

    return `#${top
        .map((channel, n) => Math.round((channel * alpha + (bottom[n] ?? 0) * (1 - alpha)) * 255))
        .map((channel) => channel.toString(16).padStart(2, '0'))
        .join('')}`;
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

/** The colour a Tailwind colour name stands for: `slate-500`, `[#7c8aa0]`, `docs-ink` or `white`. */
function named(name: string): string | null {
    const arbitrary = /^\[(#[0-9a-f]{6})\]$/i.exec(name);

    if (arbitrary) {
        return arbitrary[1];
    }

    if (name === 'white') {
        return '#ffffff';
    }

    if (name.startsWith('docs-') && root.has(name)) {
        return `var(--${name})`;
    }

    return tailwind.get(`color-${name}`) ?? null;
}

/** A colour class's colour, with its opacity: `text-white/40` is white at 0.4. */
export type ClassColour = { variant: string; colour: string; alpha: number };

/**
 * Each colour a class list gives with `kind` (`text`, `outline`, `stroke`…),
 * one for each variant: `text-slate-500 hover:text-docs-ink` gives slate-500
 * and, for `hover`, docs-ink. Classes that set no colour, such as
 * `text-[13px]` or `text-center`, are skipped.
 */
export function classColours(classes: string, kind: string): ClassColour[] {
    const found: ClassColour[] = [];

    for (const name of classes.split(/\s+/)) {
        const at = name.lastIndexOf(':');
        const variant = at < 0 ? '' : name.slice(0, at);
        // `!text-white` and `text-white!` are important, and as white.
        const utility = (at < 0 ? name : name.slice(at + 1)).replace(/^!|!$/g, '');

        if (!utility.startsWith(`${kind}-`)) {
            continue;
        }

        const [colourName, opacity] = utility.slice(kind.length + 1).split('/');
        const colour = named(colourName ?? '');

        if (colour !== null) {
            found.push({ variant, colour, alpha: opacity === undefined ? 1 : Number(opacity) / 100 });
        }
    }

    return found;
}

/** The text colour a class list sets, for no variant. */
export function textColour(classes: string): string {
    const colour = classColours(classes, 'text').find((each) => each.variant === '');

    if (colour === undefined) {
        throw new Error(`No text colour in: ${classes}`);
    }

    return colour.colour;
}

/** A colour on a background, as `name` sees it, for `below`. */
export type Pair = { name: string; colour: string; on: Background; alpha?: number };

/** The ratio of a pair, with its opacity drawn over its background. */
export function ratioOf({ colour, on, alpha = 1 }: Pair): number {
    const background = BACKGROUNDS[on];

    return contrast(alpha < 1 ? over(colour, alpha, background) : colour, background);
}

/** Each pair below `minimum`, as `name on background: ratio`. */
export function below(minimum: number, pairs: readonly Pair[]): string[] {
    return pairs
        .filter((pair) => ratioOf(pair) < minimum)
        .map((pair) => `${pair.name} on ${pair.on}: ${ratioOf(pair).toFixed(2)}`);
}

/**
 * The text colours of an element and everything in it, each on each of
 * `backgrounds`: from their classes (every variant but `disabled`, as WCAG
 * leaves a control that is off out) and from a `color` style. An element
 * with none draws in its parent's. `skip` leaves out an element and all it
 * holds, such as decoration hidden from screen readers.
 */
export function textPairs(
    element: Element,
    backgrounds: readonly Background[],
    { skip = () => false }: { skip?: (element: Element) => boolean } = {},
): Pair[] {
    if (skip(element)) {
        return [];
    }

    const pairs: Pair[] = [];
    const label = (element.textContent ?? '').trim().slice(0, 24) || element.tagName.toLowerCase();
    const classes = element.getAttribute('class') ?? '';
    const colours = classColours(classes, 'text').filter((colour) => !colour.variant.includes('disabled'));
    const style = element instanceof HTMLElement || element instanceof SVGElement ? element.style.color : '';

    if (style !== '') {
        colours.push({ variant: 'style', colour: style, alpha: 1 });
    }

    for (const { variant, colour, alpha } of colours) {
        for (const on of backgrounds) {
            pairs.push({ name: `${label}${variant ? ` (${variant})` : ''}`, colour, on, alpha });
        }
    }

    for (const child of element.children) {
        pairs.push(...textPairs(child, backgrounds, { skip }));
    }

    return pairs;
}

/** Whether an element is hidden from screen readers by its own aria-hidden: decoration. */
export const decoration = (element: Element) => element.getAttribute('aria-hidden') === 'true';

/** The app theme's colour names, such as `muted-foreground` and `ring`: shadcn's, which turn dark under `.dark`. */
const THEME_COLOURS = [...properties(themeCss).keys()]
    .filter((name) => name.startsWith('color-') && !name.startsWith('color-docs-'))
    .map((name) => name.slice('color-'.length));

/**
 * The classes of an element and everything in it that draw in an app theme
 * colour, such as `text-muted-foreground`, `ring-ring/50` or
 * `data-[state=active]:bg-background`, or that change under `dark:`. A docs
 * part draws in the docs colours, which stay light.
 */
export function themeTokenClasses(element: Element): string[] {
    const found = new Set<string>();

    for (const each of [element, ...element.querySelectorAll('*')]) {
        for (const name of (each.getAttribute('class') ?? '').split(/\s+/)) {
            const utility = (name.split(':').at(-1) ?? '').replace(/^!|!$/g, '').split('/')[0] ?? '';

            if (
                name.split(':').includes('dark') ||
                THEME_COLOURS.some((colour) => utility.endsWith(`-${colour}`) && !utility.endsWith(`-docs-${colour}`))
            ) {
                found.add(name);
            }
        }
    }

    return [...found].sort();
}
