import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { colorValue, over, paint, ratio, srgb } from '../../test-contrast';
import type { Rgb, ThemeMode } from '../../test-contrast';
import { BranchGraph } from './branch-graph';

/*
 | The branch graph's lines and edges carry meaning: a track's line where a
 | branch ran, a fork line where it left its parent's lane and a join line
 | where it came back, a step's end how long it ran, a live step's growing
 | edge that it still runs, a grid line where a time falls. WCAG 1.4.11 asks
 | 3:1 of each against what it is drawn on, and of a focus outline, and
 | 1.4.3 asks 4.5:1 of text. jsdom computes no colour, so the colour is read
 | from the class an element takes (its `dark:` one in dark) and the
 | theme's own tokens.
 */

const AT_LEAST = { line: 3, text: 4.5 };

/**
 * The colour name of the last class of `utility` an element takes in `mode`,
 * such as `muted-foreground/80` of `border-muted-foreground/80`: its `dark:`
 * class in dark, if it has one. Classes for a state (hover, focus) are left
 * out, unless `variant` names one. `fallback` stands in when it takes none.
 */
function nameOf(element: Element, utility: string, mode: ThemeMode, fallback?: string, variant = ''): string {
    let plain: string | null = null;
    let dark: string | null = null;

    for (const name of (element.getAttribute('class') ?? '').split(/\s+/)) {
        const match = new RegExp(`^(dark:)?${variant}${utility}-([a-z-]+(?:/\\d+)?)$`).exec(name);

        if (match && colorValue(match[2].split('/')[0], 'light') !== null) {
            if (match[1]) {
                dark = match[2];
            } else {
                plain = match[2];
            }
        }
    }

    const found = mode === 'dark' ? (dark ?? plain) : plain;

    if (found === null) {
        if (fallback === undefined) {
            throw new Error(`no ${variant}${utility}- class on ${element.outerHTML.slice(0, 160)}`);
        }

        return fallback;
    }

    return found;
}

/** A named colour laid over `under`, at its opacity. */
function laid(name: string, mode: ThemeMode, under: Rgb): Rgb {
    const { rgb, alpha } = paint(name, mode);

    return over(rgb, alpha, under);
}

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();
const node = (id: string, status: RunStatus, start?: number, end?: number, extra: Partial<RunNode> = {}): RunNode => ({
    id,
    name: id,
    status,
    start: start === undefined ? undefined : at(start),
    end: end === undefined ? undefined : at(end),
    ...extra,
});

/** Every status a step can be drawn in, a fork with a branch joined and one still live, a branch that started late, and a group. */
const run: RunNode = node('run', 'running', 0, undefined, {
    children: [
        node('done', 'done', 0, 10),
        node('fork', 'running', 10, undefined, {
            parallel: true,
            children: [
                node('failed', 'failed', 10, 20),
                node('running', 'running', 10),
                node('asks', 'needs-person', 12, undefined, { reason: 'Ship?' }),
                node('group', 'waiting', 10, undefined, { children: [node('waits', 'waiting', 10), node('next', 'not-started')] }),
            ],
        }),
        node('stopped', 'stopped', 30, 40),
        node('odd', 'paused' as RunStatus, 40, 50),
    ],
});
const NOW = T0 + 60_000;

