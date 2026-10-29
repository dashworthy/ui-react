import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GridColumnSchema } from '../../lib/grid/types';
import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import { ColumnFilter } from './column-filter';

const textColumn: GridColumnSchema = {
    field: 'column_name',
    header: 'Name',
    type: 'text',
    pin: 'none',
    is_row_key: false,
    is_sortable: true,
    is_filterable: true,
    is_hidden: false,
    meta: {},
};

describe('ColumnFilter (wrapper)', () => {
    it('opens the filter-set editor when the trigger is clicked', async () => {
        render(
            <ColumnFilter
                column={textColumn}
                value={undefined}
                onChange={vi.fn()}
            />,
        );
        expect(screen.queryByPlaceholderText(/value/i)).not.toBeInTheDocument();
        await userEvent.click(
            screen.getByRole('button', { name: /filter name/i }),
        );
        expect(
            await screen.findByPlaceholderText(/value/i),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: /apply/i }),
        ).toBeInTheDocument();
    });

    it('commits the applied set and closes the popover', async () => {
        const onChange = vi.fn();
        render(
            <ColumnFilter
                column={textColumn}
                value={undefined}
                onChange={onChange}
            />,
        );
        await userEvent.click(
            screen.getByRole('button', { name: /filter name/i }),
        );
        await userEvent.type(
            await screen.findByPlaceholderText(/value/i),
            'acme',
        );
        await userEvent.click(screen.getByRole('button', { name: /apply/i }));
        expect(onChange).toHaveBeenCalledWith({
            setOperator: FilterSetOperator.And,
            filters: [{ operator: FilterOperator.Contains, value: 'acme' }],
        });
        await waitFor(() =>
            expect(
                screen.queryByPlaceholderText(/value/i),
            ).not.toBeInTheDocument(),
        );
    });

    it('clears the filter and closes the popover', async () => {
        const onChange = vi.fn();
        render(
            <ColumnFilter
                column={textColumn}
                value={{
                    setOperator: FilterSetOperator.And,
                    filters: [
                        { operator: FilterOperator.Contains, value: 'x' },
                    ],
                }}
                onChange={onChange}
            />,
        );
        await userEvent.click(
            screen.getByRole('button', { name: /filter name/i }),
        );
        await userEvent.click(
            await screen.findByRole('button', { name: /clear/i }),
        );
        expect(onChange).toHaveBeenCalledWith(undefined);
        await waitFor(() =>
            expect(
                screen.queryByRole('button', { name: /clear/i }),
            ).not.toBeInTheDocument(),
        );
    });

    it('discards abandoned edits when the popover reopens', async () => {
        const onChange = vi.fn();
        render(
            <ColumnFilter
                column={textColumn}
                value={{
                    setOperator: FilterSetOperator.And,
                    filters: [
                        { operator: FilterOperator.Contains, value: 'x' },
                    ],
                }}
                onChange={onChange}
            />,
        );
        await userEvent.click(
            screen.getByRole('button', { name: /filter name/i }),
        );
        const input = await screen.findByPlaceholderText(/value/i);
        await userEvent.clear(input);
        await userEvent.type(input, 'abandoned');
        await userEvent.keyboard('{Escape}');
        expect(onChange).not.toHaveBeenCalled();
        await userEvent.click(
            screen.getByRole('button', { name: /filter name/i }),
        );
        expect(await screen.findByPlaceholderText(/value/i)).toHaveValue('x');
    });

    it('marks the trigger blue when a filter set is committed', () => {
        render(
            <ColumnFilter
                column={textColumn}
                value={{
                    setOperator: FilterSetOperator.And,
                    filters: [
                        { operator: FilterOperator.Contains, value: 'x' },
                    ],
                }}
                onChange={vi.fn()}
            />,
        );
        expect(
            screen.getByRole('button', { name: /filter name/i }).className,
        ).toContain('text-blue-500');
    });

    it('marks the trigger muted when no filter is committed', () => {
        render(
            <ColumnFilter
                column={textColumn}
                value={undefined}
                onChange={vi.fn()}
            />,
        );
        expect(
            screen.getByRole('button', { name: /filter name/i }).className,
        ).toContain('text-muted-foreground');
    });

    /*
     * The same standard the grid's other icon-only controls hold to: hovering
     * names the control. The header cell sits outside the Toolbar, so the
     * provider has to come from the component itself.
     */
    it('names itself with a tooltip on hover', async () => {
        render(
            <ColumnFilter
                column={textColumn}
                value={undefined}
                onChange={vi.fn()}
            />,
        );

        await userEvent.hover(
            screen.getByRole('button', { name: /filter name/i }),
        );

        expect(await screen.findAllByText('Filter Name')).not.toHaveLength(0);
    });
});
