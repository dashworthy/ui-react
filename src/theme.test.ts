import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'theme.css'), 'utf8');

/** The custom properties a selector's block sets, by name. */
function block(selector: string): Record<string, string> {
    const start = css.indexOf(`${selector} {`);
    const body = css.slice(start, css.indexOf('}', start));

    return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

/** The linear-light sRGB of an `oklch(L C h)` colour, and whether it is inside the sRGB gamut. */
function linearRgb(value: string): { rgb: number[]; inGamut: boolean } {
    const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);

    if (!match) {
        throw new Error(`Not an oklch() colour: ${value}`);
    }

    const [lightness, chroma, hue] = match.slice(1).map(Number);
    const a = chroma * Math.cos((hue * Math.PI) / 180);
    const b = chroma * Math.sin((hue * Math.PI) / 180);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];

    return { rgb, inGamut: rgb.every((channel) => channel >= -0.0005 && channel <= 1.0005) };
}

/** WCAG's contrast ratio between two colours. */
function contrast(first: string, second: string): number {
    const luminance = (value: string) => {
        const [r, g, b] = linearRgb(value).rgb.map((channel) => Math.min(1, Math.max(0, channel)));

        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x);

    return (high + 0.05) / (low + 0.05);
}

/** Text drawn in the code and diff views. */
const TEXT = ['foreground', 'code-key', 'code-string', 'code-number', 'code-boolean', 'code-comment', 'code-anchor', 'code-line-number'];
/** What that text is drawn on. */
const BACKGROUNDS = ['background', 'code-highlight', 'diff-added', 'diff-added-word', 'diff-removed', 'diff-removed-word'];
const OWN = [...TEXT, ...BACKGROUNDS].filter((name) => name.startsWith('code-') || name.startsWith('diff-'));

describe.each([
    ['light', ':root'],
    ['dark', '.dark'],
])('the code and diff colours, %s', (_theme, selector) => {
    const colours = block(selector);

    it('sets each one, inside the sRGB gamut', () => {
        expect(OWN.filter((name) => colours[name] === undefined)).toEqual([]);
        expect(OWN.filter((name) => !linearRgb(colours[name]).inGamut)).toEqual([]);
    });

    it('keeps every text colour at 4.5:1 or more on every background it is drawn on', () => {
        const low = TEXT.flatMap((text) =>
            BACKGROUNDS.filter((background) => contrast(colours[text], colours[background]) < 4.5).map(
                (background) => `${text} on ${background}: ${contrast(colours[text], colours[background]).toFixed(2)}`,
            ),
        );

        expect(low).toEqual([]);
    });
});

describe('the theme', () => {
    it('names each code and diff colour as a Tailwind colour', () => {
        const theme = block('@theme');

        expect(OWN.filter((name) => theme[`color-${name}`] !== `var(--${name})`)).toEqual([]);
    });
});
