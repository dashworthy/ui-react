import type { Table, VisibilityState } from '@tanstack/react-table';
import { Columns3 } from 'lucide-react';
import type { GridRow } from '../../lib/grid/types';
import { Button } from '../button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '../dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip';

type GridColumnsMenuProps = {
    table: Table<GridRow>;
    /**
     * The live column-visibility state. The menu stays open across toggles (see
     * `onSelect` below), so it must re-render when visibility changes to keep its
     * checkboxes in sync. The `table` reference is stable, so reading visibility
     * off it alone would not trigger that re-render — passing the state as a prop
     * does.
     */
    columnVisibility: VisibilityState;
};

/** Column-visibility dropdown, composable into a Toolbar slot. */
export function GridColumnsMenu({
    table,
    columnVisibility,
}: GridColumnsMenuProps) {
    return (
        <DropdownMenu>
            <Tooltip>
                <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" aria-label="Columns">
                            <Columns3 className="size-4" />
                        </Button>
                    </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>Columns</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end">
                {table
                    .getAllLeafColumns()
                    .filter((column) => column.getCanHide())
                    .map((column) => {
                        const isVisible = columnVisibility[column.id] ?? true;

                        return (
                            <DropdownMenuCheckboxItem
                                key={column.id}
                                checked={isVisible}
                                // Keep the menu open so several columns can be toggled at once.
                                onSelect={(event) => event.preventDefault()}
                                // Derive the next state from the live value (checked stays in
                                // sync now that columnVisibility drives a re-render).
                                onCheckedChange={() =>
                                    column.toggleVisibility(!isVisible)
                                }
                            >
                                {String(column.columnDef.header ?? column.id)}
                            </DropdownMenuCheckboxItem>
                        );
                    })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
