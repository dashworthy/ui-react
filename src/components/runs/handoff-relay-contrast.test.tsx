import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunHandoff, RunPart, RunRelay } from '../../lib/runs/types';
import { HandoffRelay } from './handoff-relay';

/*
 | The relay's arrows, rings and outlines carry meaning, and its text is
 | read: WCAG 1.4.11 asks 3:1 of each line against what it is drawn on, and
 | 1.4.3 asks 4.5:1 of text. jsdom computes no colour, so the colour is read
 | from the class an element takes and the theme's own tokens, in light and
 | in dark, as #26's run-tree-contrast test reads them (#30 code M1 and N3).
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

/** The token and opacity of the last class of `utility` an element takes, such as `border-muted-foreground/40`. */
function utilityColour(classes: Iterable<string>, utility: string): { token: string; opacity: number } | null {
    let found: { token: string; opacity: number } | null = null;

    for (const name of classes) {
        const match = new RegExp(`^${utility}-([a-z-]+?)(?:/(\\d+))?$`).exec(name);

        if (match && MODES.light.has(match[1])) {
            found = { token: match[1], opacity: match[2] === undefined ? 1 : Number(match[2]) / 100 };
        }
    }

    return found;
}

/** The token of a written-out value, such as `[box-shadow:inset_0_0_0_2px_var(--color-info-line)]`, which a shadow root draws. */
function writtenOutColour(classes: Iterable<string>, property: string): { token: string; opacity: number } | null {
    for (const name of classes) {
        const token = new RegExp(`^\\[${property}:.*var\\(--color-([a-z-]+)\\)`).exec(name)?.[1];

        if (token !== undefined && MODES.light.has(token)) {
            return { token, opacity: 1 };
        }
    }

    return null;
}

const ratio = (mode: Mode, found: { token: string; opacity: number }) =>
    contrast(colour(mode, found.token, found.opacity), colour(mode, 'background'));

/** Tailwind's own `animate-pulse` goes down to half opacity. */
const BUILT_IN_LOWEST: Record<string, number> = { pulse: 0.5 };

/**
 * The lowest opacity an element's `motion-safe:animate-*` class takes it
 * to: Tailwind's own, or one whose keyframes theme.css holds. 1 without one.
 */
function lowestOpacity(classes: Iterable<string>): number {
    const name = [...classes].map((one) => /^(?:motion-safe:)?animate-([\w-]+)$/.exec(one)?.[1]).find(Boolean);

    if (name === undefined) {
        return 1;
    }

    if (name in BUILT_IN_LOWEST) {
        return BUILT_IN_LOWEST[name];
    }

    const animation = new RegExp(`--animate-${name}:\\s*([\\w-]+)`).exec(theme)?.[1];
    const start = animation === undefined ? -1 : theme.indexOf(`@keyframes ${animation} {`);

    if (start < 0) {
        throw new Error(`theme.css has no keyframes for animate-${name}`);
    }

    const body = theme.slice(start, theme.indexOf('\n    }', start));
    const opacities = [...body.matchAll(/opacity:\s*([\d.]+)/g)].map(([, value]) => Number(value));

    return Math.min(1, ...opacities);
}


/**
 * What an element is drawn on: the nearest `bg-*` token of it or its
 * ancestors inside the relay, at its opacity, over the page; the page
 * itself without one.
 */
function backdrop(mode: Mode, element: Element): Rgb {
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
        const found = utilityColour(at.classList, 'bg');

        if (found !== null) {
            return colour(mode, found.token, found.opacity);
        }

        if (at.matches('[data-slot="handoff-relay"]')) {
            break;
        }
    }

    return colour(mode, 'background');
}

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();
const NOW = T0 + 470_000;

const step = (id: string, name: string, status: RunPart['status'], extra: Partial<RunPart> = {}): RunPart => ({
    id,
    name,
    status,
    ...extra,
});

const lostOne: RunHandoff = {
    id: 'h1',
    from: 'collect',
    to: 'draft',
    text: 'Grouped',
    at: at(72),
    items: [
        { label: 'changes.json', kind: 'file' },
        { label: 'screenshots.zip', kind: 'file', lost: true, reason: 'Over the limit' },
    ],
};

