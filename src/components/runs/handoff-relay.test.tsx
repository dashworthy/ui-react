import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatClockTime } from '../../lib/runs/format';
import { clickClock, SETTLE_MS } from '../../lib/runs/settled-click';
import type { RunHandoff, RunHandoffItemKind, RunPart, RunRelay, RunStatus } from '../../lib/runs/types';
import { HandoffRelay, TELL_MS } from './handoff-relay';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

/*
 | A pointer's click on Stop, Retry, Approve or Reject counts only half a
 | second after the button appeared (#26's settled-click guard). The
 | guard's clock moves on a second each time it is read, so the clicks here
 | count, as #26's run-tree tests have it; a test of the guard sets it
 | itself.
 */
beforeEach(() => {
    let ms = 0;

    vi.spyOn(clickClock, 'now').mockImplementation(() => (ms += 1_000));
});
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const step = (id: string, name: string, status: RunStatus, extra: Partial<RunPart> = {}): RunPart => ({
    id,
    name,
    status,
    ...extra,
});

const toDraft: RunHandoff = {
    id: 'h1',
    from: 'collect',
    to: 'draft',
    text: '23 changes, grouped by area',
    at: at(72),
    items: [
        { label: 'changes.json', kind: 'file' },
        { label: 'Group by area', kind: 'decision' },
        { label: 'areas.md', kind: 'file' },
        { label: '23 merged changes', kind: 'fact' },
        { label: 'screenshots.zip', kind: 'file', lost: true, reason: 'Over the 10 MB limit' },
    ],
};

const toEdit: RunHandoff = {
    id: 'h2',
    from: 'draft',
    to: 'edit',
    text: 'A first draft',
    at: at(410),
    items: [{ label: 'Keep it under a page', kind: 'note' }],
};

/** Collect and Draft done, Edit running since 410s, Publish not started, at 470s. */
const relay = (extra: Partial<RunRelay> = {}): RunRelay => ({
    id: 'run-81',
    steps: [
        step('collect', 'Collect', 'done', { start: at(0), end: at(72) }),
        step('draft', 'Draft', 'done', { start: at(72), end: at(410) }),
        step('edit', 'Edit', 'running', { start: at(410), activity: 'Tightening the intro' }),
        step('publish', 'Publish', 'not-started'),
    ],
    handoffs: [toDraft, toEdit],
    ...extra,
});

const NOW = T0 + 470_000;

/** The step card named `name`. */
const stepCard = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[data-slot="handoff-relay-step"]')].find((card) => within(card).queryByText(name, { selector: '[data-part="name"], [data-part="name"] *' }))!;

const summary = () => document.querySelector<HTMLElement>('[data-slot="handoff-relay-summary"]')!;
const announcer = () => document.querySelector<HTMLElement>('[data-slot="handoff-relay-announcer"]')!;

/** What a screen reader is told once the second that gathers arrivals has gone (with fake timers). */
const told = () => {
    act(() => vi.advanceTimersByTime(TELL_MS));

    return announcer().textContent;
};

/** The listed item whose label is `label`. */
const item = (label: string) => screen.getByText(label).closest<HTMLElement>('[data-part="item"]')!;

/** The handoff card whose accessible heading is `text`. */
const handoffCard = (text: string) => screen.getByText(text).closest<HTMLElement>('[data-slot="handoff-card"]')!;

/** The steps and handoffs in the order they are drawn and read. */
const readingOrder = () =>
    [...document.querySelectorAll<HTMLElement>('[data-slot="handoff-relay-step"], [data-slot="handoff-card"]')].map(
        (element) =>
            element.dataset.slot === 'handoff-card'
                ? element.querySelector('[data-part="heading"] .sr-only')!.textContent
                : element.querySelector('[data-part="name"]')!.textContent,
    );

describe('HandoffRelay layout', () => {
    it('draws each step in order, numbered, with each handoff between the step that gave it and the next', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        expect(readingOrder()).toEqual([
            'Collect',
            'Handoff from Collect to Draft',
            'Draft',
            'Handoff from Draft to Edit',
            'Edit',
            'Publish',
        ]);
        expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();
        expect(screen.getByText('Step 4 of 4')).toBeInTheDocument();
    });

    it('reads as one list, with the empty gap between two steps left out', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const list = within(screen.getByRole('region', { name: 'Handoffs' })).getAllByRole('list')[0];
        const items = within(list)
            .getAllByRole('listitem')
            .filter((item) => item.parentElement === list);

        // Four steps and the two gaps that hold a handoff; the gap between Edit and Publish holds none.
        expect(items).toHaveLength(6);
    });

    it('names the step each handoff came from and went to, in words and on its face', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const card = handoffCard('Handoff from Collect to Draft');
        const face = card.querySelector<HTMLElement>('[data-part="heading"] [aria-hidden="true"]')!;

        expect(face).toHaveTextContent('Collect');
        expect(face).toHaveTextContent('Draft');
    });

    it('names only the end it knows of a handoff from outside the relay or not yet taken', () => {
        render(
            <HandoffRelay
                relay={relay({ handoffs: [{ to: 'collect', text: 'The ask' }, { from: 'edit', text: 'Ready' }] })}
                now={NOW}
            />,
        );

        expect(readingOrder()).toEqual(['Handoff to Collect', 'Collect', 'Draft', 'Edit', 'Handoff from Edit', 'Publish']);
    });

    it('calls a handoff naming no step of the relay a handoff', () => {
        render(<HandoffRelay relay={relay({ handoffs: [{ text: 'Loose' }] })} now={NOW} />);

        expect(readingOrder().at(-1)).toBe('Handoff');
    });

    it('shows what a handoff said and when, in the zone given', () => {
        render(<HandoffRelay relay={relay()} now={NOW} timeZone="UTC" />);

        const card = handoffCard('Handoff from Collect to Draft');

        expect(card).toHaveTextContent('23 changes, grouped by area');
        expect(within(card).getByText(formatClockTime(T0 + 72_000, 'UTC'))).toBeInTheDocument();
    });

    /* A long message or item wraps inside the card rather than widening it. */
    it('wraps long text inside the card', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const text = within(handoffCard('Handoff from Collect to Draft'))
            .getByText('23 changes, grouped by area')
            .closest('[data-part="text"]')!;

        expect(text.className).toContain('whitespace-pre-wrap');
        expect(text.className).toContain('[overflow-wrap:anywhere]');
    });

    /* A card's face keeps each step's name to a line; the full names are in its words and its tooltip. */
    it('keeps the names on a handoff’s face to a line each, the full names in its tooltip', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const face = handoffCard('Handoff from Collect to Draft').querySelector<HTMLElement>(
            '[data-part="heading"] [aria-hidden="true"]',
        )!;

        expect(face).toHaveAttribute('title', '\u2068Collect\u2069 → \u2068Draft\u2069');
        expect([...face.querySelectorAll('[data-part="end"]')].map((end) => end.className)).toEqual([
            expect.stringContaining('truncate'),
            expect.stringContaining('truncate'),
        ]);
    });

    it('counts the steps, the handoffs, the items passed on and those lost', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        expect(summary()).toHaveTextContent('4 steps · 2 handoffs · 6 items passed on · 1 lost');
    });

    it('counts no loss when nothing was lost', () => {
        render(<HandoffRelay relay={relay({ handoffs: [toEdit] })} now={NOW} />);

        expect(summary()).toHaveTextContent(/^4 steps · 1 handoff · 1 item passed on$/);
    });

    it('says when there are no steps yet', () => {
        render(<HandoffRelay relay={{ steps: [], handoffs: [] }} now={NOW} />);

        expect(screen.getByText('No steps yet.')).toBeInTheDocument();
    });

    /*
     | A wide relay keeps its cards side by side and scrolls sideways in its
     | own region, which a keyboard can reach to scroll it.
     */
    it('scrolls in its own region, which the keyboard reaches', () => {
        render(<HandoffRelay relay={relay()} now={NOW} label="Release handoffs" />);

        const region = screen.getByRole('region', { name: 'Release handoffs' });

        expect(region).toHaveAttribute('tabindex', '0');
        expect(region.className).toContain('overflow-x-auto');
        // Positioned, so the screen-reader text in its cards (absolutely placed) scrolls with them and cannot widen the page.
        expect(region.className).toMatch(/(^| )relative( |$)/);
    });

    /*
     | A relay wider than its region fades out at the side there is more on,
     | so a person sees there is more to scroll to, on a screen whose
     | scrollbars hide too.
     */
    it('fades out at each side there is more to scroll to', () => {
        const sizes = { scrollWidth: 2_000, clientWidth: 800 };
        const spies = (['scrollWidth', 'clientWidth'] as const).map((key) =>
            vi.spyOn(HTMLElement.prototype, key, 'get').mockImplementation(function (this: HTMLElement) {
                return this.getAttribute('role') === 'region' ? sizes[key] : 0;
            }),
        );

        try {
            render(<HandoffRelay relay={relay()} now={NOW} />);

            const region = screen.getByRole('region', { name: 'Handoffs' });
            const fades = () =>
                [...document.querySelectorAll<HTMLElement>('[data-part="more"]')].map((fade) => fade.dataset.side);

            expect(fades()).toEqual(['right']);

            region.scrollLeft = 600;
            fireEvent.scroll(region);
            expect(fades()).toEqual(['left', 'right']);

            region.scrollLeft = 1_200;
            fireEvent.scroll(region);
            expect(fades()).toEqual(['left']);
        } finally {
            spies.forEach((spy) => spy.mockRestore());
        }
    });

    it('shows no fade when the relay fits', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        expect(document.querySelector('[data-part="more"]')).toBeNull();
    });
});

