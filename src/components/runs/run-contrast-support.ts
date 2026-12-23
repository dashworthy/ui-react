import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/*
 | For tests: the theme's colours, read from theme.css, and WCAG contrast
 | against the page. jsdom computes no colour, so a test reads the colour
 | from the class an element takes and the theme's own tokens, in light and
 | in dark.
 */

const theme = readFileSync(resolve(__dirname, '../../theme.css'), 'utf8');

function tokens(selector: string): Map<string, string> {
    const start = theme.indexOf(`\n${selector} {`);
    const body = theme.slice(start, theme.indexOf('}', start));

    return new Map([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

export const MODES = { light: tokens(':root'), dark: new Map([...tokens(':root'), ...tokens('.dark')]) };

export type Mode = keyof typeof MODES;
type Rgb = [number, number, number];

/** An oklch() colour in sRGB, each channel from 0 to 1, clipped to the gamut. */
function srgb(value: string): Rgb {
    const [l, c, h] = /oklch\(([^)]+)\)/.exec(value)![1].trim().split(/\s+/).map(Number);
    const [a, b] = [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
    const lms = [
        (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
        (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
        (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
    ];
    const linear = [
        4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2],
        -1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2],
        -0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2],
    ];

    return linear.map((channel) => {
        const clipped = Math.min(1, Math.max(0, channel));

        return clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055;
    }) as Rgb;
}

function luminance(rgb: Rgb): number {
    const [r, g, b] = rgb.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: Rgb, other: Rgb): number {
    const [lighter, darker] = [luminance(one), luminance(other)].sort((x, y) => y - x);

    return (lighter + 0.05) / (darker + 0.05);
}

/** A token's colour in a mode, at an opacity, laid over the page's background. */
function colour(mode: Mode, token: string, opacity = 1): Rgb {
    const background = srgb(MODES[mode].get('background')!);
    const value = MODES[mode].get(token);

    if (value === undefined) {
        throw new Error(`theme.css has no --${token}`);
    }

    return srgb(value).map((channel, i) => channel * opacity + background[i] * (1 - opacity)) as Rgb;
}

export type FoundColour = { token: string; opacity: number };

/** The token and opacity of the last class of `utility` among `classes`, such as `outline-foreground` or `ring-ring/50`. */
export function utilityColour(classes: Iterable<string>, utility: string): FoundColour | null {
    let found: FoundColour | null = null;

    for (const name of classes) {
        const match = new RegExp(`^${utility}-([a-z-]+?)(?:/(\\d+))?$`).exec(name);

        if (match && MODES.light.has(match[1])) {
            found = { token: match[1], opacity: match[2] === undefined ? 1 : Number(match[2]) / 100 };
        }
    }

    return found;
}

/** The contrast of a found colour against the page, in a mode. */
export const ratio = (mode: Mode, found: FoundColour) => contrast(colour(mode, found.token, found.opacity), colour(mode, 'background'));
