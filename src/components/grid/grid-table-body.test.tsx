import { createTable, getCoreRowModel } from '@tanstack/react-table';
import type { ColumnDef, Table as TableInstance } from '@tanstack/react-table';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GridRow } from '../../lib/grid/types';
import { renderWithAdapter } from '../../test-support';
import { Table } from '../table';
import { GridTableBody, SELECT_COLUMN_ID } from './grid-table-body';

const columns: ColumnDef<GridRow>[] = [
    { id: 'name', accessorKey: 'name', header: 'Name' },
];

/** A selection column whose cell is a plain button, standing in for the checkbox. */
const selectColumn: ColumnDef<GridRow> = {
    id: SELECT_COLUMN_ID,
    header: 'Select',
    cell: () => <button type="button">Tick</button>,
};

/**
 * A table over the rows, built the way useReactTable builds one, without the
 * hook the React Compiler cannot memoize. Harness builds a fresh table on
 * every render, so a test that re-renders it loses the table's state.
 */
function tableOf(
    rows: GridRow[],
    tableColumns: ColumnDef<GridRow>[],
): TableInstance<GridRow> {
    const table = createTable<GridRow>({
        data: rows,
        columns: tableColumns,
        getCoreRowModel: getCoreRowModel(),
        getRowId: (row) => String(row.id),
        state: {},
        onStateChange: () => {},
        renderFallbackValue: null,
    });
    table.setOptions((options) => ({ ...options, state: table.initialState }));

    return table;
}

function Harness({
    rows,
    tableColumns = columns,
    ...props
}: { rows: GridRow[]; tableColumns?: ColumnDef<GridRow>[] } & Omit<
    Parameters<typeof GridTableBody>[0],
    'table'
>) {
    return (
        <Table>
            <GridTableBody table={tableOf(rows, tableColumns)} {...props} />
        </Table>
    );
}

describe('GridTableBody', () => {
    it('shows skeleton rows while loading', () => {
        render(<Harness rows={[]} status="loading" onRetry={vi.fn()} />);

        expect(screen.getAllByRole('row')).toHaveLength(5);
    });

    it('offers a retry when the data failed', async () => {
        const onRetry = vi.fn();
        render(<Harness rows={[]} status="failed" onRetry={onRetry} />);

        await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

        expect(screen.getByText('Failed to load data.')).toBeInTheDocument();
        expect(onRetry).toHaveBeenCalled();
    });

    it('asks for a confirmation, with no retry, when the data is locked', () => {
        renderWithAdapter(
            <Harness rows={[]} status="locked" onRetry={vi.fn()} />,
        );

        expect(
            screen.getByText('Confirm your password to see this.'),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Retry' }),
        ).not.toBeInTheDocument();
    });

    it('says when there are no results', () => {
        render(<Harness rows={[]} status="ready" onRetry={vi.fn()} />);

        expect(screen.getByText('No results.')).toBeInTheDocument();
    });

    it('shows `empty` in place of "No results.", across every column, in a row the pointer does not tint', () => {
        render(
            <Harness
                rows={[]}
                tableColumns={[selectColumn, ...columns]}
                status="ready"
                onRetry={vi.fn()}
                empty={<p>Nothing listed yet</p>}
            />,
        );

        const cell = screen.getByText('Nothing listed yet').closest('td');

        expect(screen.queryByText('No results.')).not.toBeInTheDocument();
        expect(cell).toHaveAttribute('colspan', '2');
        // The table's cells keep to one line; the slot's words may wrap.
        expect(cell).toHaveClass('whitespace-normal');
        expect(cell?.closest('tr')).toHaveClass('hover:bg-transparent');
    });

    it('shows the rows, not `empty`, when there are rows', () => {
        render(
            <Harness
                rows={[{ id: 1, name: 'Ada' }]}
                status="ready"
                onRetry={vi.fn()}
                empty={<p>Nothing listed yet</p>}
            />,
        );

        expect(screen.getByText('Ada')).toBeInTheDocument();
        expect(screen.queryByText('Nothing listed yet')).not.toBeInTheDocument();
    });

    it.each(['loading', 'failed', 'locked'] as const)(
        'never shows `empty` while %s',
        (status) => {
            renderWithAdapter(
                <Harness
                    rows={[]}
                    status={status}
                    onRetry={vi.fn()}
                    empty={<p>Nothing listed yet</p>}
                />,
            );

            expect(
                screen.queryByText('Nothing listed yet'),
            ).not.toBeInTheDocument();
        },
    );

    it('opens a row on Enter when rows can be opened', async () => {
        const onRowClick = vi.fn();
        render(
            <Harness
                rows={[{ id: 1, name: 'Ada' }]}
                status="ready"
                onRetry={vi.fn()}
                onRowClick={onRowClick}
            />,
        );

        screen.getByText('Ada').closest('tr')!.focus();
        await userEvent.keyboard('{Enter}');

        expect(onRowClick).toHaveBeenCalledWith({ id: 1, name: 'Ada' });
    });

    it('does not open a row from a click on its selection cell', async () => {
        const onRowClick = vi.fn();
        render(
            <Harness
                rows={[{ id: 1, name: 'Ada' }]}
                tableColumns={[selectColumn, ...columns]}
                status="ready"
                onRetry={vi.fn()}
                onRowClick={onRowClick}
            />,
        );

        await userEvent.click(screen.getByRole('button', { name: 'Tick' }));

        expect(onRowClick).not.toHaveBeenCalled();

        await userEvent.click(screen.getByText('Ada'));

        expect(onRowClick).toHaveBeenCalledWith({ id: 1, name: 'Ada' });
    });

    it('gives rows no tab stop when they cannot be opened', () => {
        render(
            <Harness
                rows={[{ id: 1, name: 'Ada' }]}
                status="ready"
                onRetry={vi.fn()}
            />,
        );

        expect(screen.getByText('Ada').closest('tr')).not.toHaveAttribute(
            'tabindex',
        );
    });
});
