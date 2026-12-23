import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { RunStatus, TimelineRow } from '../../lib/runs/types';
import { Timeline } from './timeline';
import { releaseTimeline } from './timeline-fixtures';

/*
 | A bar's edge, the now line and a focus outline carry meaning, so WCAG
 | 1.4.11 asks 3:1 of each against the page; a bar's label is text, so 1.4.3
 | asks 4.5:1 of it against the bar. jsdom computes no colour, so the colour
 | is read from the class an element takes and the theme's own tokens, in
 | light and in dark.
 */

const theme = readFileSync(resolve(__dirname, '../../theme.css'), 'utf8');

function tokens(selector: string): Map<string, string> {
    const start = theme.indexOf(`\n${selector} {`);
    const body = theme.slice(start, theme.indexOf('}', start));

    return new Map([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

/* `white` is Tailwind's own, the one colour not a token: a label on the destructive fill takes it. */
const MODES = {
    light: new Map([...tokens(':root'), ['white', 'oklch(1 0 0)']]),
    dark: new Map([...tokens(':root'), ...tokens('.dark'), ['white', 'oklch(1 0 0)']]),
};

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

type Found = { token: string; opacity: number };

/** A token's colour in a mode, at an opacity, laid over `under` (the page's background by default). */
function colour(mode: Mode, found: Found, under: Rgb = srgb(MODES[mode].get('background')!)): Rgb {
    const value = MODES[mode].get(found.token);

    if (value === undefined) {
        throw new Error(`theme.css has no --${found.token}`);
    }

    return srgb(value).map((channel, i) => channel * found.opacity + under[i] * (1 - found.opacity)) as Rgb;
}

/** The token and opacity of the last class of `utility` an element takes, such as `border-foreground/50`. */
function utilityColour(classes: Iterable<string>, utility: string): Found | null {
    let found: Found | null = null;

    for (const name of classes) {
        const match = new RegExp(`^${utility}-([a-z-]+?)(?:/(\\d+))?$`).exec(name);

        if (match && MODES.light.has(match[1])) {
            found = { token: match[1], opacity: match[2] === undefined ? 1 : Number(match[2]) / 100 };
        }
    }

    return found;
}

const onPage = (mode: Mode, found: Found) => contrast(colour(mode, found), srgb(MODES[mode].get('background')!));

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

/* A bar of each status a bar is drawn in, and one of a status the library does not know. */
const STATUSES = ['running', 'needs-person', 'waiting', 'done', 'failed', 'stopped', 'paused'] as RunStatus[];
const everyStatus: TimelineRow[] = STATUSES.map((status, i) => ({
    id: status,
    name: status,
    bars: [
        {
            id: `${status}/1`,
            name: status,
            status,
            start: at(-60 + i * 5),
            ...(status === 'running' || status === 'needs-person' || status === 'waiting' ? {} : { end: at(-30 + i * 5) }),
        },
    ],
}));

describe.each(['light', 'dark'] as const)('Timeline’s colours in %s', (mode) => {
    it('edges every bar at 3:1 or more against the page, a status it does not know as well', () => {
        render(<Timeline rows={everyStatus} now={T0} />);

        const low = STATUSES.flatMap((status) => {
            const cell = document.querySelector<HTMLElement>(`[data-bar-id="${status}/1"]`)!;
            const edge = utilityColour(cell.classList, 'border');

            if (!cell.classList.contains('border') || edge === null) {
                return [`${status}: no edge`];
            }

            const ratio = onPage(mode, edge);

            return ratio < 3 ? [`${status} ${edge.token}/${edge.opacity * 100}: ${ratio.toFixed(2)}:1`] : [];
        });

        expect(low).toEqual([]);
    });

    it('writes every bar’s label at 4.5:1 or more on its fill', () => {
        render(<Timeline rows={everyStatus} now={T0} />);

        const low = STATUSES.flatMap((status) => {
            const cell = document.querySelector<HTMLElement>(`[data-bar-id="${status}/1"]`)!;
            const fill = utilityColour(cell.classList, 'bg');
            const text = utilityColour(cell.classList, 'text');

            if (fill === null || text === null) {
                return [`${status}: no ${fill === null ? 'fill' : 'text colour'}`];
            }

            const ratio = contrast(colour(mode, text, colour(mode, fill)), colour(mode, fill));

            return ratio < 4.5 ? [`${status} ${text.token} on ${fill.token}: ${ratio.toFixed(2)}:1`] : [];
        });

        expect(low).toEqual([]);
    });

    /*
     | A live bar's growing end marks it as live, with no pulse: 3:1 or more
     | against the bar's own fill on one side and the page beyond the bar.
     */
    it('draws a live bar’s growing end at 3:1 or more against its fill and the page', () => {
        render(<Timeline rows={everyStatus} now={T0} />);

        const page = srgb(MODES[mode].get('background')!);
        const low = (['running', 'needs-person', 'waiting'] as const).flatMap((status) => {
            const cell = document.querySelector<HTMLElement>(`[data-bar-id="${status}/1"]`)!;
            const edge = cell.querySelector<HTMLElement>('[data-part="live-edge"]');
            const fill = utilityColour(cell.classList, 'bg');
            const mark = edge === null ? null : utilityColour(edge.classList, 'bg');

            if (fill === null || mark === null) {
                return [`${status}: no ${fill === null ? 'fill' : 'live edge colour'}`];
            }

            const under = colour(mode, fill);
            const drawn = colour(mode, mark, under);
            const onFill = contrast(drawn, under);
            const onThePage = contrast(drawn, page);

            return [
                onFill < 3 ? `${status} on its fill: ${onFill.toFixed(2)}:1` : null,
                onThePage < 3 ? `${status} on the page: ${onThePage.toFixed(2)}:1` : null,
            ].filter((fault): fault is string => fault !== null);
        });

        expect(low).toEqual([]);
    });

    it('draws the now line at 3:1 or more against the page', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const line = utilityColour(document.querySelector<HTMLElement>('[data-part="now-line"]')!.classList, 'bg');

        expect(line).not.toBeNull();
        expect(onPage(mode, line!)).toBeGreaterThanOrEqual(3);
    });

    /*
     | Focus and selection are each their own mark: a focused row or bar
     | takes an outline of 3:1 or more, and a selected bar keeps its ring, so
     | a selected bar with focus shows both. In Tailwind 4, outline-none sets
     | the outline's style to none, so focus gives it a style again.
     */
    it('outlines a focused row and a focused bar at 3:1 or more, apart from the selection ring', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        render(<Timeline rows={releaseTimeline(T0)} now={T0} selectedId="write/1" />);

        const items = [
            screen.getByRole('row', { name: 'Draft' }),
            screen.getByRole('gridcell', { name: /^Write/ }),
        ];
        const faults = items.flatMap((item) => {
            const classes = [...item.classList];
            /* On the item, or on a layer over it (`focus-visible:after:`). */
            const focus = classes.filter((name) => name.startsWith('focus-visible:')).map((name) => name.slice(name.lastIndexOf(':') + 1));
            const outline = utilityColour(focus, 'outline');
            const what = item.getAttribute('role');

            return [
                outline === null ? `${what}: no outline colour` : null,
                outline !== null && onPage(mode, outline) < 3 ? `${what}: ${onPage(mode, outline).toFixed(2)}:1` : null,
                !focus.includes('outline-2') ? `${what}: no outline width` : null,
                classes.includes('outline-none') && !focus.includes('outline-solid') ? `${what}: no outline style` : null,
                focus.some((name) => name.startsWith('ring')) ? `${what}: a focus ring, which hides the selection’s` : null,
            ].filter((fault): fault is string => fault !== null);
        });

        expect(faults).toEqual([]);
        expect(items[1]).toHaveClass('ring-2', 'ring-primary');
    });
});
