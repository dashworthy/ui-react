import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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
});
