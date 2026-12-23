import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Problem, ProblemTarget } from '../../lib/problems/types';
import { ProblemsList } from './problems-list';

/*
 | The contrast of the list's colours, from the theme's own tokens: each colour class on the list is
 | read back to its token in theme.css, light and dark, and measured as WCAG does.
 */
const css = readFileSync(resolve(__dirname, '../../theme.css'), 'utf8');

function block(selector: string): Record<string, string> {
    const body = new RegExp(`\\n${selector.replace('.', '\\.')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';

    return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

const themes = { light: block(':root'), dark: { ...block(':root'), ...block('.dark') } };

type Theme = keyof typeof themes;
type Rgba = [number, number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = (c: number) => Math.min(1, Math.max(0, c));

/** An `oklch(L C H / A)` token as gamma-encoded sRGB and alpha, each 0 to 1. */
function oklch(value: string): Rgba {
    const match = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/.exec(value);

    if (!match) throw new Error(`Not an oklch colour: ${value}`);

    const [L, C, H] = [Number(match[1]), Number(match[2]), (Number(match[3]) * Math.PI) / 180];
    const alpha = match[4] === undefined ? 1 : Number(match[4]) / (match[5] ? 100 : 1);
    const [a, b] = [C * Math.cos(H), C * Math.sin(H)];
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const linear = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];

    return [...linear.map((c) => toGamma(clamp(c))), alpha] as Rgba;
}

/** A Tailwind colour, `token` or `token/50`, in the theme. */
function colour(theme: Theme, spec: string): Rgba {
    const [token, opacity] = spec.split('/');
    const value = themes[theme][token];

    if (value === undefined) throw new Error(`No --${token} in the ${theme} theme`);

    const [r, g, b, a] = oklch(value);

    return [r, g, b, a * (opacity === undefined ? 1 : Number(opacity) / 100)];
}

/** `top` drawn over the opaque `bottom`, blended in sRGB as browsers do. */
const over = (top: Rgba, bottom: Rgba): Rgba => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1) as Rgba;

const luminance = ([r, g, b]: Rgba) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/** WCAG's contrast ratio of `fore` drawn on the opaque `back`, to two places. */
function contrast(fore: Rgba, back: Rgba): number {
    const [high, low] = [luminance(over(fore, back)), luminance(back)].sort((x, y) => y - x);

    return Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100;
}

const tokenIn = (theme: Theme) => (spec: string | undefined) => spec !== undefined && spec.split('/')[0] in themes[theme];

/** The colour token a class names after `prefix`, such as `focus-visible:outline-` gives `foreground`. */
function classToken(element: Element, prefix: string): string | undefined {
    return [...element.classList]
        .filter((name) => name.startsWith(prefix))
        .map((name) => name.slice(prefix.length))
        .find(tokenIn('light'));
}

const route: ProblemTarget = { id: 'stages.0.routes.0', kind: 'Route', label: 'review → ship' };
const problems: Problem[] = [
    { id: 'a', severity: 'error', message: 'No stage is named ship.', target: route, field: 'To', line: 3 },
    { id: 'b', severity: 'warning', message: 'The flow has no description.' },
];

describe('ProblemsList contrast', () => {
    describe('focus', () => {
        const focusClasses = [
            'outline-none',
            'focus-visible:outline-solid',
            'focus-visible:outline-2',
            'focus-visible:outline-offset-2',
            'focus-visible:outline-foreground',
        ];

        it('gives each button a solid outline when focused, as forced colours keep an outline and drop a ring', () => {
            render(<ProblemsList problems={problems} onSelect={vi.fn()} />);

            const buttons = screen.getAllByRole('button');

            expect(buttons).toHaveLength(2);

            for (const button of buttons) {
                expect(button).toHaveClass(...focusClasses);
                expect(button.className).not.toMatch(/ring-ring\/50/);
            }
        });

        it.each(['light', 'dark'] as const)('draws each button’s focus at 3:1 or more on the card and the page, %s', (theme) => {
            render(<ProblemsList problems={problems} onSelect={vi.fn()} />);

            for (const button of screen.getAllByRole('button')) {
                const spec = classToken(button, 'focus-visible:outline-') ?? classToken(button, 'focus-visible:ring-');

                expect(spec, `${button.textContent}: no focus colour`).toBeDefined();

                for (const back of ['card', 'background']) {
                    expect(contrast(colour(theme, spec!), colour(theme, back)), `${theme}: ${spec} on ${back}, ${button.textContent}`).toBeGreaterThanOrEqual(3);
                }
            }
        });
    });

    describe('text', () => {
        /** The element and its ancestors, nearest first. */
        const ancestry = (element: Element) => {
            const chain: Element[] = [];

            for (let node: Element | null = element; node; node = node.parentElement) chain.push(node);

            return chain;
        };

        /** The token an element's text is drawn in: at rest, or with `button` hovered (its `hover:` and its group's `group-hover:` classes). */
        function textToken(element: Element, button?: Element): string | undefined {
            for (const node of ancestry(element)) {
                const inButton = button !== undefined && button.contains(node);
                const hovered =
                    (inButton && button.classList.contains('group') ? classToken(node, 'group-hover:text-') : undefined) ??
                    (node === button ? classToken(node, 'hover:text-') : undefined);

                if (hovered) return hovered;

                const rest = classToken(node, 'text-');

                if (rest) return rest;
            }

            return undefined;
        }

        const restingBackground = (element: Element) => ancestry(element).map((node) => classToken(node, 'bg-')).find(Boolean);

        it.each(['light', 'dark'] as const)('draws each text at 4.5:1 or more on its background, at rest and on a hovered button, %s', (theme) => {
            const filler: Problem[] = Array.from({ length: 499 }, (_, index) => ({ severity: 'error', message: `Filler ${index}.`, target: route }));
            const { container } = render(<ProblemsList problems={[...problems, ...filler]} onSelect={vi.fn()} />);
            const texts = [...container.querySelectorAll('*')].filter(
                (element) =>
                    [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '') &&
                    !element.closest('.sr-only, [data-slot="badge"]'),
            );
            const checked = new Set<string>();

            expect(screen.getByText('line 3')).toBeInTheDocument();

            for (const element of texts) {
                const button = element.closest('button') ?? undefined;
                const states = [{ state: 'at rest', fore: textToken(element), back: restingBackground(element) }];

                if (button) states.push({ state: 'hovered', fore: textToken(element, button), back: classToken(button, 'hover:bg-') ?? restingBackground(element) });

                for (const { state, fore, back } of states) {
                    const what = `${theme}: "${element.textContent}" ${state}, ${fore} on ${back}`;

                    expect(fore, `${what}: no text colour`).toBeDefined();
                    expect(back, `${what}: no background`).toBeDefined();
                    expect(contrast(colour(theme, fore!), colour(theme, back!)), what).toBeGreaterThanOrEqual(4.5);
                    checked.add(`${fore} on ${back}`);
                }
            }

            expect([...checked]).toEqual(expect.arrayContaining(['muted-foreground on card', 'card-foreground on accent']));
        });
    });
});
