import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RunLane, RunPart, RunStatus } from '../../lib/runs/types';
import { RunLanes } from './lanes';
import { crewLanes } from './lanes-fixtures';

/*
 | The lanes' lines, borders and edges carry meaning: a handoff line who
 | handed work to whom, a block's end how long it ran, a live edge that it
 | still runs, a grid line where a time falls. WCAG 1.4.11 asks 3:1 of each
 | against what it is drawn on, and 1.4.3 asks 4.5:1 of text. jsdom
 | computes no colour, so the colour is read from the class an element
 | takes (its `dark:` one in dark) and the theme's own tokens.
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

type Paint = { token: string; opacity: number };

/** A token's colour in a mode, at an opacity, laid over `under` (the page's background by default). */
function colour(mode: Mode, paint: Paint, under: Rgb = srgb(MODES[mode].get('background')!)): Rgb {
    const value = MODES[mode].get(paint.token);

    if (value === undefined) {
        throw new Error(`theme.css has no --${paint.token}`);
    }

    return srgb(value).map((channel, i) => channel * paint.opacity + under[i] * (1 - paint.opacity)) as Rgb;
}

/**
 * The paint of the last class of `utility` an element takes in `mode`, such
 * as `stroke-muted-foreground/60`: its `dark:` class in dark, if it has one.
 * Classes for a state (hover, focus) are left out. `fallback` stands in
 * when it takes none, as `border` alone takes `--border`.
 */
function paintOf(element: Element, utility: string, mode: Mode, fallback?: string): Paint {
    const found = findPaint(element, utility, mode);

    if (found === null) {
        if (fallback === undefined) {
            throw new Error(`no ${utility}- class on ${element.outerHTML.slice(0, 120)}`);
        }

        return { token: fallback, opacity: 1 };
    }

    return found;
}

function findPaint(element: Element, utility: string, mode: Mode): Paint | null {
    let plain: Paint | null = null;
    let dark: Paint | null = null;

    for (const name of (element.getAttribute('class') ?? '').split(/\s+/)) {
        const match = new RegExp(`^(dark:)?${utility}-([a-z-]+?)(?:/(\\d+))?$`).exec(name);

        if (match && MODES.light.has(match[2])) {
            const paint = { token: match[2], opacity: match[3] === undefined ? 1 : Number(match[3]) / 100 };

            if (match[1]) {
                dark = paint;
            } else {
                plain = paint;
            }
        }
    }

    return mode === 'dark' ? (dark ?? plain) : plain;
}

/** The lowest opacity a `motion-safe:animate-*` class takes an element to, from theme.css's keyframes; 0.5 for Tailwind's pulse. */
function lowestOpacity(element: Element): number {
    const name = (element.getAttribute('class') ?? '')
        .split(/\s+/)
        .map((one) => /^(?:motion-safe:)?animate-([\w-]+)$/.exec(one)?.[1])
        .find(Boolean);

    if (name === undefined) {
        return 1;
    }

    if (name === 'pulse') {
        return 0.5;
    }

    const animation = new RegExp(`--animate-${name}:\\s*([\\w-]+)`).exec(theme)![1];
    const start = theme.indexOf(`@keyframes ${animation} {`);
    const body = theme.slice(start, theme.indexOf('\n    }', start));

    return Math.min(1, ...[...body.matchAll(/opacity:\s*([\d.]+)/g)].map(([, value]) => Number(value)));
}

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();
const block = (id: string, status: RunStatus, start: number, end?: number, extra: Partial<RunPart> = {}): RunPart => ({
    id,
    name: id,
    status,
    start: at(start),
    end: end === undefined ? undefined : at(end),
    ...extra,
});

/** Every live status drawn growing into now, with a handoff between two lanes, lit once it arrives. */
const lanes = (lit: boolean): RunLane[] => [
    { id: 'a', name: 'a', caption: 'worker', blocks: [block('done', 'done', 0, 30), block('run', 'running', 30)] },
    {
        id: 'b',
        name: 'b',
        blocks: [
            block('wait', 'waiting', 10),
            block('ask', 'needs-person', 20, undefined, { reason: 'Ship?', handoff: lit ? { from: 'done', at: at(30) } : null }),
        ],
    },
    { id: 'c', name: 'c', blocks: [] },
];

const AT_LEAST = { line: 3, text: 4.5 };

