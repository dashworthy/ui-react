import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { modeColor, over, paint, ratio } from '../../test-contrast';
import type { Rgb, ThemeMode } from '../../test-contrast';
import { RunInbox } from './inbox';
import { inboxRuns } from './inbox-fixtures';

/*
 | The inbox's text must stand 4.5:1 against what it is drawn on (WCAG
 | 1.4.3), and the borders and outlines that carry meaning 3:1 (1.4.11): a
 | question's box, a layout button's edge, a focused card or button. jsdom
 | computes no colour, so each colour is read from the class an element
 | takes (its `dark:` one in dark), laid over the colours of the classes
 | under it, on the page's background, from theme.css. The status badges
 | and the shared buttons (Approve, Reject, Stop, Retry) are the run views'
 | own, and checked where they are made.
 */

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

/** The colour a stack of named paints makes, from the page's background up: `card`, then `warning/10` over it. */
function layered(mode: ThemeMode, layers: readonly string[]): Rgb {
    return layers.reduce<Rgb>((under, name) => {
        const { rgb, alpha } = paint(name, mode);

        return over(rgb, alpha, under);
    }, paint('background', mode).rgb);
}

const classesOf = (element: Element) => [...element.classList];

/** The background colours an element is drawn on, from the inbox down to it. */
function backgroundsOf(element: Element, root: Element, mode: ThemeMode): string[] {
    const layers: string[] = [];

    for (let at: Element | null = element; at !== null && root.contains(at); at = at.parentElement) {
        const bg = modeColor(classesOf(at), '', 'bg', mode);

        if (bg !== null) {
            layers.unshift(bg);
        }
    }

    return layers;
}

/** An element's text colour: the nearest `text-` colour on it or over it, the page's foreground without one. */
function textOf(element: Element, root: Element, mode: ThemeMode): string {
    for (let at: Element | null = element; at !== null && root.contains(at); at = at.parentElement) {
        const text = modeColor(classesOf(at), '', 'text', mode);

        if (text !== null) {
            return text;
        }
    }

    return 'foreground';
}

/** The elements holding text of their own in `root`, but those inside a badge or a shared button, and text for screen readers only. */
function texts(root: Element): Element[] {
    return [...root.querySelectorAll('*')].filter(
        (element) =>
            [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '') &&
            element.closest('[data-slot="badge"], [data-slot="button"], .sr-only') === null,
    );
}

/** Each text in `root` under 4.5:1, as `text on layers: ratio`. */
function textFaults(root: Element, mode: ThemeMode): string[] {
    return texts(root).flatMap((element) => {
        const text = textOf(element, root, mode);
        const layers = backgroundsOf(element, root, mode);
        const { rgb, alpha } = paint(text, mode);
        const under = layered(mode, layers);
        const value = ratio(over(rgb, alpha, under), under);

        return value < 4.5 ? [`"${element.textContent!.trim().slice(0, 30)}" ${text} on ${layers.join(' + ') || 'background'}: ${value.toFixed(2)}`] : [];
    });
}

describe.each(['light', 'dark'] as const)('RunInbox’s colours in %s', (mode) => {
    const draw = () => {
        const view = render(
            <RunInbox
                runs={inboxRuns(T0)}
                now={T0}
                timeZone="UTC"
                onOpen={vi.fn()}
                onAnswer={vi.fn()}
                onSteer={vi.fn()}
                onLayoutChange={vi.fn()}
                answerError="The server is not reachable."
            />,
        );

        for (const toggle of screen.getAllByRole('button', { name: /^Last \d+ steps/ })) {
            fireEvent.click(toggle);
        }

        return view;
    };

    it('writes every text at 4.5:1 or more on what it is drawn on', () => {
        const { container } = draw();

        expect(texts(container).length).toBeGreaterThan(40);
        expect(textFaults(container, mode)).toEqual([]);
    });

    it('writes an empty column’s words at 4.5:1 or more', () => {
        const { container } = render(<RunInbox runs={[]} />);

        expect(textFaults(container, mode)).toEqual([]);
    });

    it('draws a question’s border at 3:1 or more against the card and inside it', () => {
        const { container } = draw();
        const box = container.querySelector('[data-part="question"]')!;
        const border = modeColor(classesOf(box), '', 'border', mode)!;
        const card = backgroundsOf(box.parentElement!, container, mode);
        const inside = backgroundsOf(box, container, mode);

        expect(ratio(layered(mode, [...card, border]), layered(mode, card))).toBeGreaterThanOrEqual(3);
        expect(ratio(layered(mode, [...card, border]), layered(mode, inside))).toBeGreaterThanOrEqual(3);
    });

    it('draws the layout buttons’ edges at 3:1 or more against the page', () => {
        draw();

        for (const button of within(screen.getByRole('group', { name: 'Layout' })).getAllByRole('button')) {
            const border = modeColor(classesOf(button), '', 'border', mode)!;

            expect(ratio(layered(mode, [border]), layered(mode, [])), border).toBeGreaterThanOrEqual(3);
        }
    });

    it('outlines a focused card, button or the inbox in a colour 3:1 or more against what is round it', () => {
        const { container } = draw();
        const focusable = [...container.querySelectorAll<HTMLElement>('button, [tabindex]')].filter(
            (element) => element.closest('[data-slot="button"]') === null,
        );

        expect(focusable.length).toBeGreaterThan(10);

        for (const element of focusable) {
            const outline = modeColor(classesOf(element), 'focus-visible:', 'outline', mode);
            const round = backgroundsOf(element.parentElement!, container, mode);

            expect(outline, element.outerHTML.slice(0, 80)).not.toBeNull();
            expect(ratio(layered(mode, [...round, outline!]), layered(mode, round)), element.outerHTML.slice(0, 80)).toBeGreaterThanOrEqual(3);
        }
    });
});
