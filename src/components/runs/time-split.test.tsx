import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TimeSlice, TimeSliceKind } from '../../lib/runs/types';
import { TimeSplit } from './time-split';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const MINUTE = 60_000;

const slice = (id: string, ms: number, extra: Partial<TimeSlice> = {}): TimeSlice => ({ id, name: id, ms, ...extra });

/** The legend's rows: each slice's name, time and share, in order. */
const rows = () =>
    within(screen.getByRole('list', { name: 'Where the time went, by part' }))
        .getAllByRole('listitem')
        .map((row) => [
            row.querySelector('[data-part="name"]')!.textContent,
            row.querySelector('[data-part="time"]')!.textContent,
            row.querySelector('[data-part="share"]')!.textContent,
        ]);

/** The strip's ticks, as the slice id each is coloured for (`more` for the parts summed together, `''` for an empty tick). */
const ticks = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('[data-slot="time-split-strip"] [data-part="tick"]')].map(
        (tick) => tick.dataset.slice ?? (tick.dataset.more === 'true' ? 'more' : ''),
    );

const counts = (values: readonly string[]) =>
    values.reduce<Record<string, number>>((tally, value) => ({ ...tally, [value]: (tally[value] ?? 0) + 1 }), {});

afterEach(() => {
    vi.useRealTimers();
});