/** Every kind of card: done, live, not started and stopped (muted), a lost item, and a handoff naming no step. */
const relay = (handoffs: RunHandoff[] = [lostOne]): RunRelay => ({
    id: 'run',
    steps: [
        step('collect', 'Collect', 'done', { start: at(0), end: at(72), caption: 'stage', activity: 'Listed', cost: 0.12 }),
        step('draft', 'Draft', 'running', { start: at(72) }),
        step('stopped', 'Stopped', 'stopped', { start: at(80), end: at(90) }),
        step('publish', 'Publish', 'not-started'),
    ],
    handoffs: [...handoffs, { id: 'loose', from: 'elsewhere', text: 'Loose' }],
});

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe.each(['light', 'dark'] as const)('HandoffRelay’s colours in %s', (mode) => {
    it('writes every text at 4.5:1 or more against what it is drawn on', () => {
        const { container } = render(<HandoffRelay relay={relay()} now={NOW} onSelect={vi.fn()} selectedId="collect" />);
        const texts = [...container.querySelectorAll<HTMLElement>('*')].filter(
            (element) =>
                !element.closest('[data-slot="badge"]') &&
                !element.closest('[data-part="arrow"]') &&
                utilityColour(element.classList, 'text') !== null,
        );

        expect(texts.length).toBeGreaterThan(10);

        const low = texts
            .map((element) => {
                const found = utilityColour(element.classList, 'text')!;
                const value = contrast(colour(mode, found.token, found.opacity), backdrop(mode, element));

                return `${element.dataset.part ?? element.dataset.slot ?? element.tagName}: ${found.token}: ${value.toFixed(2)}`;
            })
            .filter((line) => Number(line.split(': ')[2]) < 4.5);

        expect(low).toEqual([]);
    });

    it('writes what was lost in the destructive text colour, not the fill', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const lost = [
            document.querySelector<HTMLElement>('[data-slot="handoff-relay-summary"] [data-part="lost"]')!,
            document.querySelector<HTMLElement>('[data-part="lost-reason"]')!,
        ];

        for (const element of lost) {
            expect(element).toHaveClass('text-destructive-foreground');
            expect(element.className).not.toMatch(/(^| )text-destructive( |$)/);
        }
    });

    it('draws its arrows, its lit ring and its selection ring at 3:1 or more against the page', () => {
        const { rerender } = render(<HandoffRelay relay={relay([])} now={NOW} selectedId="h1" />);

        rerender(<HandoffRelay relay={relay([lostOne])} now={NOW} selectedId="h1" />);

        const arrows = [...document.querySelectorAll<HTMLElement>('[data-part="arrow"]')];
        const card = document.querySelector<HTMLElement>('[data-slot="handoff-card"][data-lit]')!;
        const lines = [
            ...arrows.map((arrow) => [`arrow${arrow.dataset.lit ? ' lit' : ''}`, utilityColour(arrow.classList, 'text'), lowestOpacity(arrow.classList)] as const),
            ['lit ring', writtenOutColour(card.classList, 'box-shadow'), 1] as const,
            ['selection outline', utilityColour(card.classList, 'outline'), 1] as const,
        ];

        expect(arrows.some((arrow) => arrow.dataset.lit)).toBe(true);
        expect(arrows.some((arrow) => !arrow.dataset.lit)).toBe(true);

        const low = lines
            .map(([name, found, opacity]) =>
                found === null ? `${name}: no colour` : `${name}: ${ratio(mode, { token: found.token, opacity: found.opacity * opacity }).toFixed(2)}`,
            )
            .filter((line) => line.endsWith('no colour') || Number(line.split(': ')[1]) < 3);

        expect(low).toEqual([]);
    });

    it('outlines a focused title, button, card or the region at 3:1 or more, with a style to draw it in', () => {
        const files = Array.from({ length: 7 }, (_, index) => ({ label: `file-${index}.md`, kind: 'file' as const }));

        render(<HandoffRelay relay={relay([{ ...lostOne, items: files }])} now={NOW} onSelect={vi.fn()} />);
        act(() => undefined);

        const focusable = [
            screen.getByRole('button', { name: 'Collect' }),
            screen.getByRole('button', { name: 'Show 2 more files' }),
            screen.getByRole('region'),
            document.querySelector<HTMLElement>('[data-slot="handoff-relay-step"]')!.closest('li')!,
            document.querySelector<HTMLElement>('[data-slot="handoff-card"]')!.closest('li')!,
        ];
        const low = focusable
            .map((element) => {
                const classes = element.className.split(' ');
                const outline = utilityColour(
                    classes.filter((name) => name.startsWith('focus-visible:outline-')).map((name) => name.slice('focus-visible:'.length)),
                    'outline',
                );
                const styled = classes.includes('focus-visible:outline-solid');

                return outline === null || !styled
                    ? `${element.tagName}: no outline`
                    : `${element.tagName}: ${ratio(mode, outline).toFixed(2)}`;
            })
            .filter((line) => line.endsWith('no outline') || Number(line.split(': ')[1]) < 3);

        expect(low).toEqual([]);
    });
});
