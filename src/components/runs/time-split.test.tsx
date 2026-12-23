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

/** The strip's ticks, as the slice id each is coloured for (`''` for an empty tick). */
const ticks = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('[data-slot="time-split-strip"] [data-part="tick"]')].map(
        (tick) => tick.dataset.slice ?? '',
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

    it('gives a part with any time at least 1%, so no time spent reads as none', () => {
        render(<TimeSplit slices={[slice('Working', 994 * MINUTE), slice('a', 3 * MINUTE), slice('b', 3 * MINUTE)]} />);

        expect(rows().map(([, , share]) => share)).toEqual(['98%', '1%', '1%']);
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
     | for: a person's turn in the warning colour, a wait in the muted one,
     | work in the info colour; commands take a chart colour of their own.
     */
    it('colours a part by its kind, and parts with no kind with the chart colours in order', () => {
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

        expect(swatches).toEqual([
            'bg-warning',
            'bg-muted-foreground',
            'bg-chart-4',
            'bg-info',
            'bg-chart-1',
            'bg-chart-2',
            'bg-chart-3',
            'bg-chart-4',
            'bg-chart-5',
            'bg-chart-1/60',
        ]);

        const gateTick = container.querySelector<HTMLElement>('[data-part="tick"][data-slice="Needs you"]')!;

        expect(gateTick).toHaveClass('bg-warning');
    });

    /* A newer server may send a kind this library does not know, or a host a key of a plain object: drawn as no kind, not dropped. */
    it('draws a part of a kind it does not know as one with no kind, in the chart colours', () => {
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
        expect(
            [...container.querySelectorAll<HTMLElement>('[data-part="swatch"]')].map((swatch) =>
                [...swatch.classList].find((name) => name.startsWith('bg-')),
            ),
        ).toEqual(['bg-info', 'bg-chart-1', 'bg-chart-2']);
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

    it('takes the app’s class names', () => {
        const { container } = render(<TimeSplit slices={[]} className="max-w-md" />);

        expect(container.querySelector('[data-slot="time-split"]')).toHaveClass('max-w-md');
    });
});