describe('HandoffRelay items', () => {
    it('lists what a handoff passed on by kind, files first, each kind counted', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const card = handoffCard('Handoff from Collect to Draft');
        const groups = [...card.querySelectorAll<HTMLElement>('[data-part="items"]')];

        expect(groups.map((group) => group.dataset.kind)).toEqual(['file', 'fact', 'decision']);
        expect(within(groups[0]).getByText('3 files')).toBeInTheDocument();
        expect(within(groups[1]).getByText('1 fact')).toBeInTheDocument();
        expect(within(groups[0]).getAllByRole('listitem').map((entry) => entry.querySelector('[data-part="label"]')!.textContent)).toEqual([
            'changes.json',
            'areas.md',
            'screenshots.zip',
        ]);
    });

    it('lists items that name no kind last, as other items', () => {
        render(
            <HandoffRelay
                relay={relay({ handoffs: [{ from: 'collect', to: 'draft', items: [{ label: 'x' }, { label: 'y', kind: 'note' }] }] })}
                now={NOW}
            />,
        );

        const groups = [...document.querySelectorAll<HTMLElement>('[data-part="items"]')];

        expect(groups.map((group) => group.dataset.kind)).toEqual(['note', 'other']);
        expect(within(groups[1]).getByText('1 other item')).toBeInTheDocument();
    });

    it('lists an item of a kind it does not know as an other item', () => {
        render(
            <HandoffRelay
                relay={relay({ handoffs: [{ ...toEdit, items: [{ label: 'diagram.png', kind: 'image' as RunHandoffItemKind }] }] })}
                now={NOW}
            />,
        );

        const group = item('diagram.png').closest('[data-part="items"]')!;

        expect(group).toHaveAttribute('data-kind', 'other');
        expect(group).toHaveTextContent('1 other item');
    });

    it('strikes a lost item through and says it was lost, and why', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const lost = item('screenshots.zip');

        expect(lost).toHaveAttribute('data-lost', 'true');
        expect(within(lost).getByText('screenshots.zip').closest('[data-part="label"]')!.className).toContain('line-through');
        expect(lost).toHaveTextContent('Lost: Over the 10 MB limit');
        expect(within(handoffCard('Handoff from Collect to Draft')).getByText('1 lost')).toBeInTheDocument();
    });

    it('says an item was lost when it gives no reason', () => {
        render(
            <HandoffRelay
                relay={relay({ handoffs: [{ from: 'collect', to: 'draft', items: [{ label: 'x', kind: 'file', lost: true }] }] })}
                now={NOW}
            />,
        );

        expect(item('x')).toHaveTextContent(/^xLost$/);
    });

    it('strikes nothing through when nothing was lost', () => {
        render(<HandoffRelay relay={relay({ handoffs: [toEdit] })} now={NOW} />);

        expect(document.querySelector('.line-through')).toBeNull();
        expect(document.querySelector('[data-lost]')).toBeNull();
        expect(screen.queryByText(/lost/)).toBeNull();
    });

    it('shows the first five of a kind and the rest on request', async () => {
        const files = Array.from({ length: 7 }, (_, index) => ({ label: `file-${index + 1}`, kind: 'file' as const }));

        render(<HandoffRelay relay={relay({ handoffs: [{ from: 'collect', to: 'draft', items: files }] })} now={NOW} />);

        const group = document.querySelector<HTMLElement>('[data-kind="file"]')!;

        expect(within(group).getAllByRole('listitem')).toHaveLength(5);

        await userEvent.click(within(group).getByRole('button', { name: 'Show 2 more files' }));

        expect(within(group).getAllByRole('listitem')).toHaveLength(7);
        expect(within(group).queryByRole('button')).toBeNull();
    });
});

