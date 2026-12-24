import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GridSchema } from '../../lib/grid/types';
import { TooltipProvider } from '../tooltip';
import { GridColumnsMenu } from './grid-columns-menu';

function fakeTable() {
    return {
        getAllLeafColumns: () => [
            {
                id: 'column_Name',
                getCanHide: () => true,
                toggleVisibility: vi.fn(),
                columnDef: { header: 'Name' },
            },
        ],
    } as never;
}

describe('GridColumnsMenu', () => {
    it('lists hideable columns as checkbox items', async () => {
        render(
            <TooltipProvider>
                <GridColumnsMenu table={fakeTable()} columnVisibility={{}} />
            </TooltipProvider>,
        );
        await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
        expect(
            screen.getByRole('menuitemcheckbox', { name: 'Name' }),
        ).toBeInTheDocument();
    });

    it('lists a schema’s columns but its row key, in order, and asks for the next visibility, staying open', async () => {
        const column = (field: string, header: string, isRowKey = false): GridSchema['columns'][number] => ({
            field,
            header,
            type: 'text',
            pin: 'none',
            is_row_key: isRowKey,
            is_sortable: true,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        });
        const schema: GridSchema = {
            visualization_key: 'grids.users',
            columns: [column('column_id', 'Id', true), column('column_name', 'Name'), column('column_email', 'Email')],
            floating_filters: [],
            default_sorts: [],
        };
        const onColumnVisibilityChange = vi.fn();

        render(
            <TooltipProvider>
                <GridColumnsMenu
                    schema={schema}
                    columnVisibility={{ column_email: false }}
                    onColumnVisibilityChange={onColumnVisibilityChange}
                />
            </TooltipProvider>,
        );
        await userEvent.click(screen.getByRole('button', { name: 'Columns' }));

        const items = screen.getAllByRole('menuitemcheckbox');

        expect(items.map((item) => item.textContent)).toEqual(['Name', 'Email']);
        expect(items[0]).toHaveAttribute('aria-checked', 'true');
        expect(items[1]).toHaveAttribute('aria-checked', 'false');

        await userEvent.click(items[1]);

        const [update] = onColumnVisibilityChange.mock.calls[0];

        expect(update({ column_email: false })).toEqual({ column_email: true });
        expect(screen.getByRole('menu')).toBeInTheDocument();
    });
});
