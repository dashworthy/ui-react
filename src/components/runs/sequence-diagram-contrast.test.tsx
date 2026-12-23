import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RunSequence, RunStatus, SequenceMessage } from '../../lib/runs/types';
import { SequenceDiagram } from './sequence-diagram';

/*
 | The diagram's lines, arrowheads, crosses and frames carry meaning, and
 | WCAG 1.4.11 asks 3:1 of each against what it is drawn on; its words ask
 | 4.5:1 (1.4.3). jsdom computes no colour, so the colour is read from the
 | class an element takes and the theme's own tokens, in light and in dark,
 | as #26's run-tree-contrast.test.tsx reads them. A colour mixed from two
 | tokens (`color-mix(in oklab, …)`), should one be drawn, is mixed here the
 | same way.
 |
 | The lifelines and the participants' card borders take the library's
 | `border` token, as #26's cards do: they are guides, and each column is
 | told by its head and by the arrows' ends.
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
type Lab = [number, number, number];

function oklab(mode: Mode, token: string): Lab {
    const value = MODES[mode].get(token);

    if (value === undefined) {
        throw new Error(`theme.css has no --${token}`);
    }

    const [l, c, h] = /oklch\(([^)]+)\)/.exec(value)![1].trim().split(/\s+/).map(Number);

    return [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
}

/** An OKLab colour in sRGB, each channel from 0 to 1, clipped to the gamut. */
function srgb([l, a, b]: Lab): Rgb {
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

const over = (top: Rgb, opacity: number, under: Rgb): Rgb =>
    top.map((channel, i) => channel * opacity + under[i] * (1 - opacity)) as Rgb;

const page = (mode: Mode) => srgb(oklab(mode, 'background'));

/**
 * The colour of the last class of `utility` an element takes, at its
 * opacity: a token's (`border-muted-foreground/40`) or a mix of two
 * (`border-[color-mix(in_oklab,var(--warning)_70%,var(--foreground))]`).
 */
function utilityColour(mode: Mode, classes: Iterable<string>, utility: string): { rgb: Rgb; opacity: number; name: string } | null {
    let found: { rgb: Rgb; opacity: number; name: string } | null = null;

    for (const name of classes) {
        const token = new RegExp(`^${utility}-([a-z-]+?)(?:/(\\d+))?$`).exec(name);
        const mix = new RegExp(`^${utility}-\\[color-mix\\(in_oklab,var\\(--([\\w-]+)\\)_(\\d+)%,var\\(--([\\w-]+)\\)\\)\\]$`).exec(name);

        if (token && MODES.light.has(token[1])) {
            found = { rgb: srgb(oklab(mode, token[1])), opacity: token[2] === undefined ? 1 : Number(token[2]) / 100, name };
        } else if (mix) {
            const share = Number(mix[2]) / 100;
            const [one, other] = [oklab(mode, mix[1]), oklab(mode, mix[3])];

            found = { rgb: srgb(one.map((value, i) => value * share + other[i] * (1 - share)) as Lab), opacity: 1, name };
        }
    }

    return found;
}

/** How faint an element is drawn: the product of the `opacity-*` classes on it and its row. */
function opacityOf(element: Element): number {
    let opacity = 1;

    for (let at: Element | null = element; at && !at.hasAttribute('data-message-id'); at = at.parentElement) {
        const value = [...at.classList].map((name) => /^opacity-(\d+)$/.exec(name)?.[1]).find(Boolean);

        opacity *= value === undefined ? 1 : Number(value) / 100;
    }

    return opacity;
}

/** The lowest opacity a `motion-safe:animate-*` class takes an element to: Tailwind's pulse, or theme.css's keyframes. */
function lowestPulse(classes: Iterable<string>): number {
    const name = [...classes].map((one) => /^(?:motion-safe:)?animate-([\w-]+)$/.exec(one)?.[1]).find(Boolean);

    if (name === undefined) {
        return 1;
    }

    if (name === 'pulse') {
        return 0.5;
    }

    const animation = new RegExp(`--animate-${name}:\\s*([\\w-]+)`).exec(theme)?.[1];
    const start = theme.indexOf(`@keyframes ${animation} {`);
    const body = theme.slice(start, theme.indexOf('\n    }', start));

    return Math.min(1, ...[...body.matchAll(/opacity:\s*([\d.]+)/g)].map(([, value]) => Number(value)));
}

/** The text colour an element is drawn in: its own `text-*` class or its nearest ancestor's, else the foreground. */
function textColour(mode: Mode, element: Element): { rgb: Rgb; opacity: number; name: string } {
    for (let at: Element | null = element; at; at = at.parentElement) {
        const found = utilityColour(mode, at.classList, 'text');

        if (found) {
            return found;
        }
    }

    return { rgb: srgb(oklab(mode, 'foreground')), opacity: 1, name: 'foreground' };
}

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const STATUSES: RunStatus[] = ['done', 'running', 'needs-person', 'waiting', 'failed', 'stopped', 'not-started'];

/** Every status, as a call, a reply and a message to itself, with a detail, inside a frame. */
function everything(): RunSequence {
    const messages: SequenceMessage[] = STATUSES.flatMap((status, index) => [
        { id: `${status}-call`, from: 'a', to: 'b', label: `${status} call`, status, detail: 'Detail', at: at(index * 3), frames: [{ id: 'f', kind: 'loop', label: 'Loop' }] },
        { id: `${status}-reply`, from: 'b', to: 'a', label: `${status} reply`, kind: 'reply', status, detail: 'Detail', at: at(index * 3 + 1) },
        { id: `${status}-self`, from: 'b', to: 'b', label: `${status} self`, status, detail: 'Detail', at: at(index * 3 + 2) },
    ]);

    return {
        participants: [
            { id: 'a', name: 'A', kind: 'worker' },
            { id: 'b', name: 'B', kind: 'tool' },
        ],
        messages,
    };
}

function draw() {
    return render(<SequenceDiagram sequence={everything()} now={T0 + 60_000} onSelect={() => undefined} selectedId="done-call" />);
}

describe.each(['light', 'dark'] as const)('SequenceDiagram’s contrast in %s', (mode) => {
    it('draws every line, arrowhead, cross and frame border at 3:1 or more against the page, at the faintest of a pulse', () => {
        const { container } = draw();
        const marks = [
            ...[...container.querySelectorAll('[data-part="line"], [data-part="loop"], [data-part="frame"], [data-slot="sequence-legend"] [data-part="sample"]')].map(
                (element) => ({ element, found: utilityColour(mode, element.classList, 'border') }),
            ),
            ...[...container.querySelectorAll('[data-part="arrowhead"], [data-part="cross"]')].map((element) => ({
                element,
                found: textColour(mode, element),
            })),
        ];
        const low = marks.flatMap(({ element, found }) => {
            const what = `${element.closest('[data-message-id]')?.getAttribute('data-message-id') ?? 'legend'} ${element.getAttribute('data-part')}`;

            if (found === null) {
                return [`${what}: no colour`];
            }

            const opacity = found.opacity * opacityOf(element) * lowestPulse(element.classList);
            const ratio = contrast(over(found.rgb, opacity, page(mode)), page(mode));

            return ratio < 3 ? [`${what} ${found.name} at ${opacity}: ${ratio.toFixed(2)}:1`] : [];
        });

        expect(marks.length).toBeGreaterThan(40);
        expect([...new Set(low)]).toEqual([]);
    });

    it('writes every label, detail, time and frame tab at 4.5:1 or more, a time on a hovered row too', () => {
        const { container } = draw();
        const hovered = over(srgb(oklab(mode, 'accent')), 0.5, page(mode));
        const texts = [...container.querySelectorAll('[data-part="label"], [data-part="detail"], [data-part="time"], [data-part="frame-tab"], [data-slot="sequence-legend"] > *')];
        const low = texts.flatMap((element) => {
            const found = textColour(mode, element);
            const opacity = found.opacity * opacityOf(element);
            const tab = element.getAttribute('data-part') === 'frame-tab';
            const grounds = tab
                ? [{ where: 'tab', rgb: srgb(oklab(mode, utilityColour(mode, element.classList, 'bg')!.name.replace(/^bg-/, ''))) }]
                : [
                      { where: 'page', rgb: page(mode) },
                      ...(element.getAttribute('data-part') === 'time' ? [{ where: 'hover', rgb: hovered }] : []),
                  ];
            const what = `${element.closest('[data-message-id]')?.getAttribute('data-message-id') ?? 'legend'} ${element.getAttribute('data-part') ?? element.textContent}`;

            return grounds.flatMap(({ where, rgb }) => {
                const ratio = contrast(over(found.rgb, opacity, rgb), rgb);

                return ratio < 4.5 ? [`${what} on ${where} ${found.name} at ${opacity}: ${ratio.toFixed(2)}:1`] : [];
            });
        });

        expect(texts.length).toBeGreaterThan(40);
        expect([...new Set(low)]).toEqual([]);
    });

    it('marks the selected row and outlines a focused row at 3:1 or more', () => {
        const { container } = draw();
        const selected = container.querySelector('[data-message-id="done-call"]')!;
        const ring = utilityColour(mode, selected.classList, 'outline');
        const focusable = selected.querySelector('[data-part="select"]') ?? selected;
        const focus = [...focusable.classList].filter((name) => name.startsWith('focus-visible:')).map((name) => name.slice('focus-visible:'.length));
        const outline = utilityColour(mode, focus, 'outline');

        expect(ring?.name).toBe('outline-primary');
        expect(selected).toHaveClass('outline-solid', '[outline-width:2px]');
        expect(contrast(ring!.rgb, page(mode))).toBeGreaterThanOrEqual(3);
        expect(outline?.name).toBe('outline-foreground');
        expect(contrast(outline!.rgb, page(mode))).toBeGreaterThanOrEqual(3);
        expect(focus).toEqual(expect.arrayContaining(['outline-2', 'outline-solid']));
    });
});

/*
 | A message waiting on a person is drawn in #33's --warning-line, a warning
 | colour for a mark on the background, set in both themes, in place of a
 | colour mixed here. #32 and #33 add the same lines to theme.css.
 */
describe('SequenceDiagram’s amber', () => {
    it('draws a message waiting on a person in the --warning-line token, set in both themes', () => {
        render(<SequenceDiagram sequence={everything()} now={T0 + 60_000} />);

        const line = document.querySelector('[data-message-id="needs-person-call"] [data-part="line"]')!;
        const head = document.querySelector('[data-message-id="needs-person-call"] [data-part="arrowhead"]')!;

        expect(line).toHaveClass('border-warning-line');
        expect(head).toHaveClass('text-warning-line');
        expect(MODES.light.get('warning-line')).toMatch(/^oklch\(/);
        expect(MODES.dark.get('warning-line')).toMatch(/^oklch\(/);
        expect(theme).toContain('--color-warning-line: var(--warning-line);');
        expect(document.body.innerHTML).not.toContain('color-mix');
    });
});