describe('TimeSplit', () => {
    it('names the split, and says the run’s whole time', () => {
        render(<TimeSplit slices={[slice('Working', 3 * MINUTE), slice('Commands', MINUTE)]} />);

        const group = screen.getByRole('group', { name: 'Where the time went' });

        expect(within(group).getByText('4m 00s')).toHaveAttribute('data-part', 'total');
    });

    it('takes the app’s own name for the split', () => {
        render(<TimeSplit slices={[slice('Working', MINUTE)]} label="Where run 81’s time went" />);

        expect(screen.getByRole('group', { name: 'Where run 81’s time went' })).toBeInTheDocument();
        expect(screen.getByRole('list', { name: 'Where run 81’s time went, by part' })).toBeInTheDocument();
    });

    /*
     | The legend is a real list: a screen reader reads each part's name, its
     | time and its share, so the strip's colours are never the only sign.
     */
    it('lists each part with its time and its share of the whole', () => {
        render(
            <TimeSplit
                slices={[
                    slice('Needs you', 3 * MINUTE, { kind: 'needs-person' }),
                    slice('Working', 9 * MINUTE, { kind: 'working' }),
                ]}
            />,
        );

        expect(rows()).toEqual([
            ['Needs you', '3m 00s', '25%'],
            ['Working', '9m 00s', '75%'],
        ]);
    });

    it('rounds the shares by largest remainder, so they sum to exactly 100%', () => {
        render(<TimeSplit slices={[slice('a', MINUTE), slice('b', MINUTE), slice('c', MINUTE)]} />);

        const shares = rows().map(([, , share]) => Number.parseInt(share!, 10));

        expect(shares).toEqual([34, 33, 33]);
        expect(shares.reduce((sum, share) => sum + share, 0)).toBe(100);
    });

    /*
     | No minimum share: a part under 0.5% reads `<1%` and draws no tick, but
     | keeps its row, and no point is taken from the largest part for it.
     */
    it('writes <1% for a part under 0.5%, draws it no tick, and keeps its row', () => {
        const { container } = render(
            <TimeSplit slices={[slice('Working', 994 * MINUTE), slice('a', 3 * MINUTE), slice('b', 3 * MINUTE)]} />,
        );

        expect(rows().map(([name, , share]) => [name, share])).toEqual([
            ['Working', '99%'],
            ['a', '<1%'],
            ['b', '<1%'],
        ]);
        expect(counts(ticks(container))).toEqual({ Working: 60 });
    });

    /* The review's case: a 2 h gate and 24 stage visits of 33 s. The gate is 90.09% of the time, 54.05 of 60 ticks. */
    it('shows a long gate beside many short parts at its share, in the legend and in the strip', () => {
        const { container } = render(
            <TimeSplit
                slices={[
                    slice('Sign-off', 120 * MINUTE, { kind: 'needs-person' }),
                    ...Array.from({ length: 24 }, (_, index) => slice(`stage-${index}`, 33_000)),
                ]}
            />,
        );

        expect(rows()[0]).toEqual(['Sign-off', '2h 00m', '90%']);
        expect(rows().slice(1).every(([, , share]) => share === '<1%')).toBe(true);
        expect(counts(ticks(container))['Sign-off']).toBe(54);
    });

    /*
     | Time-split's own order: a person's turn, then a wait on another run,
     | then commands running, then the rest of the work. Parts with no kind
     | follow, in the order the app gave them.
     */
    it('orders the parts by kind, the parts with no kind after them in the app’s order', () => {
        render(
            <TimeSplit
                slices={[
                    slice('Review', MINUTE),
                    slice('Working', MINUTE, { kind: 'working' }),
                    slice('Commands', MINUTE, { kind: 'commands' }),
                    slice('Deploy', MINUTE),
                    slice('Waiting on run 80', MINUTE, { kind: 'waiting-on-run' }),
                    slice('Needs you', MINUTE, { kind: 'needs-person' }),
                ]}
            />,
        );

        expect(rows().map(([name]) => name)).toEqual([
            'Needs you',
            'Waiting on run 80',
            'Commands',
            'Working',
            'Review',
            'Deploy',
        ]);
    });

    it('draws a strip of 60 ticks, each part’s together and in the legend’s order, in proportion', () => {
        const { container } = render(
            <TimeSplit
                slices={[
                    slice('work', 9 * MINUTE, { kind: 'working' }),
                    slice('gate', 3 * MINUTE, { kind: 'needs-person' }),
                ]}
            />,
        );

        const strip = ticks(container);

        expect(strip).toHaveLength(60);
        expect(strip).toEqual([...Array<string>(15).fill('gate'), ...Array<string>(45).fill('work')]);
    });

    /* A host's number, perhaps from a setting: 2³² would throw, and a million would draw a million spans. */
    it('draws at most 100 ticks', () => {
        const slices = [slice('a', MINUTE)];
        const { container, rerender } = render(<TimeSplit slices={slices} ticks={2 ** 32} />);

        expect(ticks(container)).toHaveLength(100);

        rerender(<TimeSplit slices={slices} ticks={1_000_000} />);
        expect(ticks(container)).toHaveLength(100);

        rerender(<TimeSplit slices={slices} ticks={100} />);
        expect(ticks(container)).toHaveLength(100);
    });

    /* 100 ticks of 2 px with 1 px gaps take 299 px, so they fit a 320 px screen. */
    it('lets its ticks shrink to 2 px, with 1 px between them', () => {
        const { container } = render(<TimeSplit slices={[slice('a', MINUTE)]} ticks={100} />);

        expect(container.querySelector('[data-slot="time-split-strip"]')).toHaveClass('gap-px');
        expect(
            [...container.querySelectorAll('[data-part="tick"]')].every(
                (tick) => tick.classList.contains('min-w-[2px]') && tick.classList.contains('flex-1'),
            ),
        ).toBe(true);
    });

    it('draws as many ticks as the app asks for, and 60 for a number it cannot use', () => {
        const slices = [slice('a', MINUTE), slice('b', 2 * MINUTE)];
        const { container, rerender } = render(<TimeSplit slices={slices} ticks={30} />);

        expect(counts(ticks(container))).toEqual({ a: 10, b: 20 });

        rerender(<TimeSplit slices={slices} ticks={0} />);
        expect(ticks(container)).toHaveLength(60);

        rerender(<TimeSplit slices={slices} ticks={Number.NaN} />);
        expect(ticks(container)).toHaveLength(60);

        rerender(<TimeSplit slices={slices} ticks={12.7} />);
        expect(ticks(container)).toHaveLength(12);
    });

    it('keeps the strip out of the accessibility tree, as the legend says all it shows', () => {
        const { container } = render(<TimeSplit slices={[slice('a', MINUTE)]} />);

        expect(container.querySelector('[data-slot="time-split-strip"]')).toHaveAttribute('aria-hidden', 'true');
    });

    /*
     | A kind colours its part as the run views colour the status it stands
     | for: a person's turn in amber, a wait in the muted colour, work in
     | the info colour; commands take a chart colour of their own. Parts
     | with no kind share one neutral colour, never a kind's: the legend's
     | order and the pointer tell them apart.
     */
    it('colours a part by its kind, and every part with no kind in one neutral colour that is no kind’s', () => {
        const { container } = render(
            <TimeSplit
                slices={[
                    slice('Needs you', MINUTE, { kind: 'needs-person' }),
                    slice('Waiting', MINUTE, { kind: 'waiting-on-run' }),
                    slice('Commands', MINUTE, { kind: 'commands' }),
                    slice('Working', MINUTE, { kind: 'working' }),
                    ...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => slice(id, MINUTE)),
                ]}
            />,
        );

        const swatches = [...container.querySelectorAll<HTMLElement>('[data-part="swatch"]')].map((swatch) =>
            [...swatch.classList].find((name) => name.startsWith('bg-')),
        );

        const kinds = swatches.slice(0, 4);
        const kindless = swatches.slice(4);

        expect(new Set(kinds).size).toBe(4);
        expect(new Set(kindless).size).toBe(1);
        expect(kinds).not.toContain(kindless[0]);

        const gateTick = container.querySelector<HTMLElement>('[data-part="tick"][data-slice="Needs you"]')!;

        expect(gateTick).toHaveClass(kinds[0]!);
    });

    /* A newer server may send a kind this library does not know, or a host a key of a plain object: drawn as no kind, not dropped. */
    it('draws a part of a kind it does not know as one with no kind, in the neutral colour', () => {
        const { container } = render(
            <TimeSplit
                slices={[
                    slice('Idle', MINUTE, { kind: 'idle' as TimeSliceKind }),
                    slice('Working', MINUTE, { kind: 'working' }),
                    slice('Proto', MINUTE, { kind: '__proto__' as TimeSliceKind }),
                ]}
            />,
        );

        expect(rows()).toEqual([
            ['Working', '1m 00s', '34%'],
            ['Idle', '1m 00s', '33%'],
            ['Proto', '1m 00s', '33%'],
        ]);
        const swatches = [...container.querySelectorAll<HTMLElement>('[data-part="swatch"]')].map((swatch) =>
            [...swatch.classList].find((name) => name.startsWith('bg-')),
        );

        expect(swatches[1]).toBe(swatches[2]);
        expect(swatches[1]).not.toBe(swatches[0]);
        expect(screen.getByText('3m 00s')).toHaveAttribute('data-part', 'total');
    });

    /*
     | A part's name is the host's text: a right-to-left override in one must
     | not reorder the words after it, so it is isolated where it is shown,
     | and its title, which a browser shows as it is, leaves the control out.
     */
    it('isolates a part’s name, and keeps bidirectional controls out of its title', () => {
        const name = '\u202ESign-off';

        render(<TimeSplit slices={[slice(name, MINUTE)]} />);

        const shown = screen.getByText(name);

        expect(shown).toHaveAttribute('dir', 'auto');
        expect(shown.className).toContain('[unicode-bidi:isolate]');
        expect(shown.closest('[data-part="name"]')).toHaveAttribute('title', 'Sign-off');
    });

    it('shows one part as the whole', () => {
        const { container } = render(<TimeSplit slices={[slice('Working', 5 * MINUTE, { kind: 'working' })]} />);

        expect(rows()).toEqual([['Working', '5m 00s', '100%']]);
        expect(counts(ticks(container))).toEqual({ Working: 60 });
    });

    /*
     | A split whose parts hold no time yet has no shares to give: the
     | legend still names its parts, at 0s, with a dash for the share, and
     | the strip's ticks stay empty.
     */
    it('shows a split with no time in it as its parts at 0s, with no shares and an empty strip', () => {
        const { container } = render(
            <TimeSplit
                slices={[
                    slice('Needs you', 0, { kind: 'needs-person' }),
                    slice('Working', 0, { kind: 'working' }),
                ]}
            />,
        );

        expect(rows()).toEqual([
            ['Needs you', '0s', '—'],
            ['Working', '0s', '—'],
        ]);
        expect(counts(ticks(container))).toEqual({ '': 60 });
        expect(screen.getByText('0s', { selector: '[data-part="total"]' })).toBeInTheDocument();
    });

    it('says a run with no parts has no time yet, and lists nothing', () => {
        const { container } = render(<TimeSplit slices={[]} />);

        expect(screen.getByText('No time yet.')).toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
        expect(counts(ticks(container))).toEqual({ '': 60 });
    });

    it('counts a negative or unreadable time as none', () => {
        render(<TimeSplit slices={[slice('a', -5_000), slice('b', Number.NaN), slice('c', MINUTE)]} />);

        expect(rows()).toEqual([
            ['a', '0s', '0%'],
            ['b', '0s', '0%'],
            ['c', '1m 00s', '100%'],
        ]);
    });

    /*
     | A part still growing, such as a person's turn not yet taken, grows
     | into now each second with no new data from the app, and the shares
     | move with it.
     */
    it('grows a part still growing into now each second, and its share with it', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0);

        render(
            <TimeSplit
                slices={[
                    slice('Working', MINUTE, { kind: 'working' }),
                    slice('Needs you', 0, { kind: 'needs-person', growingSince: new Date(T0 - MINUTE).toISOString() }),
                ]}
            />,
        );

        expect(rows()).toEqual([
            ['Needs you', '1m 00s', '50%'],
            ['Working', '1m 00s', '50%'],
        ]);
        expect(screen.getByText('2m 00s', { selector: '[data-part="total"]' })).toBeInTheDocument();

        act(() => vi.advanceTimersByTime(2 * MINUTE));

        expect(rows()).toEqual([
            ['Needs you', '3m 00s', '75%'],
            ['Working', '1m 00s', '25%'],
        ]);
        expect(screen.getByText('4m 00s', { selector: '[data-part="total"]' })).toBeInTheDocument();
    });

    it('says it is live while a part still grows, and not once none does', () => {
        const { rerender } = render(
            <TimeSplit slices={[slice('Needs you', MINUTE, { growingSince: T0 })]} now={T0} />,
        );

        expect(screen.getByText('live')).toBeInTheDocument();

        rerender(<TimeSplit slices={[slice('Needs you', MINUTE)]} now={T0} />);
        expect(screen.queryByText('live')).not.toBeInTheDocument();
    });

    it('sets no timer when nothing grows', () => {
        vi.useFakeTimers();
        render(<TimeSplit slices={[slice('Working', MINUTE)]} />);

        expect(vi.getTimerCount()).toBe(0);
    });

    it('grows a part to the app’s clock when it passes one, and does not tick', () => {
        vi.useFakeTimers();
        render(
            <TimeSplit
                slices={[slice('Needs you', MINUTE, { growingSince: T0 })]}
                now={new Date(T0 + 2 * MINUTE)}
            />,
        );

        expect(rows()).toEqual([['Needs you', '3m 00s', '100%']]);
        expect(vi.getTimerCount()).toBe(0);
    });

    /*
     | The times tick, but nothing in the split is a live region: a screen
     | reader is not told every second that the run's time grew.
     */
    it('announces nothing as its times tick', () => {
        const { container } = render(<TimeSplit slices={[slice('a', MINUTE, { growingSince: T0 })]} now={T0} />);

        expect(container.querySelector('[aria-live]')).toBeNull();
        expect(container.querySelector('[role="status"]')).toBeNull();
    });

    it('lights a part’s ticks and dims the rest while the pointer is on its legend row', () => {
        const { container } = render(<TimeSplit slices={[slice('a', MINUTE), slice('b', MINUTE)]} ticks={4} />);

        const dimmed = () =>
            [...container.querySelectorAll<HTMLElement>('[data-part="tick"]')].map((tick) => tick.dataset.dimmed === 'true');

        expect(dimmed()).toEqual([false, false, false, false]);

        fireEvent.pointerEnter(screen.getByText('a', { selector: '[data-part="name"] *' }).closest('li')!);
        expect(dimmed()).toEqual([false, false, true, true]);

        fireEvent.pointerLeave(screen.getByText('a', { selector: '[data-part="name"] *' }).closest('li')!);
        expect(dimmed()).toEqual([false, false, false, false]);
    });

    it('lights a part while the pointer is on its ticks', () => {
        const { container } = render(<TimeSplit slices={[slice('a', MINUTE), slice('b', MINUTE)]} ticks={4} />);

        const lastTick = container.querySelectorAll<HTMLElement>('[data-part="tick"]')[3]!;

        fireEvent.pointerEnter(lastTick);
        expect(screen.getByText('b', { selector: '[data-part="name"] *' }).closest('li')).toHaveAttribute(
            'data-active',
            'true',
        );
        expect(screen.getByText('a', { selector: '[data-part="name"] *' }).closest('li')).not.toHaveAttribute(
            'data-active',
        );

        fireEvent.pointerLeave(lastTick);
        expect(screen.getByText('b', { selector: '[data-part="name"] *' }).closest('li')).not.toHaveAttribute(
            'data-active',
        );
    });

    /*
     | A run of very many parts lists its 50 largest, in the split's order,
     | and sums the rest into one row and one group of ticks, so a tick
     | redraws at most 51 rows.
     */
    it('lists the 50 largest parts and sums the rest into one row', () => {
        const many = Array.from({ length: 100_000 }, (_, index) => slice(`s${index}`, (index + 1) * 1_000));
        const { container } = render(<TimeSplit slices={many} />);
        const listed = rows();

        expect(listed).toHaveLength(51);
        expect(listed[0]![0]).toBe('s99950');
        expect(listed[49]![0]).toBe('s99999');
        expect(listed[50]![0]).toBe('99,950 more parts');
        expect(container.querySelectorAll('[data-part="tick"]').length).toBe(60);
        expect(counts(ticks(container))['more']).toBeGreaterThan(50);
    });

    /* One part over the 50 is listed by name, as summing it would take a row too. */
    it('lists 51 parts by name, and sums from 52', () => {
        const many = (count: number) => Array.from({ length: count }, (_, index) => slice(`s${index}`, (index + 1) * 1_000));
        const { rerender } = render(<TimeSplit slices={many(51)} />);

        expect(rows()).toHaveLength(51);
        expect(rows().at(-1)![0]).toBe('s50');

        rerender(<TimeSplit slices={many(52)} />);
        expect(rows()).toHaveLength(51);
        expect(rows().at(-1)![0]).toBe('2 more parts');
    });

    /* Ids are meant to be unique: as the run tree keeps a node's first id, the split keeps a slice's. */
    it('keeps the first slice of an id, with no duplicate keys, and lights one row', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { container } = render(
            <TimeSplit slices={[slice('a', MINUTE, { name: 'One' }), slice('a', MINUTE, { name: 'Two' }), slice('b', MINUTE, { name: 'Three' })]} />,
        );

        try {
            expect(rows().map(([name]) => name)).toEqual(['One', 'Three']);
            expect(error).not.toHaveBeenCalled();

            fireEvent.pointerEnter(screen.getByText('One', { selector: '[data-part="name"] *' }).closest('li')!);
            expect(container.querySelectorAll('li[data-active="true"]')).toHaveLength(1);
        } finally {
            error.mockRestore();
        }
    });

    /*
     | A row that goes while the pointer is on it gets no pointerleave, so
     | the split lets go of it itself: nothing stays dimmed, and the part
     | does not light again if it comes back with the pointer elsewhere.
     */
    it('lets go of a pointed-at part when the host drops it, and lights nothing when it comes back', () => {
        const all = [slice('a', MINUTE), slice('b', 2 * MINUTE), slice('c', 3 * MINUTE)];
        const { container, rerender } = render(<TimeSplit slices={all} />);

        fireEvent.pointerEnter(screen.getByText('b', { selector: '[data-part="name"] *' }).closest('li')!);
        expect(container.querySelectorAll('[data-dimmed="true"]').length).toBeGreaterThan(0);

        rerender(<TimeSplit slices={[all[0]!, all[2]!]} />);
        expect(container.querySelectorAll('[data-dimmed="true"]')).toHaveLength(0);
        expect(container.querySelectorAll('li[data-active="true"]')).toHaveLength(0);

        rerender(<TimeSplit slices={all} />);
        expect(container.querySelectorAll('[data-dimmed="true"]')).toHaveLength(0);
        expect(container.querySelectorAll('li[data-active="true"]')).toHaveLength(0);
    });

    it('lets go of a pointed-at part when it falls into the parts summed together', () => {
        const many = Array.from({ length: 52 }, (_, index) => slice(`s${index}`, (index + 10) * 1_000));
        const { container, rerender } = render(<TimeSplit slices={many} />);

        fireEvent.pointerEnter(screen.getByText('s20', { selector: '[data-part="name"] *' }).closest('li')!);
        expect(container.querySelectorAll('[data-dimmed="true"]').length).toBeGreaterThan(0);

        rerender(<TimeSplit slices={many.map((part) => (part.id === 's20' ? { ...part, ms: 1 } : part))} />);
        expect(screen.queryByText('s20', { selector: '[data-part="name"] *' })).toBeNull();
        expect(container.querySelectorAll('[data-dimmed="true"]')).toHaveLength(0);
    });

    /*
     | A host's JSON may send anything where a name goes. #26's guard reads a
     | number as text and anything else as none, and a part whose name then
     | has no text shows its id, as the run tree's cards do.
     */
    it('draws a part whose name is missing, null, a number or an object, its id standing in for a name with no text', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const odd = [
            { id: 'a', ms: MINUTE },
            { id: 'b', name: null, ms: MINUTE },
            { id: 'c', name: 42, ms: MINUTE },
            { id: 'd', name: {}, ms: MINUTE },
            { id: 7, name: '\u200F', ms: MINUTE },
        ] as unknown as TimeSlice[];

        try {
            render(<TimeSplit slices={odd} />);

            expect(rows().map(([name]) => name)).toEqual(['a', 'b', '42', 'd', '7']);
            expect(
                [...document.querySelectorAll('[data-part="name"]')].map((name) => name.getAttribute('title')),
            ).toEqual(['a', 'b', '42', 'd', '7']);
            expect(error).not.toHaveBeenCalled();
        } finally {
            error.mockRestore();
        }
    });

    it('takes the app’s class names', () => {
        const { container } = render(<TimeSplit slices={[]} className="max-w-md" />);

        expect(container.querySelector('[data-slot="time-split"]')).toHaveClass('max-w-md');
    });
});
