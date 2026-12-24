import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clickClock } from '../../lib/runs/settled-click';
import { modeColor, over, paint, ratio } from '../../test-contrast';
import type { ThemeMode } from '../../test-contrast';
import { RunCrew } from './crew';
import { crewRun } from './crew-fixtures';

/*
 | The crew's lines, bars, edges and words carry meaning: a line the shape
 | of the crew, a lit line a handoff, a context bar how full a member's
 | context is, an outline the focus or the selection. WCAG 1.4.11 asks 3:1
 | of each against what it is drawn on, and 1.4.3 asks 4.5:1 of text. jsdom
 | computes no colour, so the colour is read from the class an element
 | takes (its `dark:` one in dark) and the theme's own tokens.
 */

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const MODES: ThemeMode[] = ['light', 'dark'];

/** `lit-pulse` takes a lit line down to 0.8 opacity at the faintest. */
const LIT_PULSE_LOWEST = 0.8;

afterEach(() => vi.restoreAllMocks());

/** The colour an element's classes give `property` in `mode`, failing when none does. */
function colourOf(element: Element, property: string, mode: ThemeMode, variant = ''): string {
    const name = modeColor([...element.classList], variant, property, mode);

    if (name === null) {
        throw new Error(`No ${variant}${property} colour on ${element.outerHTML.slice(0, 120)}`);
    }

    return name;
}

/** The contrast of colour `front`, at `alpha` and its own opacity, over `back`, which is opaque. */
function contrastOver(front: string, back: string, mode: ThemeMode, alpha = 1): number {
    const behind = paint(back, mode);
    const drawn = paint(front, mode);

    return ratio(over(drawn.rgb, drawn.alpha * alpha, behind.rgb), behind.rgb);
}

/** A colour with an opacity, such as `muted/40`, laid over `back`, as the background it makes. */
function layered(front: string, back: string, mode: ThemeMode): readonly [number, number, number] {
    const drawn = paint(front, mode);

    return over(drawn.rgb, drawn.alpha, paint(back, mode).rgb);
}

const card = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"] > [data-slot="crew-card"]`)!;