describe('HandoffRelay steps', () => {
    it('shows each step’s status and time, a live one’s running to now', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        expect(stepCard('Collect')).toHaveTextContent('Done');
        expect(stepCard('Collect')).toHaveTextContent('1m 12s');
        expect(stepCard('Edit')).toHaveTextContent('Running');
        expect(stepCard('Edit')).toHaveTextContent('1m 00s');
        expect(stepCard('Edit')).toHaveTextContent('Tightening the intro');
        expect(stepCard('Publish')).toHaveTextContent('Not started');
    });

    it('ticks a live step’s time on the viewer’s clock', () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);

        try {
            render(<HandoffRelay relay={relay()} />);

            expect(stepCard('Edit')).toHaveTextContent('1m 00s');

            act(() => vi.advanceTimersByTime(5_000));
            expect(stepCard('Edit')).toHaveTextContent('1m 05s');
        } finally {
            vi.useRealTimers();
        }
    });

    it('dates a step’s start and end in its time’s title when they fall on different days', () => {
        render(
            <HandoffRelay
                relay={relay({
                    steps: [step('collect', 'Collect', 'done', { start: '2026-12-21T23:00:00Z', end: '2026-12-22T01:00:00Z' })],
                    handoffs: [],
                })}
                now={NOW}
                timeZone="UTC"
            />,
        );

        expect(stepCard('Collect').querySelector('[data-part="time"]')).toHaveAttribute(
            'title',
            'From Dec 21, 11:00:00 PM to Dec 22, 1:00:00 AM',
        );
    });

    /* A newer server's status, or a host's typo: drawn plainly, by its own name, as the run tree draws one. */
    it('draws a step in a status it does not know plainly, by the status’s own name', () => {
        render(
            <HandoffRelay
                relay={relay({ steps: [step('collect', 'Collect', 'paused' as RunStatus, { start: at(0) })], handoffs: [] })}
                now={NOW}
            />,
        );

        const card = stepCard('Collect');

        expect(within(card).getByText('paused').closest('[data-status]')).toHaveAttribute('data-status', 'paused');
        expect(card.className).toContain('border-l-border');
        // Neither live nor ended, its time neither runs nor stops.
        expect(card.querySelector('[data-part="time"]')).toBeNull();
    });

    it('draws a step not started muted', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        expect(stepCard('Publish').className).toContain('border-dashed');
        expect(stepCard('Edit').className).not.toContain('border-dashed');
    });

    it('badges a second visit or attempt', () => {
        render(
            <HandoffRelay
                relay={relay({
                    steps: [step('edit-2', 'Edit', 'done', { visit: 2 }), step('check', 'Check', 'done', { attempt: 3 })],
                    handoffs: [],
                })}
                now={NOW}
            />,
        );

        expect(stepCard('Edit')).toHaveTextContent('Visit 2');
        expect(stepCard('Check')).toHaveTextContent('Attempt 3');
    });

    it('shows a step’s cost and tokens when it has them, and nothing that is not a number', () => {
        render(
            <HandoffRelay
                relay={relay({
                    steps: [
                        step('a', 'Search', 'done', { cost: 0.31, tokens: 52_000 }),
                        step('b', 'Compare', 'done', { cost: Number.NaN, tokens: Number.POSITIVE_INFINITY }),
                    ],
                    handoffs: [],
                })}
                now={NOW}
            />,
        );

        expect(stepCard('Search')).toHaveTextContent('$0.31 · 52k tokens');
        expect(stepCard('Compare').querySelector('[data-part="usage"]')).toBeNull();
    });
});

