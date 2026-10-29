import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FloatingRangeValue } from '../../lib/grid/floating-range-format';
import type { FloatingFilterSchema } from '../../lib/grid/types';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { FloatingFilterSidebar } from './floating-filter-sidebar';

// The host's timezone, as the adapter hands it to the sidebar; unset is the browser's own.
const page: { props: { timezone?: string } } = { props: {} };

const createdAt: FloatingFilterSchema = {
    field: 'floating_filter_Created At',
    header: 'Created At',
    type: 'date_range',
    meta: {},
};

const updatedAt: FloatingFilterSchema = {
    field: 'floating_filter_Updated At',
    header: 'Updated At',
    type: 'date_range',
    meta: {},
};

function renderSidebar({
    floatingFilters = [createdAt],
    values = {},
}: {
    floatingFilters?: FloatingFilterSchema[];
    values?: Record<string, FloatingRangeValue>;
} = {}) {
    const onChange = vi.fn();
    const onClearAll = vi.fn();
    const onClose = vi.fn();
    const utils = renderWithAdapter(
        <FloatingFilterSidebar
            floatingFilters={floatingFilters}
            values={values}
            onChange={onChange}
            onClearAll={onClearAll}
            onClose={onClose}
        />,
        testAdapter({
            timezone:
                page.props.timezone ??
                Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
    );

    return { ...utils, onChange, onClearAll, onClose };
}

afterEach(() => {
    vi.useRealTimers();
    page.props = {};
});

describe('FloatingFilterSidebar', () => {
    it('renders the filter header and an "Any date" trigger when empty', () => {
        renderSidebar();

        expect(screen.getByText('Created At')).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: /any date/i }),
        ).toBeInTheDocument();
        expect(screen.queryByText(/pick a range/i)).not.toBeInTheDocument();
    });

    /*
     | The panel is a box like the table's: bordered and rounded, a fixed
     | width beside the table from md up and full width stacked above it
     | below, kept in view while the page scrolls.
     */
    it('renders as a bordered, rounded box beside the table', () => {
        renderSidebar();
        const panel = screen.getByRole('complementary', { name: 'Filters' });

        expect(panel).toHaveClass(
            'rounded-md',
            'border',
            'w-full',
            'md:w-64',
            'shrink-0',
            'md:sticky',
            'md:top-0',
            'md:self-start',
        );
        expect(panel).not.toHaveClass('border-r');
    });

    describe('header', () => {
        it('heads the panel with Filters on the table header’s gray', () => {
            renderSidebar();
            const heading = screen.getByRole('heading', { name: 'Filters' });

            expect(heading.closest('header')).toHaveClass(
                'bg-muted',
                'border-b',
                'h-10',
            );
        });

        it('shows no count and no Clear all while no filter is set', () => {
            renderSidebar();

            expect(
                screen.queryByTestId('filters-active-count'),
            ).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Clear all' }),
            ).not.toBeInTheDocument();
        });

        it('counts the set filters', () => {
            renderSidebar({
                floatingFilters: [createdAt, updatedAt],
                values: {
                    'floating_filter_Created At': { from: '2026-07-01' },
                    'floating_filter_Updated At': {},
                },
            });

            expect(
                screen.getByTestId('filters-active-count'),
            ).toHaveTextContent(/^1 active$/);
        });

        it('clears every filter in one change with Clear all', async () => {
            const { onClearAll, onChange } = renderSidebar({
                floatingFilters: [createdAt, updatedAt],
                values: {
                    'floating_filter_Created At': { from: '2026-07-01' },
                    'floating_filter_Updated At': { to: '2026-07-09' },
                },
            });

            await userEvent.click(
                screen.getByRole('button', { name: 'Clear all' }),
            );

            expect(onClearAll).toHaveBeenCalledTimes(1);
            expect(onChange).not.toHaveBeenCalled();
        });

        it('closes the panel with its close button', async () => {
            const { onClose } = renderSidebar();

            await userEvent.click(
                screen.getByRole('button', { name: 'Close filters' }),
            );

            expect(onClose).toHaveBeenCalledTimes(1);
        });
    });

    describe('a date filter', () => {
        it('marks a set filter with a dot read as "active"', () => {
            renderSidebar({
                floatingFilters: [createdAt, updatedAt],
                values: {
                    'floating_filter_Created At': { from: '2026-07-01' },
                },
            });

            const set = screen.getByRole('group', { name: /Created At/ });
            const unset = screen.getByRole('group', { name: /Updated At/ });

            expect(within(set).getByText('active')).toHaveClass('sr-only');
            expect(within(unset).queryByText('active')).not.toBeInTheDocument();
        });

        it('shows the formatted range on the trigger', () => {
            renderSidebar({
                values: {
                    'floating_filter_Created At': {
                        from: '2026-07-01',
                        to: '2026-07-16',
                    },
                },
            });

            expect(
                screen.getByRole('button', {
                    name: /Jul 1, 2026 – Jul 16, 2026/,
                }),
            ).toBeInTheDocument();
        });

        it('clears just that filter from its inline button, without opening the picker', async () => {
            const { onChange } = renderSidebar({
                floatingFilters: [createdAt, updatedAt],
                values: {
                    'floating_filter_Created At': {
                        from: '2026-07-01',
                        to: '2026-07-16',
                    },
                },
            });

            expect(
                screen.queryByRole('button', { name: 'Clear Updated At' }),
            ).not.toBeInTheDocument();
            await userEvent.click(
                screen.getByRole('button', { name: 'Clear Created At' }),
            );

            expect(onChange).toHaveBeenCalledTimes(1);
            expect(onChange).toHaveBeenCalledWith(
                'floating_filter_Created At',
                {},
            );
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        });

        it('shows two months in the picker', async () => {
            renderSidebar();

            await userEvent.click(
                screen.getByRole('button', { name: /any date/i }),
            );

            expect(await screen.findAllByRole('grid')).toHaveLength(2);
        });

        it('extends a started range by clicking a day in the calendar', async () => {
            const { onChange } = renderSidebar({
                values: {
                    'floating_filter_Created At': { from: '2026-07-01' },
                },
            });

            await userEvent.click(
                screen.getByRole('button', { name: /Jul 1, 2026/ }),
            );
            // The first month is the `from` month (July 2026); pick the 15th.
            const [july] = await screen.findAllByRole('grid');
            const day15 = Array.from(july.querySelectorAll('button')).find(
                (button) => button.textContent === '15',
            )!;
            await userEvent.click(day15);

            expect(onChange).toHaveBeenCalledWith(
                'floating_filter_Created At',
                {
                    from: '2026-07-01',
                    to: '2026-07-15',
                },
            );
        });

        it('turns a rolling range into fixed dates once a day is picked in the calendar', async () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date('2026-07-16T12:00:00Z'));
            page.props = { timezone: 'UTC' };
            const { onChange } = renderSidebar({
                values: { 'floating_filter_Created At': { days: 7 } },
            });

            await userEvent.click(
                screen.getByRole('button', { name: 'Last 7 days' }),
            );
            const [july] = await screen.findAllByRole('grid');
            const day20 = Array.from(july.querySelectorAll('button')).find(
                (button) => button.textContent === '20',
            )!;
            await userEvent.click(day20);

            expect(onChange.mock.lastCall).toStrictEqual([
                'floating_filter_Created At',
                { from: '2026-07-10', to: '2026-07-20' },
            ]);
        });

        it('clears the range from the picker', async () => {
            const { onChange } = renderSidebar({
                values: {
                    'floating_filter_Created At': {
                        from: '2026-07-01',
                        to: '2026-07-16',
                    },
                },
            });

            await userEvent.click(
                screen.getByRole('button', { name: /Jul 1, 2026 –/ }),
            );
            await userEvent.click(
                screen.getByRole('button', { name: 'Clear' }),
            );
            expect(onChange).toHaveBeenCalledWith(
                'floating_filter_Created At',
                {},
            );
        });
    });

    /*
     | Today, Last 7 days and Last 30 days store a day count and roll; This
     | month and This year store dates worked out when picked, from today in
     | the app's timezone: 03:00 UTC on 2 March is still 1 March in New York.
     */
    describe('presets', () => {
        async function pickPreset(label: string) {
            const utils = renderSidebar();
            await userEvent.click(
                screen.getByRole('button', { name: /any date/i }),
            );
            await userEvent.click(
                await screen.findByRole('button', { name: label }),
            );

            return utils;
        }

        it.each([
            ['Today', { days: 1 }],
            ['Last 7 days', { days: 7 }],
            ['Last 30 days', { days: 30 }],
            ['This month', { from: '2026-03-01', to: '2026-03-01' }],
            ['This year', { from: '2026-01-01', to: '2026-03-01' }],
        ])('sets %s in the app timezone', async (label, value) => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date('2026-03-02T03:00:00Z'));
            page.props = { timezone: 'America/New_York' };

            const { onChange } = await pickPreset(label);

            expect(onChange).toHaveBeenCalledWith(
                'floating_filter_Created At',
                value,
            );
        });

        it('closes the picker once a preset is picked', async () => {
            await pickPreset('Today');

            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Last 7 days' }),
            ).not.toBeInTheDocument();
        });

        it('shows the preset the value holds as selected', async () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date('2026-07-16T12:00:00Z'));
            page.props = { timezone: 'UTC' };
            renderSidebar({
                values: { 'floating_filter_Created At': { days: 7 } },
            });

            await userEvent.click(
                screen.getByRole('button', { name: 'Last 7 days' }),
            );

            const presets = within(
                await screen.findByRole('group', { name: 'Presets' }),
            );

            expect(
                presets.getByRole('button', { name: 'Last 7 days' }),
            ).toHaveAttribute('aria-pressed', 'true');
            expect(
                presets.getByRole('button', { name: 'Today' }),
            ).toHaveAttribute('aria-pressed', 'false');
        });
    });

    it('fails visible on an unsupported filter type', () => {
        renderSidebar({
            floatingFilters: [
                {
                    field: 'floating_filter_Status',
                    header: 'Status',
                    type: 'select' as unknown as FloatingFilterSchema['type'],
                    meta: {},
                },
            ],
        });

        expect(
            screen.getByText('Unsupported filter type: select'),
        ).toBeInTheDocument();
    });
});
