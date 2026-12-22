import type { RowSelectionState } from '@tanstack/react-table';
import { useCallback, useMemo, useState } from 'react';
import type { GridRow } from './types';

/**
 * The retained rows once the visible rows and the selection are taken in: a
 * selected visible row replaces its kept object, and a deselected row is
 * dropped. Answers null when nothing changes, so a caller can store the
 * result during render without looping. The map is copied only on the first
 * change.
 */
function retainedRowsOf<Row extends GridRow>(
    retained: ReadonlyMap<string, Row>,
    rows: Row[],
    rowSelection: RowSelectionState,
    keyField: string,
): ReadonlyMap<string, Row> | null {
    let next: Map<string, Row> | null = null;

    for (const id of retained.keys()) {
        if (!rowSelection[id]) {
            next ??= new Map(retained);
            next.delete(id);
        }
    }

    for (const row of rows) {
        const id = String(row[keyField]);

        if (rowSelection[id] && (next ?? retained).get(id) !== row) {
            next ??= new Map(retained);
            next.set(id, row);
        }
    }

    return next;
}

/**
 * The selection without the given rows, matched by their key. Answers the
 * same object when none of them is selected, so deselecting rows that are not
 * selected changes nothing.
 */
function withoutRows(
    rowSelection: RowSelectionState,
    rows: readonly GridRow[],
    keyField: string,
): RowSelectionState {
    let next: RowSelectionState | null = null;

    for (const row of rows) {
        const id = String(row[keyField]);

        if (Object.hasOwn(next ?? rowSelection, id)) {
            next ??= { ...rowSelection };
            delete next[id];
        }
    }

    return next ?? rowSelection;
}

/**
 * Row selection that survives paging: the grid only holds the current page's
 * rows, so each selected row's object is kept when it is seen, and a row
 * selected on an earlier page is answered from that store until deselected.
 * The visible row wins, so a refetched row is never stale.
 *
 * A row must keep its identity while it is unchanged (as a response's rows
 * do): the store is updated during render whenever a selected row is a new
 * object, so rows rebuilt on every render would never settle.
 *
 * `deselect(rows)` drops rows from the selection by their key, wherever they
 * were selected, so a host that deleted them stops seeing them as selected.
 * Rows without the key field are ignored, with no warning. It is one function
 * while the key field stays.
 */
export function useRetainedSelection<Row extends GridRow>(
    rows: Row[],
    keyField: string,
) {
    const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
    const [retained, setRetained] = useState<ReadonlyMap<string, Row>>(
        () => new Map(),
    );

    const nextRetained = retainedRowsOf(retained, rows, rowSelection, keyField);

    if (nextRetained !== null) {
        setRetained(nextRetained);
    }

    const selectedRows = useMemo(
        () =>
            Object.keys(rowSelection)
                .filter((id) => rowSelection[id])
                .map(
                    (id) =>
                        rows.find((row) => String(row[keyField]) === id) ??
                        retained.get(id),
                )
                .filter((row): row is Row => row !== undefined),
        [rowSelection, rows, keyField, retained],
    );

    const deselect = useCallback(
        (gone: readonly GridRow[]) =>
            setRowSelection((selection) =>
                withoutRows(selection, gone, keyField),
            ),
        [keyField],
    );

    return { rowSelection, setRowSelection, selectedRows, deselect };
}