describe('HandoffRelay selection', () => {
    it('selects a step or a handoff by a click on its card', async () => {
        const onSelect = vi.fn();

        render(<HandoffRelay relay={relay()} now={NOW} onSelect={onSelect} />);

        await userEvent.click(stepCard('Draft'));
        await userEvent.click(handoffCard('Handoff from Draft to Edit'));

        expect(onSelect.mock.calls).toEqual([
            [{ type: 'step', step: relay().steps[1] }],
            [{ type: 'handoff', handoff: toEdit }],
        ]);
    });

    it('selects with Enter or Space on a card’s title, and marks it pressed', async () => {
        const onSelect = vi.fn();

        render(<HandoffRelay relay={relay()} now={NOW} onSelect={onSelect} />);

        screen.getByRole('button', { name: 'Collect' }).focus();
        await userEvent.keyboard('{Enter}');
        screen.getByRole('button', { name: 'Handoff from Collect to Draft' }).focus();
        await userEvent.keyboard(' ');

        expect(onSelect).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('button', { name: 'Handoff from Collect to Draft' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Collect' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('does not select a card when one of its own buttons is clicked', async () => {
        const onSelect = vi.fn();
        const files = Array.from({ length: 6 }, (_, index) => ({ label: `f${index}`, kind: 'file' as const }));

        render(
            <HandoffRelay relay={relay({ handoffs: [{ from: 'collect', to: 'draft', items: files }] })} now={NOW} onSelect={onSelect} />,
        );

        await userEvent.click(screen.getByRole('button', { name: 'Show 1 more file' }));

        expect(onSelect).not.toHaveBeenCalled();
    });

    it('marks the step or handoff the app names, with or without onSelect', () => {
        const { rerender } = render(<HandoffRelay relay={relay()} now={NOW} selectedId="draft" />);

        expect(stepCard('Draft').closest('li')).toHaveAttribute('aria-current', 'true');
        expect(stepCard('Draft')).toHaveAttribute('data-selected', 'true');
        expect(screen.queryByRole('button', { name: 'Draft' })).toBeNull();

        rerender(<HandoffRelay relay={relay()} now={NOW} selectedId="h2" />);

        expect(handoffCard('Handoff from Draft to Edit')).toHaveAttribute('data-selected', 'true');
        expect(handoffCard('Handoff from Draft to Edit').closest('li')).toHaveAttribute('aria-current', 'true');
        expect(stepCard('Draft').closest('li')).not.toHaveAttribute('aria-current');
    });

    /* A handoff whose id is null has none: the app's null, nothing selected, is not its id. */
    it('marks no handoff with no id when the app selects nothing', () => {
        const { from, to, text, at: given } = toEdit;

        render(<HandoffRelay relay={relay({ handoffs: [toDraft, { from, to, text, at: given, id: null }] })} now={NOW} selectedId={null} />);

        expect(handoffCard('Handoff from Draft to Edit')).not.toHaveAttribute('data-selected');
        expect(handoffCard('Handoff from Draft to Edit').closest('li')).not.toHaveAttribute('aria-current');
    });

    it('keeps to the selection the app holds over the last card clicked', async () => {
        const onSelect = vi.fn();

        render(<HandoffRelay relay={relay()} now={NOW} onSelect={onSelect} selectedId="draft" />);

        await userEvent.click(stepCard('Collect'));

        expect(onSelect).toHaveBeenCalledOnce();
        expect(screen.getByRole('button', { name: 'Draft' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Collect' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('makes nothing selectable without onSelect or selectedId', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        expect(screen.queryAllByRole('button')).toEqual([]);
        expect(document.querySelector('[aria-current]')).toBeNull();
    });

    it('moves between the cards’ titles with the arrow keys, and to the ends with Home and End', async () => {
        render(<HandoffRelay relay={relay()} now={NOW} onSelect={vi.fn()} />);

        screen.getByRole('button', { name: 'Collect' }).focus();
        await userEvent.keyboard('{ArrowRight}');
        expect(screen.getByRole('button', { name: 'Handoff from Collect to Draft' })).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}{ArrowDown}');
        expect(screen.getByRole('button', { name: 'Handoff from Draft to Edit' })).toHaveFocus();

        await userEvent.keyboard('{ArrowLeft}{ArrowUp}');
        expect(screen.getByRole('button', { name: 'Handoff from Collect to Draft' })).toHaveFocus();

        await userEvent.keyboard('{End}');
        expect(screen.getByRole('button', { name: 'Publish' })).toHaveFocus();

        await userEvent.keyboard('{ArrowRight}');
        expect(screen.getByRole('button', { name: 'Publish' })).toHaveFocus();

        await userEvent.keyboard('{Home}');
        expect(screen.getByRole('button', { name: 'Collect' })).toHaveFocus();
    });
});

describe('HandoffRelay answers and steering', () => {
    const steered = () =>
        relay({
            steps: [
                step('collect', 'Collect', 'failed', { reason: 'The changelog API answered 500.' }),
                step('draft', 'Draft', 'running', { start: at(72) }),
                step('sign-off', 'Sign-off', 'needs-person', { reason: 'Publish the notes?' }),
                step('publish', 'Publish', 'done'),
            ],
            handoffs: [],
        });

    it('shows no steering or answers unless the app passes their callbacks', () => {
        render(<HandoffRelay relay={steered()} now={NOW} />);

        expect(screen.queryByRole('button', { name: /^(Stop|Retry) / })).toBeNull();
        expect(screen.getByRole('button', { name: 'Needs you: see what is asked' })).toBeInTheDocument();
    });

    it('stops a live step and retries a failed one through onSteer', async () => {
        const onSteer = vi.fn();

        render(<HandoffRelay relay={steered()} now={NOW} onSteer={onSteer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Stop Draft' }));
        await userEvent.click(screen.getByRole('button', { name: 'Retry Collect' }));

        expect(onSteer.mock.calls).toEqual([
            [steered().steps[1], { type: 'stop' }],
            [steered().steps[0], { type: 'retry' }],
        ]);
        expect(screen.queryByRole('button', { name: 'Retry Publish' })).toBeNull();
    });

    it('answers a step that needs a person through onAnswer, in its dialog', async () => {
        const onAnswer = vi.fn();

        render(<HandoffRelay relay={steered()} now={NOW} onAnswer={onAnswer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Needs you: see what is asked' }));

        const dialog = screen.getByRole('dialog', { name: 'Sign-off: Needs you' });

        expect(dialog).toHaveTextContent('Publish the notes?');

        await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

        expect(onAnswer).toHaveBeenCalledWith(steered().steps[2], 'approve');
    });

    /* The button pressed goes with the status it belonged to: focus goes back to the step, not to the page. */
    it('gives focus back to the step’s title, or without one to the region, when an answer moves it on', async () => {
        const movedOn = () =>
            relay({
                ...steered(),
                steps: steered().steps.map((one) =>
                    one.id === 'sign-off' ? { ...one, status: 'running' as const, reason: null, start: at(460) } : one,
                ),
            });

        for (const onSelect of [vi.fn(), undefined]) {
            const { rerender, unmount } = render(
                <HandoffRelay relay={steered()} now={NOW} onSelect={onSelect} onAnswer={vi.fn()} />,
            );

            await userEvent.click(screen.getByRole('button', { name: 'Needs you: see what is asked' }));
            await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
            rerender(<HandoffRelay relay={movedOn()} now={NOW} onSelect={onSelect} onAnswer={vi.fn()} />);

            expect(onSelect ? screen.getByRole('button', { name: 'Sign-off' }) : screen.getByRole('region')).toHaveFocus();
            unmount();
        }
    });

    it('gives focus back to the step when Stop moves it on', async () => {
        const stopped = () =>
            relay({
                ...steered(),
                steps: steered().steps.map((one) =>
                    one.id === 'draft' ? { ...one, status: 'stopped' as const, end: at(460) } : one,
                ),
            });
        const { rerender } = render(<HandoffRelay relay={steered()} now={NOW} onSelect={vi.fn()} onSteer={vi.fn()} />);

        await userEvent.click(screen.getByRole('button', { name: 'Stop Draft' }));
        rerender(<HandoffRelay relay={stopped()} now={NOW} onSelect={vi.fn()} onSteer={vi.fn()} />);

        expect(screen.getByRole('button', { name: 'Draft' })).toHaveFocus();
        expect(screen.getByRole('button', { name: 'Retry Draft' })).toBeInTheDocument();
    });

    it('does not select a step when its status or steering is used', async () => {
        const onSelect = vi.fn();

        render(<HandoffRelay relay={steered()} now={NOW} onSelect={onSelect} onSteer={vi.fn()} />);

        await userEvent.click(screen.getByRole('button', { name: 'Stop Draft' }));

        expect(onSelect).not.toHaveBeenCalled();
    });
});

describe('HandoffRelay arrivals', () => {
    const third: RunHandoff = { id: 'h3', from: 'edit', to: 'publish', text: 'Edited, 2 pages', at: at(520) };

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('lights nothing when first drawn', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        expect(document.querySelector('[data-lit]')).toBeNull();
        expect(announcer()).toBeEmptyDOMElement();
    });

    it('lights a handoff that arrives and the way into its gap, and says who handed what to whom', () => {
        const { rerender } = render(<HandoffRelay relay={relay()} now={NOW} />);

        rerender(<HandoffRelay relay={relay({ handoffs: [toDraft, toEdit, third] })} now={NOW} />);

        const card = handoffCard('Handoff from Edit to Publish');

        expect(card).toHaveAttribute('data-lit', 'true');
        expect(card.closest('li[data-part="gap"]')!.querySelector('[data-part="arrow"]')).toHaveAttribute('data-lit', 'true');
        expect(handoffCard('Handoff from Collect to Draft')).not.toHaveAttribute('data-lit');
        expect(told()).toBe('Handoff from Edit to Publish: Edited, 2 pages.');
    });

    /* An inset ring, so a selected handoff keeps its own ring; the arrow pulses no fainter than 3:1. */
    it('lights a handoff with an inset ring that leaves a selected one its outline, and pulses the arrow in the line colour', () => {
        const { rerender } = render(<HandoffRelay relay={relay()} now={NOW} selectedId="h3" />);

        rerender(<HandoffRelay relay={relay({ handoffs: [toDraft, toEdit, third] })} now={NOW} selectedId="h3" />);

        const card = handoffCard('Handoff from Edit to Publish');
        const arrow = card.closest('li[data-part="gap"]')!.querySelector('[data-part="arrow"]')!;

        expect(card).toHaveClass('[box-shadow:inset_0_0_0_2px_var(--color-info-line)]');
        expect(card).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');
        expect(card.className).not.toContain('animate-pulse');
        expect(arrow.className).toContain('text-info-line');
        expect(arrow.className).toContain('motion-safe:animate-lit-pulse');
    });

    it('reads out the first three that arrive together, each cut to 200 characters, and how many more', () => {
        const arriving = ['a', 'b', 'c', 'd', 'e'].map(
            (id, index): RunHandoff => ({
                id,
                from: 'edit',
                to: 'publish',
                text: index === 0 ? 'x'.repeat(300) : `Part ${index}`,
                at: at(520 + index),
            }),
        );
        const { rerender } = render(<HandoffRelay relay={relay()} now={NOW} />);

        rerender(<HandoffRelay relay={relay({ handoffs: [toDraft, toEdit, ...arriving] })} now={NOW} />);

        expect(told()).toBe(
            [
                `Handoff from Edit to Publish: ${'x'.repeat(169)}…`,
                'Handoff from Edit to Publish: Part 1.',
                'Handoff from Edit to Publish: Part 2.',
                'And 2 more.',
            ].join(' '),
        );
    });
});

/*
 | Names, captions, activities, what a handoff said and its items are the
 | host's text. A right-to-left override in one must not reorder the words
 | after it: each is isolated where it is shown, and left out of titles,
 | labels and what a screen reader hears.
 */
describe('HandoffRelay text from the data', () => {
    const RLO = '\u202E';
    const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
    const isolated = (element: HTMLElement) =>
        element.getAttribute('dir') === 'auto' && element.className.includes('[unicode-bidi:isolate]');

    it('isolates each text where it is shown, and keeps bidirectional controls out of titles and labels', () => {
        render(
            <HandoffRelay
                relay={relay({
                    steps: [
                        step('collect', `${RLO}Collect`, 'done', {
                            caption: `${RLO}stage`,
                            activity: `${RLO}Listing`,
                            start: at(0),
                            end: at(72),
                        }),
                        step('draft', 'Draft', 'done', { start: at(72), end: at(410) }),
                    ],
                    handoffs: [
                        {
                            ...toDraft,
                            text: `${RLO}23 changes`,
                            items: [{ label: `${RLO}changes.json`, kind: 'file', lost: true, reason: `${RLO}Too big` }],
                        },
                    ],
                })}
                now={NOW}
                onSelect={vi.fn()}
            />,
        );

        const shown = [`${RLO}Collect`, `${RLO}stage`, `${RLO}Listing`, `${RLO}23 changes`, `${RLO}changes.json`, `${RLO}Too big`];

        expect(shown.flatMap((text) => screen.getAllByText(text)).every(isolated)).toBe(true);
        expect(screen.getAllByText(`${RLO}Collect`)).toHaveLength(2);

        const titles = [...document.querySelectorAll('[title]')].map((element) => element.getAttribute('title'));

        expect(titles).toEqual(expect.arrayContaining(['Collect', 'Listing', '\u2068Collect\u2069 → \u2068Draft\u2069']));
        // A title that joins data with the relay's words wraps each in FSI…PDI (#26): the data's own controls are gone.
        expect(titles.filter((title) => BIDI.test((title ?? '').replace(/\u2068|\u2069/g, '')))).toEqual([]);
        expect(screen.getByRole('button', { name: 'Handoff from Collect to Draft' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Collect' })).toBeInTheDocument();
    });

    it('keeps bidirectional controls out of what a screen reader hears of an arrival', () => {
        vi.useFakeTimers();

        const { rerender } = render(<HandoffRelay relay={relay()} now={NOW} />);

        rerender(
            <HandoffRelay
                relay={relay({ handoffs: [toDraft, toEdit, { id: 'h3', from: 'edit', to: 'publish', text: `${RLO}Edited` }] })}
                now={NOW}
            />,
        );

        expect(told()).toBe('Handoff from Edit to Publish: Edited.');
        vi.useRealTimers();
    });
});

/* The focused title, button or region has an outline of its own, apart from a selected card's ring. */
describe('HandoffRelay focus', () => {
    const outlined = (element: HTMLElement) =>
        ['focus-visible:outline-2', 'focus-visible:outline-solid', 'focus-visible:outline-foreground'].every((name) =>
            element.className.split(' ').includes(name),
        ) && !/focus-visible:ring/.test(element.className);

    it('outlines a focused title, Show more and the region in the foreground’s colour, not a ring', () => {
        const many = Array.from({ length: 7 }, (_, index) => ({ label: `file-${index}.md`, kind: 'file' as const }));

        render(<HandoffRelay relay={relay({ handoffs: [{ ...toDraft, items: many }] })} now={NOW} onSelect={vi.fn()} selectedId="collect" />);

        expect(outlined(screen.getByRole('button', { name: 'Collect' }))).toBe(true);
        expect(outlined(screen.getByRole('button', { name: 'Handoff from Collect to Draft' }))).toBe(true);
        expect(outlined(screen.getByRole('button', { name: 'Show 2 more files' }))).toBe(true);
        expect(outlined(screen.getByRole('region'))).toBe(true);
        expect(stepCard('Collect')).toHaveClass('outline-primary');
    });
});

/*
 | Review round 1. A relay's JSON is a host's: it is read once, entries that
 | are not objects are left out, a list that is not an array is none, and
 | each id keeps its first step or handoff (#30 sec L2, sec N2, code N1).
 */
describe('HandoffRelay data as a host sends it', () => {
    it('skips entries that are not objects, and items that are not a list', () => {
        const data = {
            id: 'r',
            steps: [null, { id: 'a', name: 'A', status: 'done' }, { id: 'b', name: 'B', status: 'done' }],
            handoffs: [
                null,
                { from: 'a', to: 'b', items: [null, { label: 'x.md', kind: 'file' }] },
                { from: 'a', to: 'b', items: 'abc' },
            ],
        } as unknown as RunRelay;

        expect(() => render(<HandoffRelay relay={data} />)).not.toThrow();
        expect(document.querySelectorAll('[data-slot="handoff-relay-step"]')).toHaveLength(2);
        expect(document.querySelectorAll('[data-slot="handoff-card"]')).toHaveLength(2);
        expect(screen.getByText('x.md')).toBeInTheDocument();
    });

    it('draws a relay whose lists are not arrays as an empty one', () => {
        render(<HandoffRelay relay={{ steps: null, handoffs: 'x' } as unknown as RunRelay} />);

        expect(screen.getByText('No steps yet.')).toBeInTheDocument();
    });

    it('draws the first step of each id: one click presses one, the app’s id marks one, and the arrows walk on', () => {
        const steps = [
            step('edit', 'Edit', 'done', { start: at(0), end: at(60) }),
            step('verify', 'Verify', 'done', { start: at(60), end: at(90) }),
            step('edit', 'Edit', 'done', { start: at(90), end: at(120), visit: 2 }),
        ];
        const { rerender } = render(<HandoffRelay relay={relay({ steps, handoffs: [] })} now={NOW} onSelect={vi.fn()} />);

        expect(document.querySelectorAll('[data-slot="handoff-relay-step"]')).toHaveLength(2);

        fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
        expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);

        screen.getByRole('button', { name: 'Edit' }).focus();
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
        expect(screen.getByRole('button', { name: 'Verify' })).toHaveFocus();

        rerender(<HandoffRelay relay={relay({ steps, handoffs: [] })} now={NOW} selectedId="edit" />);
        expect(document.querySelectorAll('[data-part="step"][aria-current="true"]')).toHaveLength(1);
    });

    it('draws the first handoff of each id', () => {
        render(<HandoffRelay relay={relay({ handoffs: [toDraft, { ...toDraft, text: 'A second with its id' }] })} now={NOW} />);

        expect(document.querySelectorAll('[data-slot="handoff-card"]')).toHaveLength(1);
        expect(screen.queryByText('A second with its id')).toBeNull();
    });
});

/* The first data that holds anything is history, and another run starts afresh (#30 code L1 and L4). */
describe('HandoffRelay runs', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const third: RunHandoff = { id: 'h3', from: 'edit', to: 'publish', text: 'Edited, 2 pages', at: at(520) };

    it('lights and tells nothing when the run drawn empty while it loads is filled, then lights a later handoff', () => {
        const { rerender } = render(<HandoffRelay relay={{ id: 'run-81', steps: [], handoffs: [] }} now={NOW} />);

        rerender(<HandoffRelay relay={relay({ id: 'run-81' })} now={NOW} />);

        expect(document.querySelector('[data-slot="handoff-card"][data-lit]')).toBeNull();
        expect(told()).toBe('');

        rerender(<HandoffRelay relay={relay({ id: 'run-81', handoffs: [toDraft, toEdit, third] })} now={NOW} />);

        expect(handoffCard('Handoff from Edit to Publish')).toHaveAttribute('data-lit', 'true');
        expect(told()).toBe('Handoff from Edit to Publish: Edited, 2 pages.');
    });

    it('neither lights nor keeps the selection when it is another run with the same step ids', () => {
        const { rerender } = render(<HandoffRelay relay={relay({ id: 'run-81' })} now={NOW} onSelect={vi.fn()} />);

        fireEvent.click(screen.getByRole('button', { name: 'Draft' }));
        expect(screen.getByRole('button', { name: 'Draft' })).toHaveAttribute('aria-pressed', 'true');

        rerender(<HandoffRelay relay={relay({ id: 'run-99', handoffs: [toDraft, toEdit, third] })} now={NOW} onSelect={vi.fn()} />);

        expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
        expect(document.querySelector('[data-slot="handoff-card"][data-lit]')).toBeNull();
        expect(told()).toBe('');
    });
});

/* A handoff is told of once, and those of one second together (#30 sec L4). */
describe('HandoffRelay announcements', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('tells of a handoff whose text grows once, not on every update', () => {
        const growing = (words: number): RunHandoff => ({
            from: 'edit',
            to: 'publish',
            at: at(520),
            text: `Edited${' more'.repeat(words)}`,
        });
        const { rerender } = render(<HandoffRelay relay={relay()} now={NOW} />);
        const heard = new Set<string>();

        for (let words = 0; words < 20; words += 1) {
            rerender(<HandoffRelay relay={relay({ handoffs: [toDraft, toEdit, growing(words)] })} now={NOW} />);
            act(() => vi.advanceTimersByTime(300));
            heard.add(announcer().textContent ?? '');
        }

        heard.delete('');
        expect([...heard]).toHaveLength(1);
    });

    it('joins the handoffs that arrive within a second into one telling', () => {
        const third: RunHandoff = { id: 'h3', from: 'edit', to: 'publish', text: 'Edited', at: at(520) };
        const fourth: RunHandoff = { id: 'h4', from: 'draft', to: 'publish', text: 'A note', at: at(521) };
        const { rerender } = render(<HandoffRelay relay={relay()} now={NOW} />);

        rerender(<HandoffRelay relay={relay({ handoffs: [toDraft, toEdit, third] })} now={NOW} />);
        act(() => vi.advanceTimersByTime(TELL_MS / 2));
        expect(announcer()).toBeEmptyDOMElement();

        rerender(<HandoffRelay relay={relay({ handoffs: [toDraft, toEdit, third, fourth] })} now={NOW} />);
        act(() => vi.advanceTimersByTime(TELL_MS / 2));

        expect(announcer().textContent).toBe('Handoff from Edit to Publish: Edited. Handoff from Draft to Publish: A note.');
    });
});

/* One flat list keyed by step id: a step put first remounts nothing (#30 code L3). */
describe('HandoffRelay keys', () => {
    const three = () => [
        step('alpha', 'Alpha', 'done', { start: at(0), end: at(10) }),
        step('beta', 'Beta', 'done', { start: at(10), end: at(20) }),
        step('gamma', 'Gamma', 'done', { start: at(20), end: at(30) }),
    ];
    const files = Array.from({ length: 8 }, (_, index) => ({ label: `file-${index}.md`, kind: 'file' as const }));
    const handoffs: RunHandoff[] = [{ id: 'g', from: 'gamma', to: 'gamma', text: 'Notes', items: files }];

    it('keeps focus on a step’s title when another step is put first', () => {
        const { rerender } = render(<HandoffRelay relay={{ steps: three(), handoffs }} now={NOW} onSelect={vi.fn()} />);
        const gamma = screen.getByRole('button', { name: 'Gamma' });

        gamma.focus();
        rerender(
            <HandoffRelay
                relay={{ steps: [step('zero', 'Zero', 'done', { start: at(0), end: at(5) }), ...three()], handoffs }}
                now={NOW}
                onSelect={vi.fn()}
            />,
        );

        expect(screen.getByRole('button', { name: 'Gamma' })).toBe(gamma);
        expect(gamma).toHaveFocus();
    });

    it('keeps a handoff’s opened items open when another step is put first', () => {
        const { rerender } = render(<HandoffRelay relay={{ steps: three(), handoffs }} now={NOW} />);

        fireEvent.click(screen.getByRole('button', { name: 'Show 3 more files' }));
        rerender(
            <HandoffRelay relay={{ steps: [step('zero', 'Zero', 'done'), ...three()], handoffs }} now={NOW} />,
        );

        expect(screen.queryByRole('button', { name: 'Show 3 more files' })).toBeNull();
        expect(screen.getByText('file-7.md')).toBeInTheDocument();
    });
});

/* Show more moves focus to what it shows, rather than drop it to the page (#30 code L2). */
describe('HandoffRelay Show more', () => {
    /* Lean review (#30 L2): one press draws a bounded step of items, within the relay's 2,000 budget, not all of them. */
    it('shows at most 200 more items a press, keeps the button while more remain, and moves focus to the first it shows', () => {
        const files = Array.from({ length: 10_000 }, (_, index) => ({ label: `f${index}.md`, kind: 'file' as const }));
        const items = () => document.querySelectorAll('[data-part="item"]').length;

        render(<HandoffRelay relay={relay({ handoffs: [{ ...toDraft, items: files }] })} now={NOW} />);

        expect(items()).toBe(5);

        fireEvent.click(screen.getByRole('button', { name: /^Show [\d,]+ more/ }));

        expect(items()).toBeLessThanOrEqual(2_005);
        expect(items()).toBe(205);
        expect(document.activeElement).toBe(item('f5.md'));

        fireEvent.click(screen.getByRole('button', { name: 'Show 200 more of 9,795 files' }));

        expect(items()).toBe(405);
        expect(document.activeElement).toBe(item('f205.md'));
        expect(screen.getByRole('button', { name: 'Show 200 more of 9,595 files' })).toBeInTheDocument();
    });

    it('moves focus to the first item that Show more shows', async () => {
        const files = Array.from({ length: 8 }, (_, index) => ({ label: `file-${index}.md`, kind: 'file' as const }));

        render(<HandoffRelay relay={relay({ handoffs: [{ ...toDraft, items: files }] })} now={NOW} />);

        screen.getByRole('button', { name: 'Show 3 more files' }).focus();
        await userEvent.keyboard('{Enter}');

        expect(document.activeElement).not.toBe(document.body);
        expect(document.activeElement).toBe(item('file-5.md'));
    });
});

/* A step's start and end are on its card, not only in a title (#30 code L6 and N4). */
describe('HandoffRelay start and end', () => {
    it('shows each step’s start and end, and describes its title by them', () => {
        render(<HandoffRelay relay={relay()} now={NOW} timeZone="UTC" onSelect={vi.fn()} />);

        expect(stepCard('Collect')).toHaveTextContent('2:00:00 PM to 2:01:12 PM');
        expect(stepCard('Edit')).toHaveTextContent('Since 2:06:50 PM');
        expect(screen.getByRole('button', { name: 'Collect' })).toHaveAccessibleDescription(
            '2:00:00 PM to 2:01:12 PM 1m 12s',
        );
    });

    it('dates a step’s ends and a handoff’s time when they are not today', () => {
        render(
            <HandoffRelay
                relay={relay({
                    steps: [
                        step('collect', 'Collect', 'done', { start: '2026-12-21T23:00:00Z', end: '2026-12-22T01:00:00Z' }),
                        step('draft', 'Draft', 'done', { start: '2026-12-22T01:00:00Z', end: at(60) }),
                    ],
                    handoffs: [{ id: 'h', from: 'collect', to: 'draft', at: '2026-12-21T23:30:00Z' }],
                })}
                now={NOW}
                timeZone="UTC"
            />,
        );

        expect(stepCard('Collect')).toHaveTextContent('Dec 21, 11:00:00 PM to 1:00:00 AM');
        expect(handoffCard('Handoff from Collect to Draft').querySelector('[data-part="at"]')).toHaveTextContent(
            'Dec 21, 11:30:00 PM',
        );
    });
});

/* Handoffs whose steps it does not list have a column of their own (#30 code N5). */
describe('HandoffRelay unknown steps', () => {
    it('draws handoffs naming no step it lists in one Unknown step column, and counts them', () => {
        render(
            <HandoffRelay
                relay={{ steps: [], handoffs: [{ id: 'x', from: 'elsewhere', to: 'nowhere', text: 'Loose' }] }}
                now={NOW}
            />,
        );

        const column = document.querySelector<HTMLElement>('[data-part="unknown"]')!;

        expect(column).toHaveTextContent('Unknown step');
        expect(within(column).getByText('Loose')).toBeInTheDocument();
        expect(summary()).toHaveTextContent('0 steps · 1 handoff');
        expect(screen.queryByText('No steps yet.')).toBeNull();
    });
});

/* No two titles, and not the region and its list, read the same (#30 code N6). */
describe('HandoffRelay names', () => {
    it('names two visits of one step apart', () => {
        render(
            <HandoffRelay
                relay={relay({
                    steps: [step('edit-1', 'Edit', 'done'), step('edit-2', 'Edit', 'done', { visit: 2, attempt: 3 })],
                    handoffs: [],
                })}
                now={NOW}
                onSelect={vi.fn()}
            />,
        );

        expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
            'Edit',
            'Edit, visit 2, attempt 3',
        ]);
    });

    it('names the region, and not its list as well', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const region = screen.getByRole('region', { name: 'Handoffs' });

        expect(within(region).getAllByRole('list')[0]).not.toHaveAccessibleName();
    });
});

/*
 | Review round 1, after #26's round 2: text goes through #26's guard
 | (`dataText`, `nodeName`, `plainText`), a title that joins data with the
 | relay's words isolates the data (FSI…PDI), and ids given twice are named
 | in a development warning by #26's rules (#30 sec L2, sec N1, sec N2).
 */
describe('HandoffRelay text that is not a string', () => {
    it('draws a step whose name is null, a number or missing by its name or its id, and an activity that is a number', () => {
        const data = {
            steps: [
                { id: 'a', name: null, status: 'done' },
                { id: 'b', name: 42, status: 'done', activity: 7 },
                { id: 'c', status: 'done', caption: { text: 'x' } },
            ],
            handoffs: [{ from: 'a', to: 'b', text: { said: 'x' } }],
        } as unknown as RunRelay;

        expect(() => render(<HandoffRelay relay={data} now={NOW} onSelect={vi.fn()} />)).not.toThrow();
        for (const name of ['a', 'Handoff from a to 42', '42', 'c']) {
            expect(screen.getByRole('button', { name })).toBeInTheDocument();
        }
        expect(stepCard('42')).toHaveTextContent('7');
    });

    it('draws an item whose label or reason is an object or a symbol as no text', () => {
        const data = relay({
            handoffs: [
                {
                    ...toDraft,
                    items: [
                        { label: { name: 'x' }, kind: 'file', lost: true, reason: { why: 'y' } },
                        { label: Symbol('s'), kind: 'file' },
                        { label: 'kept.md', kind: 'file' },
                    ],
                },
            ],
        } as unknown as Partial<RunRelay>);

        expect(() => render(<HandoffRelay relay={data} now={NOW} />)).not.toThrow();
        expect(screen.getByText('kept.md')).toBeInTheDocument();
        expect(screen.getByText('3 files')).toBeInTheDocument();
    });
});

describe('HandoffRelay joined titles', () => {
    it('isolates each name in a handoff’s title, without the marks plainText takes out, and keeps the name’s label plain', () => {
        const hebrew = '\u05D1\u05E0\u05D9\u05D4';

        render(
            <HandoffRelay
                relay={relay({ steps: [step('a', `${hebrew}\u200F`, 'done'), step('b', 'Edit', 'done')], handoffs: [{ id: 'h', from: 'a', to: 'b' }] })}
                now={NOW}
                onSelect={vi.fn()}
            />,
        );

        const card = handoffCard(`Handoff from ${hebrew} to Edit`);

        expect(card.querySelector('[data-part="heading"] [aria-hidden="true"]')).toHaveAttribute(
            'title',
            `\u2068${hebrew}\u2069 → \u2068Edit\u2069`,
        );
        expect(screen.getByRole('button', { name: `Handoff from ${hebrew} to Edit` })).toBeInTheDocument();
    });
});

describe('HandoffRelay ids given twice', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    const twice = (ids: readonly string[]): RunRelay => ({
        steps: ids.flatMap((id) => [step(id, id, 'done'), step(id, `${id} again`, 'done')]),
        handoffs: [
            { id: 'h1', from: ids[0], to: ids[0] },
            { id: 'h1', from: ids[0], to: ids[0] },
        ],
    });

    it('warns once in development for each set of ids given twice, naming the steps’ and the handoffs’', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { rerender } = render(<HandoffRelay relay={twice(['edit'])} now={NOW} />);

        rerender(<HandoffRelay relay={twice(['edit'])} now={NOW} />);

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('"edit" is the id of more than one step');
        expect(warn.mock.calls[0][0]).toContain('"h1" is the id of more than one handoff');

        rerender(<HandoffRelay relay={twice(['edit', 'verify'])} now={NOW} />);
        expect(warn).toHaveBeenCalledTimes(2);
    });

    it('names at most 20 ids, then how many more, with controls written as escapes', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ids = Array.from({ length: 25 }, (_, i) => (i === 0 ? 'a\u202Eb' : `s${i}`));

        render(<HandoffRelay relay={twice(ids)} now={NOW} />);

        const said = String(warn.mock.calls[0][0]);

        expect(said).toContain('"a\\u{202E}b"');
        expect(said).toContain('and 5 more,');
        expect(said).not.toContain('"s24"');
        expect(said).not.toMatch(/[\u202A-\u202E]/);
    });

    it('warns of nothing in a production build', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        vi.stubEnv('NODE_ENV', 'production');
        render(<HandoffRelay relay={twice(['edit'])} now={NOW} />);

        expect(warn).not.toHaveBeenCalled();
    });
});