describe.each(['light', 'dark'] as const)('BranchGraph in %s', (mode) => {
    const page = srgb(colorValue('background', mode)!);
    const onPage = (name: string) => ratio(laid(name, mode, page), page);
    /** What an item is filled with: its own colour over the page, and a step's tint over that. */
    const fillOf = (item: Element) => {
        const base = laid(nameOf(item, 'bg', mode), mode, page);
        const fill = item.querySelector('[data-part="fill"]');

        return fill === null ? base : laid(nameOf(fill, 'bg', mode), mode, base);
    };

    it('draws every line of every track at 3:1 or more, plain or strong', () => {
        const { container } = render(<BranchGraph run={run} now={NOW} selectedId="failed" />);
        const lines = [...container.querySelectorAll('[data-part$="-line"]')].filter((line) => line.getAttribute('data-part') !== 'grid-line');

        expect(new Set(lines.map((line) => line.getAttribute('data-part')))).toEqual(new Set(['track-line', 'fork-line', 'join-line']));
        expect(lines.some((line) => line.hasAttribute('data-strong'))).toBe(true);

        for (const line of lines) {
            expect(onPage(nameOf(line, 'border', mode))).toBeGreaterThanOrEqual(AT_LEAST.line);
        }
    });

    it('draws the now line, the grid, the axis and the lanes’ edges at 3:1 or more', () => {
        const { container } = render(<BranchGraph run={run} now={NOW} />);
        const lines = [
            container.querySelector('[data-part="now"]')!,
            ...container.querySelectorAll('[data-part="grid-line"]'),
            container.querySelector('[data-slot="branch-graph-axis"]')!,
            ...container.querySelectorAll('[data-part="lane"]'),
        ];

        expect(lines.length).toBeGreaterThan(4);

        for (const line of lines) {
            expect(onPage(nameOf(line, 'border', mode, 'border'))).toBeGreaterThanOrEqual(AT_LEAST.line);
        }
    });

    it('draws each step’s end, each fork’s dashed edge and each bracket at 3:1 or more against the page', () => {
        const { container } = render(<BranchGraph run={run} now={NOW} />);
        const items = [...container.querySelectorAll('[data-item-id][data-drawn="true"]')];

        expect(new Set(items.map((item) => item.getAttribute('data-kind')))).toEqual(new Set(['step', 'fork', 'group']));

        for (const item of items) {
            const edge = item.getAttribute('data-kind') === 'step' ? nameOf(item, 'border-r', mode) : nameOf(item, 'border', mode);

            expect(onPage(edge)).toBeGreaterThanOrEqual(AT_LEAST.line);
        }
    });

    it('draws each live step’s growing edge at 3:1 or more against its tint', () => {
        const { container } = render(<BranchGraph run={run} now={NOW} />);
        const edges = [...container.querySelectorAll('[data-part="growing"]')];

        expect(edges).toHaveLength(4);

        for (const edge of edges) {
            const owner = edge.closest('[data-item-id]')!;
            const tint = fillOf(owner);

            expect(ratio(laid(nameOf(edge, 'bg', mode), mode, tint), tint)).toBeGreaterThanOrEqual(AT_LEAST.line);
        }
    });

    it('writes each item’s name at 4.5:1 or more on its own fill', () => {
        const { container } = render(<BranchGraph run={run} now={NOW} />);

        for (const item of container.querySelectorAll('[data-item-id][data-drawn="true"]')) {
            const fill = fillOf(item);

            expect(ratio(laid(nameOf(item, 'text', mode), mode, fill), fill)).toBeGreaterThanOrEqual(AT_LEAST.text);
        }
    });

    it('writes its muted text at 4.5:1 or more, and the Now label on its own colour', () => {
        const { container } = render(<BranchGraph run={run} now={NOW} />);

        for (const tick of container.querySelectorAll('[data-part="tick"]')) {
            expect(onPage(nameOf(tick, 'text', mode))).toBeGreaterThanOrEqual(AT_LEAST.text);
        }

        const label = container.querySelector('[data-part="now-label"]')!;
        const fill = laid(nameOf(label, 'bg', mode), mode, page);

        expect(ratio(laid(nameOf(label, 'text', mode), mode, fill), fill)).toBeGreaterThanOrEqual(AT_LEAST.text);
    });

    it('outlines a focused item, and the one selected, at 3:1 or more against the page', () => {
        const { container } = render(<BranchGraph run={run} now={NOW} selectedId="done" onSelect={() => {}} />);
        const selected = container.querySelector('[aria-current="true"]')!;

        expect(onPage(nameOf(selected, 'outline', mode))).toBeGreaterThanOrEqual(AT_LEAST.line);

        for (const item of container.querySelectorAll('[data-item-id][data-drawn="true"]')) {
            expect(onPage(nameOf(item, 'outline', mode, undefined, 'focus-visible:'))).toBeGreaterThanOrEqual(AT_LEAST.line);
        }
    });
});
