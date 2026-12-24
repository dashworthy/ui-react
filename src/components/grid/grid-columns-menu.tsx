import type { OnChangeFn, Table, VisibilityState } from '@tanstack/react-table';
import { Columns3 } from 'lucide-react';
import type { GridRow, GridSchema } from '../../lib/grid/types';
import { Button } from '../button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '../dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip';

type GridColumnsMenuProps = {
    /**
     * The live column-visibility state. The menu stays open across toggles (see
     * `onSelect` below), so it must re-render when visibility changes to keep its
     * checkboxes in sync. The `table` reference is stable, so reading visibility
     * off it alone would not trigger that re-render — passing the state as a prop
     * does.
     */
    columnVisibility: VisibilityState;
} & (
    | {
          /** The table whose hideable columns it lists; each toggle goes through the table. */
          table: Table<GridRow>;
          schema?: undefined;
          onColumnVisibilityChange?: undefined;
      }
    | {
          table?: undefined;
          /**
           * Without a table, as beside a `GridTable`: the schema whose columns it
           * lists, all but the row key, in the schema's order.
           */
          schema: GridSchema;
          /** Asked for the next visibility on each toggle, as an update of the state it is applied to. */
          onColumnVisibilityChange: OnChangeFn<VisibilityState>;
      }
);

/** One column the menu lists: its id, its name, and how to show or hide it. */
type MenuColumn = { id: string; label: string; show: (visible: boolean) => void };

/** The columns the menu lists, from the table, or from the schema when there is none. */
function menuColumnsOf(props: GridColumnsMenuProps): MenuColumn[] {
    if (props.table) {
        return props.table
            .getAllLeafColumns()
            .filter((column) => column.getCanHide())
            .map((column) => ({
                id: column.id,
                label: String(column.columnDef.header ?? column.id),
                show: (visible) => column.toggleVisibility(visible),
            }));
    }

    const { onColumnVisibilityChange } = props;

    return props.schema.columns
        .filter((column) => !column.is_row_key)
        .map((column) => ({
            id: column.field,
            // As the table's column is named: a schema read from the server may send no header.
            label: String(column.header ?? column.field),
            show: (visible) =>
                onColumnVisibilityChange((old) => ({ ...old, [column.field]: visible })),
        }));
}

/** Column-visibility dropdown, composable into a Toolbar slot. */
export function GridColumnsMenu(props: GridColumnsMenuProps) {
    const { columnVisibility } = props;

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
                {menuColumnsOf(props).map((column) => {
                    const isVisible = columnVisibility[column.id] ?? true;

                    return (
                        <DropdownMenuCheckboxItem
                            key={column.id}
                            checked={isVisible}
                            // Keep the menu open so several columns can be toggled at once.
                            onSelect={(event) => event.preventDefault()}
                            // Derive the next state from the live value (checked stays in
                            // sync now that columnVisibility drives a re-render).
                            onCheckedChange={() => column.show(!isVisible)}
                        >
                            {column.label}
                        </DropdownMenuCheckboxItem>
                    );
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