/*
 | Review round 1, after #26's click guard and latch (#30 sec L1). Stop,
 | Retry, Approve and Reject are #26's buttons: a pointer's click counts
 | only once a button has stood half a second where it is, the relay's run
 | and a card's place in it being where it stands, and a step takes one
 | answer and one steer until the host moves it on or says it was not
 | taken.
 */
describe('HandoffRelay buttons that answer or steer', () => {
    let ms = 0;
    const settle = () => {
        ms += SETTLE_MS;
    };

    beforeEach(() => {
        ms = 0;
        vi.mocked(clickClock.now).mockImplementation(() => ms);
    });

    const press = (button: HTMLElement, detail = 1) => {
        fireEvent.pointerDown(button);
        fireEvent.click(button, { detail });
    };

    it('sends one stop for a double click on Stop, the second click landing on the Retry it made', () => {
        const onSteer = vi.fn();

        function Host() {
            const [status, setStatus] = useState<'running' | 'stopped'>('running');

            return (
                <HandoffRelay
                    now={T0}
                    onSteer={(one, steer) => {
                        onSteer(one.id, steer.type);
                        setStatus(steer.type === 'stop' ? 'stopped' : 'running');
                    }}
                    relay={{ id: 'r', steps: [{ id: 'a', name: 'Agent', status, start: T0 - 1_000, end: status === 'stopped' ? T0 : null }], handoffs: [] }}
                />
            );
        }

        render(<Host />);
        settle();
        press(screen.getByRole('button', { name: 'Stop Agent' }));
        press(screen.getByRole('button', { name: 'Retry Agent' }), 2);

        expect(onSteer.mock.calls).toEqual([['a', 'stop']]);
    });

    it('takes no pointer’s click on a Stop that a handoff arriving before it has just moved', () => {
        const onSteer = vi.fn();
        const steps = [
            step('a', 'Alpha', 'done', { start: at(0), end: at(10) }),
            step('b', 'Beta', 'done', { start: at(10), end: at(20) }),
            step('c', 'Deploy', 'running', { start: at(20) }),
        ];
        const { rerender } = render(<HandoffRelay relay={{ id: 'r', steps, handoffs: [] }} now={NOW} onSteer={onSteer} />);

        settle();
        rerender(<HandoffRelay relay={{ id: 'r', steps, handoffs: [{ id: 'h', from: 'a', to: 'b' }] }} now={NOW} onSteer={onSteer} />);
        press(screen.getByRole('button', { name: 'Stop Deploy' }));

        expect(onSteer).not.toHaveBeenCalled();

        settle();
        press(screen.getByRole('button', { name: 'Stop Deploy' }));

        expect(onSteer).toHaveBeenCalledTimes(1);
    });

    it('sends one approve for a double click on the dialog’s Approve, and none once it is opened again', () => {
        const onAnswer = vi.fn();
        const gate = () => relay({ steps: [step('gate', 'Sign-off', 'needs-person', { reason: 'Ship it?' })], handoffs: [] });

        render(<HandoffRelay relay={gate()} now={NOW} onAnswer={(_step, answer) => onAnswer(answer)} />);

        settle();
        press(screen.getByRole('button', { name: 'Needs you: see what is asked' }));
        settle();
        const approve = screen.getByRole('button', { name: 'Approve' });

        press(approve);
        press(approve, 2);

        settle();
        press(screen.getByRole('button', { name: 'Needs you: see what is asked' }));
        settle();

        expect(screen.getByRole('button', { name: 'Approving…' })).toHaveAttribute('aria-disabled', 'true');
        press(screen.getByRole('button', { name: 'Approving…' }));
        press(screen.getByRole('button', { name: 'Reject' }));

        expect(onAnswer.mock.calls).toEqual([['approve']]);
    });

    it('shows the host’s steerError on the step it was for, and takes a retry there again', () => {
        const onSteer = vi.fn();
        const failed = relay({ steps: [step('a', 'Alpha', 'done'), step('b', 'Build', 'failed', { start: at(0), end: at(5) })], handoffs: [] });
        const { rerender } = render(<HandoffRelay relay={failed} now={NOW} onSteer={onSteer} />);

        settle();
        press(screen.getByRole('button', { name: 'Retry Build' }));
        expect(onSteer).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Retrying Build…' })).toBeInTheDocument();

        rerender(<HandoffRelay relay={failed} now={NOW} onSteer={onSteer} steerError="The runner is busy" />);

        const alert = within(stepCard('Build')).getByRole('alert');

        expect(alert).toHaveTextContent('The step was not steered');
        expect(alert).toHaveTextContent('The runner is busy');
        expect(within(stepCard('Alpha')).queryByRole('alert')).toBeNull();

        settle();
        press(screen.getByRole('button', { name: 'Retry Build' }));
        expect(onSteer).toHaveBeenCalledTimes(2);
    });

    it('shows the host’s answerError on the gate it was for, and over the relay when nothing was sent', () => {
        const onAnswer = vi.fn();
        const gate = relay({ steps: [step('gate', 'Sign-off', 'needs-person', { reason: 'Ship it?' })], handoffs: [] });
        const { rerender, unmount } = render(<HandoffRelay relay={gate} now={NOW} onAnswer={onAnswer} />);

        settle();
        press(screen.getByRole('button', { name: 'Needs you: see what is asked' }));
        settle();
        press(screen.getByRole('button', { name: 'Reject' }));
        rerender(<HandoffRelay relay={gate} now={NOW} onAnswer={onAnswer} answerError="Gate closed" />);

        expect(within(stepCard('Sign-off')).getByRole('alert')).toHaveTextContent('Gate closed');
        unmount();

        render(<HandoffRelay relay={gate} now={NOW} onAnswer={onAnswer} answerError="Gate closed" />);

        const over = document.querySelector('[data-slot="handoff-relay"] > [data-part="not-taken"]');

        expect(over).toHaveTextContent('The answer was not taken');
        expect(within(stepCard('Sign-off')).queryByRole('alert')).toBeNull();
    });
});
