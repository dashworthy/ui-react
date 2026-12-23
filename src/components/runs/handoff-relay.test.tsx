import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { formatClockTime } from '../../lib/runs/format';
import type { RunHandoff, RunPart, RunRelay, RunStatus } from '../../lib/runs/types';
import { HandoffRelay } from './handoff-relay';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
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

        const list = screen.getByRole('list', { name: 'Handoffs' });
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

        const text = within(handoffCard('Handoff from Collect to Draft')).getByText('23 changes, grouped by area');

        expect(text.className).toContain('whitespace-pre-wrap');
        expect(text.className).toContain('[overflow-wrap:anywhere]');
    });

    /* A card's face keeps each step's name to a line; the full names are in its words and its tooltip. */
    it('keeps the names on a handoff’s face to a line each, the full names in its tooltip', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const face = handoffCard('Handoff from Collect to Draft').querySelector<HTMLElement>(
            '[data-part="heading"] [aria-hidden="true"]',
        )!;

        expect(face).toHaveAttribute('title', 'Collect → Draft');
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
        expect(within(groups[0]).getAllByRole('listitem').map((item) => item.dataset.label)).toEqual([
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

    it('strikes a lost item through and says it was lost, and why', () => {
        render(<HandoffRelay relay={relay()} now={NOW} />);

        const item = document.querySelector<HTMLElement>('[data-label="screenshots.zip"]')!;

        expect(item).toHaveAttribute('data-lost', 'true');
        expect(within(item).getByText('screenshots.zip').className).toContain('line-through');
        expect(item).toHaveTextContent('Lost: Over the 10 MB limit');
        expect(within(handoffCard('Handoff from Collect to Draft')).getByText('1 lost')).toBeInTheDocument();
    });

    it('says an item was lost when it gives no reason', () => {
        render(
            <HandoffRelay
                relay={relay({ handoffs: [{ from: 'collect', to: 'draft', items: [{ label: 'x', kind: 'file', lost: true }] }] })}
                now={NOW}
            />,
        );

        expect(document.querySelector('[data-label="x"]')).toHaveTextContent(/^xLost$/);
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

    it('does not select a step when its status or steering is used', async () => {
        const onSelect = vi.fn();

        render(<HandoffRelay relay={steered()} now={NOW} onSelect={onSelect} onSteer={vi.fn()} />);

        await userEvent.click(screen.getByRole('button', { name: 'Stop Draft' }));

        expect(onSelect).not.toHaveBeenCalled();
    });
});

describe('HandoffRelay arrivals', () => {
    const third: RunHandoff = { id: 'h3', from: 'edit', to: 'publish', text: 'Edited, 2 pages', at: at(520) };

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
        expect(announcer()).toHaveTextContent('Handoff from Edit to Publish: Edited, 2 pages.');
    });
});