describe.each(MODES)('RunCrew’s colours in %s', (mode) => {
    it('draws the lines between cards 3:1 or more against the page, lit or not, at the faintest of a lit line’s pulse', () => {
        const first = crewRun(T0);
        const { rerender } = render(<RunCrew run={first} now={T0} />);

        rerender(
            <RunCrew
                run={{ ...first, children: first.children!.map((child) => (child.id === 'publish' ? { ...child, handoff: { id: 'new', from: 'compare', text: 'Go' } } : child)) }}
                now={T0}
            />,
        );

        const lines = [...document.querySelectorAll('[data-part="drop"], [data-part="stub"], [data-part="bus-left"], [data-part="bus-right"], [data-part="bus-lit"]')];
        const lit = lines.filter((line) => line.hasAttribute('data-lit') || line.getAttribute('data-part') === 'bus-lit');

        expect(lit.length).toBeGreaterThan(0);

        const faults = lines.flatMap((line) => {
            const colour = colourOf(line, 'border', mode);
            const value = contrastOver(colour, 'background', mode, lit.includes(line) ? LIT_PULSE_LOWEST : 1);

            return value < 3 ? [`${line.getAttribute('data-part')} ${colour}: ${value.toFixed(2)}`] : [];
        });

        expect(faults).toEqual([]);
    });

    it('draws each context bar’s fill and edge 3:1 or more against its card, ok, high and full', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        const faults = ['lead', 'research', 'compare'].flatMap((id) => {
            const meter = within(card(id)).getByRole('meter');
            const fill = meter.querySelector('[data-part="context-fill"]')!;
            const fillColour = colourOf(fill, 'bg', mode);
            const edgeColour = colourOf(meter, 'border', mode);

            return [
                [`${meter.dataset.level} fill ${fillColour}`, contrastOver(fillColour, 'card', mode)] as const,
                [`${meter.dataset.level} edge ${edgeColour}`, contrastOver(edgeColour, 'card', mode)] as const,
            ]
                .filter(([, value]) => value < 3)
                .map(([what, value]) => `${what}: ${value.toFixed(2)}`);
        });

        expect(faults).toEqual([]);
    });

    it('writes a card’s words 4.5:1 or more on the card, on a muted card, and on the tray', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        const tray = card('compare').querySelector('[data-part="tray"]')!;
        const trayBack = colourOf(tray, 'bg', mode);
        const mutedBack = layered(colourOf(card('publish'), 'bg', mode), 'background', mode);
        const words = [
            ['caption on the card', colourOf(card('compare').querySelector('[data-part="caption"]')!, 'text', mode), paint('card', mode).rgb],
            ['activity on the card', colourOf(card('compare').querySelector('[data-part="activity"]')!, 'text', mode), paint('card', mode).rgb],
            ['tokens on the card', colourOf(card('compare').querySelector('[data-part="context"] span')!, 'text', mode), paint('card', mode).rgb],
            ['caption on a muted card', colourOf(card('publish').querySelector('[data-part="caption"]')!, 'text', mode), mutedBack],
            ['handoff on the tray', colourOf(card('compare').querySelector('[data-part="handoff"] span')!, 'text', mode), paint(trayBack, mode).rgb],
            ['more on the tray', colourOf(card('research').querySelector('[data-part="tools-more"]')!, 'text', mode), paint(trayBack, mode).rgb],
            ['a tool', colourOf(card('research').querySelector('[data-part="tools"] li')!, 'text', mode), paint(colourOf(card('research').querySelector('[data-part="tools"] li')!, 'bg', mode), mode).rgb],
        ] as const;
        const faults = words
            .map(([what, colour, back]) => [what, ratio(paint(colour, mode).rgb, back)] as const)
            .filter(([, value]) => value < 4.5)
            .map(([what, value]) => `${what}: ${value.toFixed(2)}`);

        expect(faults).toEqual([]);
    });

    it('draws the focus and selection outlines and a lit card’s ring 3:1 or more against the page and the card', () => {
        const first = crewRun(T0);
        const { rerender } = render(<RunCrew run={first} now={T0} selectedId="compare" />);

        rerender(
            <RunCrew
                run={{ ...first, children: first.children!.map((child) => (child.id === 'publish' ? { ...child, handoff: { id: 'new', from: 'compare', text: 'Go' } } : child)) }}
                now={T0}
                selectedId="compare"
            />,
        );

        const focus = [...screen.getByRole('treeitem', { name: /^Compare,/ }).classList]
            .map((name) => /^\[&:focus-visible>\[data-slot=crew-card\]\]:outline-([a-z-]+)$/.exec(name)?.[1])
            .find((name) => name !== undefined && name !== 'solid')!;
        const selection = colourOf(card('compare'), 'outline', mode);
        const ring = /var\(--color-([a-z-]+)\)/.exec([...card('publish').querySelector('[data-part="lit"]')!.classList].join(' '))![1];

        expect(focus).toBe('foreground');
        expect(contrastOver(focus, 'background', mode)).toBeGreaterThanOrEqual(3);
        expect(contrastOver(selection, 'background', mode)).toBeGreaterThanOrEqual(3);
        expect(contrastOver(ring, 'card', mode)).toBeGreaterThanOrEqual(3);
    });

    it('draws the message field’s edge 3:1 or more against the dialog', () => {
        let ms = 0;

        /* The guard's clock moves on a second each time it is read, past SETTLE_MS, so the clicks here count. */
        vi.spyOn(clickClock, 'now').mockImplementation(() => (ms += 1_000));
        render(<RunCrew run={crewRun(T0)} now={T0} onSteer={vi.fn()} />);

        fireEvent.click(card('compare').querySelector('[data-part="name"]')!);
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Message' }));

        const field = within(screen.getByRole('dialog')).getByRole('textbox');

        expect(contrastOver(colourOf(field, 'border', mode), 'background', mode)).toBeGreaterThanOrEqual(3);
        expect(contrastOver(colourOf(field, 'outline', mode, 'focus-visible:'), 'background', mode)).toBeGreaterThanOrEqual(3);
    });

    /* review #38 L4: the shared dialog's Close, here in the details. */
    it('draws the details’ Close focused with an outline 3:1 or more against the dialog, at full opacity, that draws in a shadow root', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);
        fireEvent.click(card('review').querySelector('[data-part="name"]')!);

        const close = within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' });
        const classes = [...close.classList];
        const focus = modeColor(classes, 'focus-visible:', 'outline', mode) ?? modeColor(classes, 'focus:', 'ring', mode);

        expect(focus).not.toBeNull();
        expect(contrastOver(focus!, 'background', mode)).toBeGreaterThanOrEqual(3);
        // A ring reads variables a shadow root leaves unset, so it draws nothing there: an outline with a style of its own does.
        expect(classes.filter((name) => /(^|:)ring(-\d+)?$/.test(name) || /^focus(-visible)?:outline-(none|hidden)$/.test(name))).toEqual([]);
        expect(close).toHaveClass('focus-visible:outline-solid', 'focus-visible:opacity-100');
    });
});
