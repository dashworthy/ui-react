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

const ratio = (mode: Mode, found: { token: string; opacity: number }) =>
    contrast(colour(mode, found.token, found.opacity), colour(mode, 'background'));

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
                found: utilityColour(litCard.classList, 'inset-ring') ?? utilityColour(litCard.classList, 'ring'),
            },
        ];
        const low = measured
            .map(({ what, found }) => (found === null ? `${what}: no colour` : `${what} ${found.token}/${found.opacity * 100}: ${ratio(mode, found).toFixed(2)}:1`))
            .filter((line) => line.endsWith('no colour') || Number(line.split(': ')[1].split(':')[0]) < 3);

        expect([...new Set(low)]).toEqual([]);
    });

    /*
     | Focus and selection are each their own mark: a focused card takes an
     | outline of 3:1 or more, outside it, and a selected one keeps its ring,
     | so a selected card with focus shows both.
     */
    it('marks the focused card with an outline of 3:1 or more, apart from the selection ring', () => {
        render(<RunTree run={releaseRun(T0)} now={T0} selectedId="draft" />);

        const treeitem = screen.getByRole('treeitem', { name: /^Draft,/ });
        const focusClasses = [...treeitem.classList].filter((name) => name.includes(':focus-visible'));
        const outline = utilityColour(
            focusClasses.map((name) => name.slice(name.lastIndexOf(':') + 1)),
            'outline',
        );

        expect(outline).not.toBeNull();
        expect(ratio(mode, outline!)).toBeGreaterThanOrEqual(3);
        expect(focusClasses.some((name) => /:outline-(?:2|offset-2)$/.test(name))).toBe(true);
        expect(focusClasses.filter((name) => /:ring-/.test(name))).toEqual([]);
        expect(treeitem.querySelector(':scope > [data-slot="run-tree-card"]')).toHaveClass('ring-2', 'ring-primary');
    });
});
