import { flexRender } from '@tanstack/react-table';
import type { Table } from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { ConfirmToView } from '../confirm-to-view';
import type { GridRow } from '../../lib/grid/types';
import type { FetchStatus } from '../../lib/use-visualization-data';
import { cn } from '../../lib/utils';
import { Button } from '../button';
import { Skeleton } from '../skeleton';
import { TableBody, TableCell, TableRow } from '../table';

/** The id of a selectable grid's checkbox column. */
export const SELECT_COLUMN_ID = 'select';

/** The id of the last column of a grid with a row menu, which holds each row's ⋯ button. */
export const ROW_MENU_COLUMN_ID = 'row-menu';

/** Keeps a click or key in a cell from reaching the row, which would open it. */
const stayInCell = (event: { stopPropagation: () => void }) => event.stopPropagation();

/**
 * Insets the table's first and last columns, so cell text sits off the box's
 * edges: a widget card's (the card's padding, moved onto the table) or a
 * page grid's own border. Whichever cell is first takes it, checkbox or not.
 */
export const CELL_INSET = 'first:pl-6 last:pr-6';

/**
 * Stripes every grid's body rows with a tint lighter than the gray header.
 * Hover is raised above the stripe so a striped row still changes under the
 * pointer, and a selected row stays solid muted, apart from both stripes.
 */
const BODY_ROW_STRIPES = 'even:bg-muted/40 hover:bg-muted/70';

type Props<Row extends GridRow = GridRow> = {
    table: Table<GridRow>;
    /**
     * What takes the body's place: skeleton rows while `loading`, the
     * failure with a Retry when `failed`, and a button to confirm when
     * `locked` (the data endpoint answered 423). `ready` shows the rows.
     */
    status: FetchStatus;
    onRetry: () => void;
    /** Opens a row; omit it and rows stay inert, with no tab stop. */
    onRowClick?: (row: Row) => void;
    /**
     * What takes "No results."'s place when there are no rows, such as a
     * page's empty state and its add button, in one cell across every
     * column. The caller decides when it applies: ManagedDataGrid passes it
     * only while nothing narrows the rows. Loading, failed and locked keep
     * their own states. Null, false or left out, "No results.".
     */
    empty?: ReactNode;
};

/** Whether `empty` renders anything: null, undefined and booleans draw nothing. */
const hasEmpty = (empty: ReactNode) =>
    empty !== undefined && empty !== null && typeof empty !== 'boolean';

/**
 * A grid's body: skeleton rows while loading, a button to confirm when the
 * data endpoint wants a fresh confirmation, the failure with a Retry, the
 * `empty` slot or "No results.", or the rows. A row opens on click or
 * Enter/Space when `onRowClick` is given; a click on the selection checkbox
 * never opens it, and neither does a click or a key in the row menu's cell,
 * its menu included, which React's events reach through the menu's portal.
 *
 * It reads its rows and columns from `table`, which stays one object while
 * its state changes, so the React Compiler must not memoize it: memoized, it
 * would keep the rows it first read while `table` stayed the same.
 */
export function GridTableBody<Row extends GridRow = GridRow>({
    table,
    status,
    onRetry,
    onRowClick,
    empty,
}: Props<Row>) {
    'use no memo';

    const colCount = table.getVisibleLeafColumns().length;
    const rows = table.getRowModel().rows;

    return (
        <TableBody>
            {status === 'loading' ? (
                Array.from({ length: 5 }).map((_, index) => (
                    <TableRow key={`skeleton-${index}`}>
                        {Array.from({
                            length: colCount,
                        }).map((__, cell) => (
                            <TableCell
                                key={`skeleton-cell-${cell}`}
                                className={CELL_INSET}
                            >
                                <Skeleton className="h-4 w-full" />
                            </TableCell>
                        ))}
                    </TableRow>
                ))
            ) : status === 'locked' ? (
                <TableRow>
                    <TableCell
                        colSpan={colCount}
                        className={cn('h-24', CELL_INSET)}
                    >
                        <ConfirmToView />
                    </TableCell>
                </TableRow>
            ) : status === 'failed' ? (
                <TableRow>
                    <TableCell
                        colSpan={colCount}
                        className={cn('h-24 text-center', CELL_INSET)}
                    >
                        <p className="text-sm text-destructive">
                            Failed to load data.
                        </p>
                        <Button
                            variant="outline"
                            size="sm"
                            className="mt-2"
                            onClick={() => onRetry()}
                        >
                            Retry
                        </Button>
                    </TableCell>
                </TableRow>
            ) : rows.length === 0 && hasEmpty(empty) ? (
                // Not a row: the pointer does not tint it, and its words may wrap.
                <TableRow className="hover:bg-transparent">
                    <TableCell
                        colSpan={colCount}
                        className={cn('h-24 whitespace-normal', CELL_INSET)}
                    >
                        {empty}
                    </TableCell>
                </TableRow>
            ) : rows.length === 0 ? (
                <TableRow>
                    <TableCell
                        colSpan={colCount}
                        className={cn(
                            'h-24 text-center text-sm text-muted-foreground',
                            CELL_INSET,
                        )}
                    >
                        No results.
                    </TableCell>
                </TableRow>
            ) : (
                rows.map((row) => (
                    <TableRow
                        key={row.id}
                        data-state={
                            row.getIsSelected() ? 'selected' : undefined
                        }
                        className={cn(
                            BODY_ROW_STRIPES,
                            onRowClick && 'cursor-pointer',
                        )}
                        tabIndex={onRowClick ? 0 : undefined}
                        onClick={
                            onRowClick
                                ? () => onRowClick(row.original as Row)
                                : undefined
                        }
                        onKeyDown={
                            onRowClick
                                ? (event) => {
                                      if (
                                          event.key !== 'Enter' &&
                                          event.key !== ' '
                                      ) {
                                          return;
                                      }

                                      event.preventDefault();
                                      onRowClick(row.original as Row);
                                  }
                                : undefined
                        }
                    >
                        {row.getVisibleCells().map((cell) => (
                            <TableCell
                                key={cell.id}
                                className={cn(
                                    CELL_INSET,
                                    cell.column.id === ROW_MENU_COLUMN_ID &&
                                        'w-px py-0 text-right',
                                )}
                                /*
                                 * Selection is its own gesture: ticking the
                                 * checkbox must not also open the row. Nor
                                 * may the row menu, by pointer or key.
                                 */
                                onClick={
                                    cell.column.id === SELECT_COLUMN_ID ||
                                    cell.column.id === ROW_MENU_COLUMN_ID
                                        ? stayInCell
                                        : undefined
                                }
                                onKeyDown={
                                    cell.column.id === ROW_MENU_COLUMN_ID
                                        ? stayInCell
                                        : undefined
                                }
                            >
                                {flexRender(
                                    cell.column.columnDef.cell,
                                    cell.getContext(),
                                )}
                            </TableCell>
                        ))}
                    </TableRow>
                ))
            )}
        </TableBody>
    );
}