describe.each(['light', 'dark'] as const)('RunLanes in %s', (mode) => {
    const page = srgb(MODES[mode].get('background')!);
    const ratioOn = (paint: Paint, under: Rgb = page) => contrast(colour(mode, paint, under), under);

    it('draws its handoff lines and their arrowheads at 3:1 or more, lit or not, through the pulse', () => {
        const { container, rerender } = render(<RunLanes lanes={lanes(false)} now={T0 + 60_000} />);

        rerender(<RunLanes lanes={lanes(true)} now={T0 + 60_000} />);

        const lit = container.querySelector('[data-part="handoff"][data-lit]')!;
        const litPaint = paintOf(lit, 'stroke', mode);

        expect(ratioOn({ ...litPaint, opacity: litPaint.opacity * lowestOpacity(lit) })).toBeGreaterThanOrEqual(AT_LEAST.line);

        const unlit = render(<RunLanes lanes={crewLanes(T0)} now={T0} />).container.querySelector('[data-part="handoff"]:not([data-lit])')!;

        expect(ratioOn(paintOf(unlit, 'stroke', mode))).toBeGreaterThanOrEqual(AT_LEAST.line);

        for (const head of container.querySelectorAll('marker path')) {
            expect(ratioOn(paintOf(head, 'fill', mode))).toBeGreaterThanOrEqual(AT_LEAST.line);
        }
    });

    it('draws the now line, the grid, the axis and the lanes’ edges at 3:1 or more', () => {
        const { container } = render(<RunLanes lanes={lanes(false)} now={T0 + 60_000} />);
        const lines = [
            container.querySelector('[data-part="now"]')!,
            ...container.querySelectorAll('[data-part="grid-line"]'),
            container.querySelector('[data-slot="run-lanes-axis"] [data-part="baseline"]')!,
            ...container.querySelectorAll('[data-lane-id]'),
        ];

        expect(lines.length).toBeGreaterThan(4);

        for (const line of lines) {
            expect(ratioOn(paintOf(line, 'border', mode, 'border'))).toBeGreaterThanOrEqual(AT_LEAST.line);
        }
    });

    /* code L5: a block's width is its length, so its end stands 3:1 against the track it ends on. */
    it('draws each block’s end at 3:1 or more against its track', () => {
        const { container } = render(<RunLanes lanes={lanes(false)} now={T0 + 60_000} />);

        for (const each of container.querySelectorAll('[data-block-id]:not([data-outside])')) {
            const end = findPaint(each, 'border-r', mode) ?? paintOf(each, 'border', mode, 'border');

            expect(ratioOn(end)).toBeGreaterThanOrEqual(AT_LEAST.line);
        }
    });

    /* code L2: a live block's growing edge stands 3:1 against the block's own tint. */
    it('draws each live block’s growing edge at 3:1 or more against its tint', () => {
        const { container } = render(<RunLanes lanes={lanes(false)} now={T0 + 60_000} />);
        const card = srgb(MODES[mode].get('card')!);
        const edges = [...container.querySelectorAll('[data-part="growing"]')];

        expect(edges).toHaveLength(3);

        for (const edge of edges) {
            const owner = edge.closest('[data-block-id]')!;
            const tint = colour(mode, paintOf(owner, 'bg', mode, 'card'), card);
            const paint = paintOf(edge, 'bg', mode);

            expect(contrast(colour(mode, { ...paint, opacity: paint.opacity * lowestOpacity(edge) }, tint), tint)).toBeGreaterThanOrEqual(
                AT_LEAST.line,
            );
        }
    });

    it('draws a decision’s border at 3:1 or more', () => {
        const { container } = render(<RunLanes lanes={lanes(false)} now={T0 + 60_000} onAnswer={() => {}} />);

        expect(ratioOn(paintOf(container.querySelector('[data-part="decision"]')!, 'border', mode))).toBeGreaterThanOrEqual(
            AT_LEAST.line,
        );
    });

    it('writes its muted text at 4.5:1 or more, and the Now label on its own colour', () => {
        const { container } = render(<RunLanes lanes={lanes(false)} now={T0 + 60_000} />);
        const muted = [
            ...container.querySelectorAll('[data-part="tick"]'),
            container.querySelector('[data-part="lane-caption"]')!,
            [...container.querySelectorAll('li')].find((item) => item.textContent === 'Nothing yet.')!,
        ];

        for (const text of muted) {
            expect(ratioOn(paintOf(text, 'text', mode))).toBeGreaterThanOrEqual(AT_LEAST.text);
        }

        const label = container.querySelector('[data-part="now-label"]')!;
        const fill = colour(mode, paintOf(label, 'bg', mode));

        expect(contrast(colour(mode, paintOf(label, 'text', mode), fill), fill)).toBeGreaterThanOrEqual(AT_LEAST.text);
    });
});
