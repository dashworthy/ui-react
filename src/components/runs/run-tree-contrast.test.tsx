import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { releaseRun } from './run-fixtures';
import { RunTree } from './run-tree';

/*
 | The tree's lines, rings and outlines carry meaning: a connector the
 | shape of the run, a lit line a handoff, an outline the focus. WCAG 1.4.11
 | asks 3:1 of each against what it is drawn on. jsdom computes no colour,
 | so the colour is read from the class an element takes and the theme's
 | own tokens, in light and in dark.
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

/** The colour of a lit card's ring: an inset box-shadow of its own, as `[box-shadow:inset_0_0_0_2px_var(--color-info-line)]`. */
function litRingColour(classes: Iterable<string>): { token: string; opacity: number } | null {
    for (const name of classes) {
        const match = /^\[box-shadow:inset_0_0_0_\d+px_var\(--color-([a-z-]+)\)\]$/.exec(name);

        if (match && MODES.light.has(match[1])) {
            return { token: match[1], opacity: 1 };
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

const node = (id: string, status: RunStatus, extra: Partial<RunNode> = {}): RunNode => ({ id, name: id, status, ...extra });

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

describe.each(['light', 'dark'] as const)('RunTree’s lines in %s', (mode) => {
    it('draws its connectors, lit lines and lit ring at 3:1 or more against the page', () => {
        const run = (handoff: RunNode['handoff']) =>
            node('run', 'running', {
                children: [
                    node('plan', 'done'),
                    node('build', 'running', { children: [node('write', 'done'), node('check', 'not-started')] }),
                    node('ship', 'running', { handoff }),
                ],
            });
        const { container, rerender } = render(<RunTree run={run(null)} now={T0} />);

        rerender(<RunTree run={run({ from: 'plan', text: 'Ready' })} now={T0} />);

        const lines = container.querySelectorAll<HTMLElement>(
            '[data-part="bus-left"], [data-part="bus-right"], [data-part="drop"], [data-part="stub"], [data-part="bus-lit"]',
        );
        const litCard = container.querySelector<HTMLElement>('[data-slot="run-tree-card"][data-lit]')!;
        const measured = [
            ...[...lines].map((line) => ({
                what: `${line.dataset.part}${line.dataset.lit !== undefined || line.dataset.part === 'bus-lit' ? ' (lit)' : ''}`,
                found: utilityColour(line.classList, 'border'),
            })),
            {
                what: 'lit card',
                found: litRingColour(litCard.classList),
            },
        ];
        const low = measured
            .map(({ what, found }) => (found === null ? `${what}: no colour` : `${what} ${found.token}/${found.opacity * 100}: ${ratio(mode, found).toFixed(2)}:1`))
            .filter((line) => line.endsWith('no colour') || Number(line.split(': ')[1].split(':')[0]) < 3);

        expect([...new Set(low)]).toEqual([]);
    });

    /*
     | A lit line pulses while it is lit. At the faintest of its pulse it
     | still stands 3:1 or more against the page.
     */
    it('keeps its lit lines at 3:1 or more at the faintest of their pulse', () => {
        const run = (handoff: RunNode['handoff']) =>
            node('run', 'running', {
                children: [node('plan', 'done'), node('build', 'running'), node('ship', 'running', { handoff })],
            });
        const { container, rerender } = render(<RunTree run={run(null)} now={T0} />);

        rerender(<RunTree run={run({ from: 'plan', text: 'Ready' })} now={T0} />);

        const lit = container.querySelectorAll<HTMLElement>('[data-part="bus-lit"], [data-part="drop"][data-lit], [data-part="stub"][data-lit]');
        const low = [...lit]
            .map((line) => {
                const found = utilityColour(line.classList, 'border')!;
                const faintest = { ...found, opacity: found.opacity * lowestOpacity(line.classList) };

                return `${line.dataset.part} at ${faintest.opacity}: ${ratio(mode, faintest).toFixed(2)}:1`;
            })
            .filter((line) => Number(line.split(': ')[1].split(':')[0]) < 3);

        expect(lit.length).toBeGreaterThan(0);
        expect(low).toEqual([]);
    });

    /*
     | A card's own buttons, its fold, its status, and Stop or Retry, take
     | the card's focus outline. In Tailwind 4, outline-none sets the
     | outline's style to none, and outline-2 then reads that style, so a
     | button that hides its outline at rest gives it a style again on
     | focus, or none is drawn.
     */
    it('outlines a focused fold, status, Stop or Retry button at 3:1 or more, with a style to draw it in', () => {
        const run = node('run', 'running', {
            children: [
                node('gate', 'needs-person', { reason: 'Ship it?' }),
                node('build', 'failed', { children: [node('write', 'failed')] }),
                node('halt', 'stopped'),
            ],
        });

        render(<RunTree run={run} now={T0} onAnswer={() => undefined} onSteer={() => undefined} />);

        const buttons = [
            ...document.querySelectorAll<HTMLElement>('[data-part="fold"], [data-part="reason"], [data-part="steer"] button'),
        ];
        const faults = buttons.flatMap((button) => {
            const classes = [...button.classList];
            const focus = classes.filter((name) => name.startsWith('focus-visible:')).map((name) => name.slice('focus-visible:'.length));
            const outline = utilityColour(focus, 'outline');
            const hidden = classes.some((name) => name === 'outline-none' || name === 'outline-hidden');
            const what = button.getAttribute('aria-label');

            return [
                outline === null ? `${what}: no outline colour` : null,
                outline !== null && ratio(mode, outline) < 3 ? `${what}: ${ratio(mode, outline).toFixed(2)}:1` : null,
                !focus.includes('outline-2') ? `${what}: no outline width` : null,
                hidden && !focus.includes('outline-solid') ? `${what}: no outline style` : null,
            ].filter((fault): fault is string => fault !== null);
        });

        /*
         | The run's and build's folds; the gate's, build's and write's
         | statuses; Stop on the run and the gate; Retry on build, write and
         | halt.
         */
        expect(buttons.length).toBe(10);
        expect(faults).toEqual([]);
    });

    /*
     | Focus and selection are each a solid outline, as a shadow root draws
     | no ring: a focused card takes one of 3:1 or more, 4px out, and a
     | selected one a primary one of 3:1 or more on its edge. While a
     | selected card has focus, the focus outline takes the selection's
     | place, and aria-selected still says it is selected.
     */
    it('marks the focused card with an outline of 3:1 or more, and the selected card with a solid outline of its own', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} selectedId="draft" />);

        const treeitem = screen.getByRole('treeitem', { name: /^Draft,/ });
        const card = treeitem.querySelector(':scope > [data-slot="run-tree-card"]')!;
        const focusClasses = [...treeitem.classList].filter((name) => name.includes(':focus-visible'));
        const outline = utilityColour(
            focusClasses.map((name) => name.slice(name.lastIndexOf(':') + 1)),
            'outline',
        );
        const selection = utilityColour(card.classList, 'outline');

        expect(outline).not.toBeNull();
        expect(ratio(mode, outline!)).toBeGreaterThanOrEqual(3);
        expect(focusClasses.some((name) => /:outline-(?:2|offset-2)$/.test(name))).toBe(true);
        expect(focusClasses.some((name) => /:outline-solid$/.test(name))).toBe(true);
        expect(focusClasses.filter((name) => /:ring-/.test(name))).toEqual([]);
        expect(card).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');
        expect(selection).not.toBeNull();
        expect(ratio(mode, selection!)).toBeGreaterThanOrEqual(3);
    });

    /* The selection's outline is on the card's edge; the focus outline is drawn 4px out from it, so the two do not read as one line. */
    it('draws the focus outline apart from the edge the selection outline is on', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} selectedId="draft" />);

        const treeitem = screen.getByRole('treeitem', { name: /^Draft,/ });
        const card = treeitem.querySelector(':scope > [data-slot="run-tree-card"]')!;
        const offset = Math.max(0, ...[...treeitem.classList].map((name) => Number(/:outline-offset-(\d+)$/.exec(name)?.[1] ?? 0)));

        expect([...card.classList].filter((name) => name.startsWith('outline-offset'))).toEqual([]);
        expect(offset).toBeGreaterThan(2);
    });
});
