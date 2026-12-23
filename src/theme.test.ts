import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'theme.css'), 'utf8');

/** The custom properties a selector's block sets, by name. */
function block(selector: string): Record<string, string> {
    const start = css.indexOf(`${selector} {`);
    // The block ends at the brace that closes it, past any nested block such as a @keyframes.
    let depth = 0;
    let end = start;

    for (let index = css.indexOf('{', start); index < css.length; index++) {
        depth += css[index] === '{' ? 1 : css[index] === '}' ? -1 : 0;

        if (depth === 0) {
            end = index;
            break;
        }
    }

    const body = css.slice(start, end);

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

/** A colour as linear-light sRGB, clipped to the gamut as a screen draws it. */
const clipped = (value: string | number[]) => (typeof value === 'string' ? linearRgb(value).rgb : value).map((channel) => Math.min(1, Math.max(0, channel)));

/** WCAG's contrast ratio between two colours, each an `oklch()` value or linear-light sRGB. */
function contrast(first: string | number[], second: string | number[]): number {
    const luminance = (value: string | number[]) => {
        const [r, g, b] = clipped(value);

        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x);

    return (high + 0.05) / (low + 0.05);
}

/** A colour at some opacity over another, blended as a browser blends them, in gamma-encoded sRGB. */
function over(top: string, opacity: number, bottom: string): number[] {
    const encode = (channel: number) => (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055);
    const decode = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    const [upper, lower] = [clipped(top), clipped(bottom)];

    return upper.map((channel, index) => decode(opacity * encode(channel) + (1 - opacity) * encode(lower[index])));
}

/** Text drawn in the code and diff views. */
const TEXT = ['foreground', 'code-key', 'code-string', 'code-number', 'code-boolean', 'code-comment', 'code-anchor', 'code-line-number'];
/** What that text is drawn on. */
const BACKGROUNDS = ['background', 'code-highlight', 'diff-added', 'diff-added-word', 'diff-removed', 'diff-removed-word'];
/** The colours of a message's bar by its severity, and of a hidden character's marker. */
const MARKERS = ['code-marker-error', 'code-marker-warning', 'code-marker-info'];
const OWN = [...TEXT, ...BACKGROUNDS, ...MARKERS].filter((name) => name.startsWith('code-') || name.startsWith('diff-'));

/** The code and diff views' sources, whose classes name the colours they draw in. */
const SOURCES = ['components/code/code-view.tsx', 'components/code/code-tokens.tsx', 'components/diff/diff-view.tsx'].map((path) =>
    readFileSync(resolve(__dirname, path), 'utf8'),
);
/**
 * Every colour the views draw a cue in that is not text, read from their classes: focus rings and
 * outlines, gutter bars, and the borders of messages and markers. An opacity stays on the name, as in
 * `ring/50`. Classes that name no theme colour, such as `border-l-2` or `ring-inset`, are left out.
 */
const CUES = [
    ...new Set(SOURCES.flatMap((source) => [...source.matchAll(/\b(?:outline|ring|shadow|border)-([a-z][a-z0-9-]*)(\/\d+)?/g)].map((match) => match[1] + (match[2] ?? '')))),
].filter((cue) => block(':root')[cue.split('/')[0]] !== undefined);
/** Each marker's border with the tint it frames, as `border-X bg-Y/NN` sets them. */
const FRAMED = SOURCES.flatMap((source) =>
    [...source.matchAll(/\bborder-([a-z][a-z0-9-]*) bg-([a-z][a-z0-9-]*)\/(\d+)/g)].map((match) => ({ border: match[1], tint: match[2], opacity: Number(match[3]) / 100 })),
).filter(({ border }) => block(':root')[border] !== undefined);
/** Where those cues are drawn: the panel, the fold rows and every background text is drawn on. */
const SURFACES = [...BACKGROUNDS, 'muted'];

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

    it('keeps every focus ring, outline, gutter bar and marker border at 3:1 or more on every surface it is drawn on', () => {
        // At full strength: an opacity only lowers it further, and the test below refuses one.
        const low = [...new Set(CUES.map((cue) => cue.split('/')[0]))].flatMap((cue) =>
            SURFACES.filter((surface) => contrast(colours[cue], colours[surface]) < 3).map(
                (surface) => `${cue} on ${surface}: ${contrast(colours[cue], colours[surface]).toFixed(2)}`,
            ),
        );

        expect(low).toEqual([]);
    });

    it("keeps each message's bar and marker's border at 3:1 or more on the tint it frames", () => {
        const low = FRAMED.filter(({ border, tint, opacity }) => contrast(colours[border], over(colours[tint], opacity, colours.background)) < 3).map(
            ({ border, tint, opacity }) => `${border} on ${tint}/${opacity * 100}: ${contrast(colours[border], over(colours[tint], opacity, colours.background)).toFixed(2)}`,
        );

        expect(FRAMED.length).toBeGreaterThan(0);
        expect(low).toEqual([]);
    });
});

describe('the cues of the code and diff views', () => {
    it('draws every focus ring, outline, gutter bar and marker border in a solid colour', () => {
        expect(CUES.filter((cue) => cue.includes('/'))).toEqual([]);
    });

    it('draws them in the foreground, the gutter colours and the marker colours', () => {
        expect(CUES).toEqual(expect.arrayContaining(['foreground', 'code-key', 'code-line-number', ...MARKERS]));
    });
});

describe('the theme', () => {
    it('names each code and diff colour as a Tailwind colour', () => {
        const theme = block('@theme');

        expect(OWN.filter((name) => theme[`color-${name}`] !== `var(--${name})`)).toEqual([]);
    });
});
