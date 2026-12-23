import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { modeColor, over, paint, ratio } from '../../test-contrast';
import type { Rgb, ThemeMode } from '../../test-contrast';
import type { RunNode } from '../../lib/runs/types';
import { RunFleet } from './fleet';
import { projectRuns } from './fleet-fixtures';

/*
 | The fleet's text needs 4.5:1 against what it is drawn on (WCAG 1.4.3),
 | and its marks 3:1 (WCAG 1.4.11): a count's icon, which says by its colour
 | which status it counts beside its words, the chevron that says a card
 | opens, the open card's outline, the focus outline, and the open tree's
 | edge. jsdom computes no colour, so each is read from the class an element
 | takes (its `dark:` one in dark) and theme.css's tokens, through the
 | shared contrast helpers.
 */

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const MODES: ThemeMode[] = ['light', 'dark'];

/** A named colour, with any opacity, laid over `under`. */
function solid(name: string, mode: ThemeMode, under: Rgb): Rgb {
    const { rgb, alpha } = paint(name, mode);

    return over(rgb, alpha, under);
}

const page = (mode: ThemeMode) => paint('background', mode).rgb;
const card = (mode: ThemeMode) => solid('card', mode, page(mode));
/** A not-started or stopped card: `bg-muted/40` over the card. */
const mutedCard = (mode: ThemeMode) => solid('muted/40', mode, card(mode));

/** The colour `utility` (`text`, `outline`, `border`) takes on `element` in `mode`, by its classes. */
function colourOf(element: Element, utility: string, mode: ThemeMode, variant = ''): string {
    const name = modeColor([...element.classList], variant, utility, mode);

    if (name === null) {
        throw new Error(`No ${variant}${utility} colour on ${element.outerHTML.slice(0, 120)}`);
    }

    return name;
}

/** The colour of the nearest of `element` and its ancestors that sets one, as text inherits it: the page's `foreground` (theme.css's body) when none does. */
function inheritedText(element: Element, mode: ThemeMode): string {
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
        const name = modeColor([...at.classList], '', 'text', mode);

        if (name !== null) {
            return name;
        }
    }

    return 'foreground';
}

const runs: RunNode[] = [
    ...projectRuns(T0),
    { id: 'counts', name: 'Every count', caption: 'all.yml v1', status: 'running', activity: 'Busy', start: new Date(T0 - 60_000).toISOString(), cost: 0.5,
        children: [
            { id: 'a', name: 'A', status: 'running', start: new Date(T0 - 60_000).toISOString() },
            { id: 'b', name: 'B', status: 'needs-person' },
            { id: 'c', name: 'C', status: 'failed' },
        ] },
];

const cardOf = (id: string) => document.querySelector<HTMLElement>(`[data-slot="run-fleet-card"][data-run-id="${id}"]`)!;

describe('RunFleet colours', () => {
    it.each(MODES)('writes a card’s text at 4.5:1 or more, on a card and on a muted one, in %s', (mode) => {
        render(<RunFleet runs={runs} now={T0} />);

        const faults = [
            ['counts', card(mode)],
            ['translation-sync', mutedCard(mode)],
        ].flatMap(([id, background]) => {
            const shown = cardOf(id as string);
            const texts = [
                shown.querySelector('[data-part="name"]')!,
                shown.querySelector('[data-part="caption"]')!,
                shown.querySelector('[data-part="activity"]')!,
                shown.querySelector('[data-part="time"]') ?? shown.querySelector('[data-part="caption"]')!,
                ...shown.querySelectorAll('[data-count]'),
                ...shown.querySelectorAll('[data-part="usage"]'),
            ];

            return texts
                .map((element) => [element, ratio(solid(inheritedText(element, mode), mode, background as Rgb), background as Rgb)] as const)
                .filter(([, value]) => value < 4.5)
                .map(([element, value]) => `${id} ${element.getAttribute('data-part') ?? element.getAttribute('data-count')}: ${value.toFixed(2)}`);
        });

        expect(faults).toEqual([]);
    });

    it.each(MODES)('draws a count’s icon at 3:1 or more, on a card and on a muted one, in %s', (mode) => {
        render(<RunFleet runs={runs} now={T0} />);

        const icons = [...cardOf('counts').querySelectorAll('[data-count] svg')];

        expect(icons).toHaveLength(3);

        const faults = icons.flatMap((icon) =>
            [card(mode), mutedCard(mode)]
                .map((background) => ratio(solid(inheritedText(icon, mode), mode, background), background))
                .filter((value) => value < 3)
                .map((value) => `${icon.closest('[data-count]')!.getAttribute('data-count')}: ${value.toFixed(2)}`),
        );

        expect(faults).toEqual([]);
    });

    it.each(MODES)('draws the chevron that says a card opens at 3:1 or more, in %s', (mode) => {
        render(<RunFleet runs={runs} now={T0} />);

        const chevron = cardOf('counts').querySelector('svg.size-4')!;

        expect(ratio(solid(colourOf(chevron, 'text', mode), mode, card(mode)), card(mode))).toBeGreaterThanOrEqual(3);
        expect(ratio(solid(colourOf(chevron, 'text', mode), mode, mutedCard(mode)), mutedCard(mode))).toBeGreaterThanOrEqual(3);
    });

    it.each(MODES)('outlines the open card, and a focused one, at 3:1 or more against the page, in %s', (mode) => {
        render(<RunFleet runs={runs} now={T0} defaultOpenId="counts" />);

        const open = cardOf('counts');

        expect(ratio(solid(colourOf(open, 'outline', mode), mode, page(mode)), page(mode))).toBeGreaterThanOrEqual(3);
        expect(ratio(solid(colourOf(open, 'outline', mode, 'focus-visible:'), mode, page(mode)), page(mode))).toBeGreaterThanOrEqual(3);
        expect(ratio(solid(colourOf(cardOf('release-notes'), 'outline', mode, 'focus-visible:'), mode, page(mode)), page(mode))).toBeGreaterThanOrEqual(3);
    });

    it.each(MODES)('draws the open tree’s edge at 3:1 or more against the page, in %s', (mode) => {
        render(<RunFleet runs={runs} now={T0} defaultOpenId="counts" />);

        const box = screen.getByRole('region');

        expect(ratio(solid(colourOf(box, 'border', mode), mode, page(mode)), page(mode))).toBeGreaterThanOrEqual(3);
    });

    it.each(MODES)('writes the bar’s, the empty fleet’s and the budget’s own words at 4.5:1 or more on the page, in %s', (mode) => {
        const { unmount } = render(<RunFleet runs={runs} now={T0} />);
        const summary = document.querySelector('[data-slot="run-fleet-summary"]')!;
        const words = [summary.querySelector('[data-count="runs"]')!, summary.querySelector('[data-count="usage"]')!];
        const values = words.map((element) => ratio(solid(inheritedText(element, mode), mode, page(mode)), page(mode)));

        unmount();
        render(<RunFleet runs={[]} now={T0} />);
        values.push(ratio(solid(inheritedText(screen.getByText('No runs.'), mode), mode, page(mode)), page(mode)));

        expect(values.filter((value) => value < 4.5)).toEqual([]);
    });
});
