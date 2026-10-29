import type { ColumnDef } from '@tanstack/react-table';
import type { GridColumnSchema, GridRow, GridSchema } from './types';

/** Render a cell value by column type. Booleans show Yes/No; null shows an em dash. */
function renderCell(
    value: unknown,
    type: GridColumnSchema['type'],
): React.ReactNode {
    if (value === null || value === undefined) {
        return '—';
    }

    if (type === 'boolean') {
        return value ? 'Yes' : 'No';
    }

    return String(value);
}

export function schemaToColumnDefs(schema: GridSchema): ColumnDef<GridRow>[] {
    return schema.columns.map((column): ColumnDef<GridRow> => ({
        id: column.field,
        accessorKey: column.field,
        header: column.header,
        enableSorting: column.is_sortable,
        enableHiding: !column.is_row_key,
        cell: ({ getValue }) => renderCell(getValue(), column.type),
        // Filtering is server-side (manualFiltering), so this predicate never runs.
        // Its purpose is to stop TanStack from inferring a built-in filterFn whose
        // `autoRemove` would strip our ColumnFilterValue object — notably a number
        // column's inNumberRange, which treats the object's absent [0]/[1] as empty
        // and silently drops the filter from state. A plain fn has no autoRemove.
        filterFn: () => true,
        meta: { schema: column },
    }));
}

export function rowKeyField(schema: GridSchema): string {
    const key = schema.columns.find((c) => c.is_row_key);

    return key ? key.field : schema.columns[0].field;
}
