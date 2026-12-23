import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TimeSlice, TimeSliceKind } from '../../lib/runs/types';
import { TimeSplit } from './time-split';

/*
 | The strip's ticks carry its meaning: each part's colour, and the empty
 | ticks the room left. WCAG 1.4.11 asks 3:1 of each against the page, and
 | 1.4.3 asks 4.5:1 of text. jsdom computes no colour, so the colour is read
 | from the class an element takes and the theme's own tokens, in light and
 | in dark, as the run tree's contrast test reads them.
 */

const theme = readFileSync(resolve(__dirname, '../../theme.css'), 'utf8');

function tokens(selector: string): Map<string, string> {
    const start = theme.indexOf(`\n${selector} {`);
    const body = theme.slice(start, theme.indexOf('}', start));

    return new Map([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const MODES = { light: tokens(':root'), dark: new Map([...tokens(':root'), ...tokens('.dark')]) };

type Mode = keyof typeof MODES;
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

type Found = { token: string; opacity: number };

/** The token and opacity of the last class of `utility` an element takes, such as `bg-muted-foreground/40`. */
function utilityColour(element: Element, utility: string): Found {
    let found: Found | null = null;

    for (const name of element.classList) {
        const match = new RegExp(`^${utility}-([a-z0-9-]+?)(?:/(\\d+))?$`).exec(name);

        if (match && MODES.light.has(match[1])) {
            found = { token: match[1], opacity: match[2] === undefined ? 1 : Number(match[2]) / 100 };
        }
    }

    if (found === null) {
        throw new Error(`no ${utility} colour from theme.css in "${element.className}"`);
    }

    return found;
}

const onPage = (mode: Mode, found: Found) =>
    contrast(colour(mode, found.token, found.opacity), colour(mode, 'background'));

const MINUTE = 60_000;
const slice = (id: string, ms: number, kind?: TimeSliceKind): TimeSlice => ({ id, name: id, ms, kind });

/**
 * Every kind, a part with no kind and one of a kind the library does not
 * know, 60 short parts: 44 of them listed and too short for a tick, which
 * leaves ticks empty, and 16 summed into the "more" row.
 */
const everything = (): TimeSlice[] => [
    slice('Needs you', 30 * MINUTE, 'needs-person'),
    slice('Waiting', 20 * MINUTE, 'waiting-on-run'),
    slice('Commands', 20 * MINUTE, 'commands'),
    slice('Working', 20 * MINUTE, 'working'),
    slice('Review', 10 * MINUTE),
    slice('Idle', 10 * MINUTE, 'idle' as TimeSliceKind),
    ...Array.from({ length: 60 }, (_, index) => slice(`step-${index}`, 20_000)),
];

describe.each(['light', 'dark'] as const)('TimeSplit’s colours in %s', (mode) => {
    it('fills every tick and swatch at 3:1 or more against the page, and draws the empty ticks at 3:1 too', () => {
        const { container } = render(<TimeSplit slices={everything()} />);
        const strip = [...container.querySelectorAll<HTMLElement>('[data-slot="time-split-strip"] [data-part="tick"]')];
        const filled = strip.filter((tick) => tick.dataset.slice !== undefined || tick.dataset.more === 'true');
        const empty = strip.filter((tick) => !filled.includes(tick));
        const swatches = [...container.querySelectorAll<HTMLElement>('[data-part="swatch"]')];

        const measured = [...filled, ...empty, ...swatches].map((element) => {
            const found = utilityColour(element, 'bg');

            return { what: `${element.dataset.part} ${element.dataset.slice ?? ''} bg-${found.token}`, ratio: onPage(mode, found) };
        });

        expect(measured.filter(({ ratio }) => ratio < 3).map(({ what, ratio }) => `${what}: ${ratio.toFixed(2)}`)).toEqual(
            [],
        );
        expect(new Set(filled.map((tick) => tick.dataset.slice ?? 'more')).size).toBe(7);
        expect(empty.length).toBeGreaterThan(0);
    });

    it('writes a pointed-at row’s time at 4.5:1 or more on the row', () => {
        render(<TimeSplit slices={everything()} />);

        const row = screen.getByText('Needs you', { selector: '[data-part="name"] *' }).closest('li')!;

        fireEvent.pointerEnter(row);

        const text = utilityColour(row.querySelector('[data-part="time"]')!, 'text');
        const background = utilityColour(row, 'bg');
        const ratio = contrast(colour(mode, text.token, text.opacity), colour(mode, background.token, background.opacity));

        expect(ratio, `text-${text.token} on bg-${background.token}`).toBeGreaterThanOrEqual(4.5);
    });
});
