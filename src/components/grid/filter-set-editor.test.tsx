import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GridColumnSchema } from '../../lib/grid/types';
import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import { FilterSetEditor } from './filter-set-editor';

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

const numberColumn: GridColumnSchema = {
    ...textColumn,
    field: 'amount',
    header: 'Amount',
    type: 'number',
};

const booleanColumn: GridColumnSchema = {
    ...textColumn,
    field: 'is_active',
    header: 'Active',
    type: 'boolean',
};

const noop = () => {};

describe('FilterSetEditor', () => {
    it('renders one blank condition with the Match selector always present', () => {
        render(
            <FilterSetEditor
                column={textColumn}
                value={undefined}
                onApply={noop}
                onClear={noop}
            />,
        );
        expect(screen.getAllByPlaceholderText(/value/i)).toHaveLength(1);
        expect(
            screen.getByRole('combobox', { name: /combine filters/i }),
        ).toBeInTheDocument();
    });

    it('renders a divider between each pair of conditions', async () => {
        const { container } = render(
            <FilterSetEditor
                column={textColumn}
                value={undefined}
                onApply={noop}
                onClear={noop}
            />,
        );
        expect(
            container.querySelectorAll('[data-slot="separator-root"]'),
        ).toHaveLength(0);
        await userEvent.click(
            screen.getByRole('button', { name: /add filter/i }),
        );
        expect(
            container.querySelectorAll('[data-slot="separator-root"]'),
        ).toHaveLength(1);
    });

    it('commits a single condition on Apply', async () => {
        const onApply = vi.fn();
        render(
            <FilterSetEditor
                column={textColumn}
                value={undefined}
                onApply={onApply}
                onClear={noop}
            />,
        );
        await userEvent.type(screen.getByPlaceholderText(/value/i), 'acme');
        await userEvent.click(screen.getByRole('button', { name: /apply/i }));
        expect(onApply).toHaveBeenCalledWith({
            setOperator: FilterSetOperator.And,
            filters: [{ operator: FilterOperator.Contains, value: 'acme' }],
        });
    });

    it('applies on Enter in a value input', async () => {
        const onApply = vi.fn();
        render(
            <FilterSetEditor
                column={textColumn}
                value={undefined}
                onApply={onApply}
                onClear={noop}
            />,
        );
        await userEvent.type(
            screen.getByPlaceholderText(/value/i),
            'acme{enter}',
        );
        expect(onApply).toHaveBeenCalledWith({
            setOperator: FilterSetOperator.And,
            filters: [{ operator: FilterOperator.Contains, value: 'acme' }],
        });
    });

    it('adds a condition, shows the Match selector, and commits Match Any as OR', async () => {
        const onApply = vi.fn();
        render(
            <FilterSetEditor
                column={textColumn}
                value={undefined}
                onApply={onApply}
                onClear={noop}
            />,
        );
        await userEvent.click(
            screen.getByRole('button', { name: /add filter/i }),
        );
        const inputs = screen.getAllByPlaceholderText(/value/i);
        expect(inputs).toHaveLength(2);
        await userEvent.type(inputs[0], 'a');
        await userEvent.type(inputs[1], 'b');

        const combine = screen.getByRole('combobox', {
            name: /combine filters/i,
        });
        await userEvent.click(combine);
        await userEvent.click(
            await screen.findByRole('option', { name: /match any/i }),
        );

        await userEvent.click(screen.getByRole('button', { name: /apply/i }));
        expect(onApply).toHaveBeenCalledWith({
            setOperator: FilterSetOperator.Or,
            filters: [
                { operator: FilterOperator.Contains, value: 'a' },
                { operator: FilterOperator.Contains, value: 'b' },
            ],
        });
    });

    it('removes a condition, leaving the Match selector present', async () => {
        render(
            <FilterSetEditor
                column={textColumn}
                value={undefined}
                onApply={noop}
                onClear={noop}
            />,
        );
        await userEvent.click(
            screen.getByRole('button', { name: /add filter/i }),
        );
        expect(screen.getAllByPlaceholderText(/value/i)).toHaveLength(2);
        expect(
            screen.getByRole('combobox', { name: /combine filters/i }),
        ).toBeInTheDocument();

        const removeButtons = screen.getAllByRole('button', {
            name: /remove filter/i,
        });
        await userEvent.click(removeButtons[0]);
        expect(screen.getAllByPlaceholderText(/value/i)).toHaveLength(1);
        expect(
            screen.getByRole('combobox', { name: /combine filters/i }),
        ).toBeInTheDocument();
    });

    it('leaves one blank condition when the last is removed (never zero)', async () => {
        render(
            <FilterSetEditor
                column={textColumn}
                value={{
                    setOperator: FilterSetOperator.And,
                    filters: [
                        { operator: FilterOperator.Contains, value: 'x' },
                    ],
                }}
                onApply={noop}
                onClear={noop}
            />,
        );
        const input = screen.getByPlaceholderText(/value/i);
        expect(input).toHaveValue('x');
        await userEvent.click(
            screen.getByRole('button', { name: /remove filter/i }),
        );
        const remaining = screen.getAllByPlaceholderText(/value/i);
        expect(remaining).toHaveLength(1);
        expect(remaining[0]).toHaveValue('');
    });

    it('drops empty conditions on Apply', async () => {
        const onApply = vi.fn();
        render(
            <FilterSetEditor
                column={textColumn}
                value={undefined}
                onApply={onApply}
                onClear={noop}
            />,
        );
        await userEvent.click(
            screen.getByRole('button', { name: /add filter/i }),
        );
        const inputs = screen.getAllByPlaceholderText(/value/i);
        await userEvent.type(inputs[0], 'acme');
        // inputs[1] left blank
        await userEvent.click(screen.getByRole('button', { name: /apply/i }));
        expect(onApply).toHaveBeenCalledWith({
            setOperator: FilterSetOperator.And,
            filters: [{ operator: FilterOperator.Contains, value: 'acme' }],
        });
    });

    it('applies undefined when every condition is empty', async () => {
        const onApply = vi.fn();
        render(
            <FilterSetEditor
                column={textColumn}
                value={undefined}
                onApply={onApply}
                onClear={noop}
            />,
        );
        await userEvent.type(screen.getByPlaceholderText(/value/i), '   ');
        await userEvent.click(screen.getByRole('button', { name: /apply/i }));
        expect(onApply).toHaveBeenCalledWith(undefined);
    });

    it('calls onClear when Clear is clicked', async () => {
        const onClear = vi.fn();
        render(
            <FilterSetEditor
                column={textColumn}
                value={{
                    setOperator: FilterSetOperator.And,
                    filters: [
                        { operator: FilterOperator.Contains, value: 'x' },
                    ],
                }}
                onApply={noop}
                onClear={onClear}
            />,
        );
        await userEvent.click(screen.getByRole('button', { name: /clear/i }));
        expect(onClear).toHaveBeenCalledTimes(1);
    });

    it('seeds rows and the Match selector from a committed multi-condition set', () => {
        render(
            <FilterSetEditor
                column={textColumn}
                value={{
                    setOperator: FilterSetOperator.Or,
                    filters: [
                        { operator: FilterOperator.Contains, value: 'x' },
                        { operator: FilterOperator.Contains, value: 'y' },
                    ],
                }}
                onApply={noop}
                onClear={noop}
            />,
        );
        const inputs = screen.getAllByPlaceholderText(/value/i);
        expect(inputs.map((i) => (i as HTMLInputElement).value)).toEqual([
            'x',
            'y',
        ]);
        expect(
            screen.getByRole('combobox', { name: /combine filters/i }),
        ).toHaveTextContent(/match any/i);
    });

    it('coerces a number condition to a number on Apply', async () => {
        const onApply = vi.fn();
        render(
            <FilterSetEditor
                column={numberColumn}
                value={undefined}
                onApply={onApply}
                onClear={noop}
            />,
        );
        await userEvent.type(screen.getByPlaceholderText(/value/i), '42');
        await userEvent.click(screen.getByRole('button', { name: /apply/i }));
        expect(onApply).toHaveBeenCalledWith({
            setOperator: FilterSetOperator.And,
            filters: [{ operator: FilterOperator.Equals, value: 42 }],
        });
        expect(onApply.mock.calls.at(-1)?.[0].filters[0].value).toBe(42);
    });

    it('commits a boolean Yes selection as true', async () => {
        const onApply = vi.fn();
        render(
            <FilterSetEditor
                column={booleanColumn}
                value={undefined}
                onApply={onApply}
                onClear={noop}
            />,
        );
        const valueSelect = screen.getByRole('combobox', {
            name: /filter value/i,
        });
        await userEvent.click(valueSelect);
        await userEvent.click(
            await screen.findByRole('option', { name: 'Yes' }),
        );
        await userEvent.click(screen.getByRole('button', { name: /apply/i }));
        expect(onApply).toHaveBeenCalledWith({
            setOperator: FilterSetOperator.And,
            filters: [{ operator: FilterOperator.Equals, value: true }],
        });
    });
});
