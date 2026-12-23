import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunHandoff, RunPart, RunRelay } from '../../lib/runs/types';
import { inShadow } from '../../test-shadow';
import { HandoffRelay } from './handoff-relay';

/*
 | Lean review (#30 L1): a host may draw the relay inside a shadow root that
 | holds the CSS. There the page registers none of Tailwind's `@property`
 | rules, so a utility that reads a `--tw-*` variable draws nothing: a
 | border with no style, `ring-2`, `shadow-xs`, `inset-ring-2` and a
 | gradient's stops. Each is written out instead, as #26's D24 writes its
 | own: `border-solid`, an outline for the selection, `[box-shadow:…]` and
 | `[background-image:…]`. jsdom draws no CSS, so the classes are read.
 */

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();
const NOW = T0 + 470_000;

const step = (id: string, name: string, status: RunPart['status'], extra: Partial<RunPart> = {}): RunPart => ({
    id,
    name,
    status,
    ...extra,
});

const handoff: RunHandoff = { id: 'h1', from: 'collect', to: 'draft', text: 'Grouped', at: at(72) };

const relay = (handoffs: RunHandoff[] = [handoff]): RunRelay => ({
    id: 'run',
    steps: [
        step('collect', 'Collect', 'done', { start: at(0), end: at(72), visit: 2 }),
        step('draft', 'Draft', 'running', { start: at(72) }),
        step('publish', 'Publish', 'not-started'),
    ],
    handoffs,
});

const stepCard = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[data-slot="handoff-relay-step"]')].find(
        (card) => card.querySelector('[data-part="name"]')?.textContent === name,
    )!;
const handoffCard = () => document.querySelector<HTMLElement>('[data-slot="handoff-card"]')!;

/** The utilities that read a `--tw-*` variable a shadow root leaves unset. */
const UNSET = /(^| )(shadow-(?!none)[\w-]+|ring-\d|ring-\w+-?\w*|inset-ring-[\w-]+|from-[\w-]+|to-[\w-]+|via-[\w-]+|bg-gradient-[\w-]+)( |$)/;

/** The card's shadow, as #26's card writes Tailwind's shadow-xs out. */
const CARD_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';
const LIT_RING = '[box-shadow:inset_0_0_0_2px_var(--color-info-line)]';

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('HandoffRelay in a shadow root', () => {
    it('gives every card’s border and the visit badge’s a style of its own', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        expect(stepCard('Collect')).toHaveClass('border-solid');
        expect(stepCard('Draft')).toHaveClass('border-solid');
        expect(stepCard('Publish')).toHaveClass('border-dashed');
        expect(handoffCard()).toHaveClass('border-solid');
        expect(stepCard('Collect').querySelector('[data-part="visit"]')).toHaveClass('border-solid');
    });

    it('takes no utility that reads an unset variable, and writes each card’s shadow out', () => {
        render(<HandoffRelay relay={relay()} now={NOW} selectedId="collect" />);

        const cards = [...document.querySelectorAll<HTMLElement>('[data-slot="handoff-relay-step"], [data-slot="handoff-card"]')];

        expect(cards.map((card) => card.className).filter((name) => UNSET.test(name))).toEqual([]);
        expect(stepCard('Draft')).toHaveClass(CARD_SHADOW);
        expect(handoffCard()).toHaveClass(CARD_SHADOW);
        expect(stepCard('Publish')).not.toHaveClass(CARD_SHADOW);
    });

    it('marks a selected step or handoff with a 2 px outline in the primary colour, apart from the focus outline', () => {
        const { rerender } = render(<HandoffRelay relay={relay()} now={NOW} selectedId="collect" />);

        expect(stepCard('Collect')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');

        rerender(<HandoffRelay relay={relay()} now={NOW} selectedId="h1" />);

        expect(handoffCard()).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');

        // Focus, when "Show more" moves it to a card, is the list item's outline, 4 px out: it never takes the selection's place.
        const item = handoffCard().closest('li')!;

        expect(item).toHaveAttribute('data-card');
        expect(item).toHaveClass('focus-visible:outline-solid', 'focus-visible:outline-offset-4', 'focus-visible:outline-foreground');
        expect(handoffCard().className).not.toMatch(/focus-visible:outline/);
    });

    it('lights an arrival with a written-out inset ring in the line colour', () => {
        vi.useFakeTimers();

        const { rerender } = render(<HandoffRelay relay={relay([])} now={NOW} />);

        rerender(<HandoffRelay relay={relay()} now={NOW} />);

        expect(handoffCard()).toHaveAttribute('data-lit', 'true');
        expect(handoffCard()).toHaveClass(LIT_RING);
        expect(handoffCard()).not.toHaveClass(CARD_SHADOW);
    });

    it('fades the region out with a written-out gradient in the background’s colour', () => {
        const sizes = { scrollWidth: 2_000, clientWidth: 800 };

        for (const key of ['scrollWidth', 'clientWidth'] as const) {
            vi.spyOn(HTMLElement.prototype, key, 'get').mockImplementation(function (this: HTMLElement) {
                return this.getAttribute('role') === 'region' ? sizes[key] : 0;
            });
        }

        render(<HandoffRelay relay={relay()} now={NOW} />);

        const region = screen.getByRole('region', { name: 'Handoffs' });

        region.scrollLeft = 600;
        fireEvent.scroll(region);

        const fades = [...document.querySelectorAll<HTMLElement>('[data-part="more"]')];

        expect(fades.map((fade) => fade.dataset.side)).toEqual(['left', 'right']);
        expect(fades[0]).toHaveClass('[background-image:linear-gradient(to_right,var(--color-background),transparent)]');
        expect(fades[1]).toHaveClass('[background-image:linear-gradient(to_left,var(--color-background),transparent)]');
        expect(fades.map((fade) => fade.className).filter((name) => UNSET.test(name))).toEqual([]);
    });

    it('draws, selects and moves between titles inside a shadow root', () => {
        const { mount, host } = inShadow();
        const onSelect = vi.fn();

        try {
            render(<HandoffRelay relay={relay()} now={NOW} onSelect={onSelect} />, { container: mount });

            const collect = within(mount).getByRole('button', { name: 'Collect, visit 2' });

            fireEvent.click(collect);
            expect(onSelect).toHaveBeenCalledWith({ type: 'step', step: relay().steps[0] });
            expect(collect).toHaveAttribute('aria-pressed', 'true');

            act(() => collect.focus());
            fireEvent.keyDown(collect, { key: 'ArrowRight' });
            expect(host.shadowRoot!.activeElement).toBe(within(mount).getByRole('button', { name: 'Handoff from Collect to Draft' }));
        } finally {
            host.remove();
        }
    });
});
