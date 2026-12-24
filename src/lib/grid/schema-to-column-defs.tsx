import type { ColumnDef } from '@tanstack/react-table';
import { Badge } from '../../components/badge';
import type { BadgeVariant } from '../../components/badge';
import { cellText, chipSeverity, formatDateCell, formatNumberCell } from './cell-format';
import type { Severity } from './cell-format';
import type { GridColumnSchema, GridRow, GridSchema } from './types';

/** The Badge variant each chip severity is drawn with (colours from the theme). */
const SEVERITY_VARIANT: Record<Severity, BadgeVariant> = {
    success: 'success',
    info: 'info',
    warning: 'warning',
    danger: 'destructive',
    primary: 'default',
    secondary: 'secondary',
    contrast: 'contrast',
};

/** How a grid's cells are shown. */
export type ColumnDefOptions = {
    /** The IANA zone date and time cells are shown in (the adapter's `timezone`); UTC when absent. */
    timeZone?: string;
};

/** A column's `meta.empty_text`, when it is text that is not blank. A schema with no meta, or a null one, has none. */
function emptyTextOf(meta: GridColumnSchema['meta'] | null | undefined): string | null {
    const text = meta?.empty_text;

    return typeof text === 'string' && text.trim() !== '' ? text : null;
}

/**
 * Render a cell value by column type. Booleans show Yes/No; a chip is a badge
 * in its value's severity; a date, datetime or time is formatted in
 * `timeZone` (see `formatDateCell`); a number by its column's
 * `meta.number_format` (see `formatNumberCell`). An empty cell (null, undefined or an
 * empty string) shows the column's `meta.empty_text` in muted text, and
 * without one, null shows an em dash.
 */
function renderCell(
    value: unknown,
    column: GridColumnSchema,
    { timeZone }: ColumnDefOptions,
): React.ReactNode {
    const emptyText = emptyTextOf(column.meta);

    if (emptyText !== null && (value === null || value === undefined || value === '')) {
        // Muted, but darker than text-muted-foreground, which falls under 4.5:1 on a hovered or selected row.
        return <span className="text-foreground/70">{emptyText}</span>;
    }

    if (value === null || value === undefined) {
        return '—';
    }

    if (column.type === 'boolean') {
        return value ? 'Yes' : 'No';
    }

    if (column.type === 'chip') {
        const severity = chipSeverity(value, column.meta);

        return (
            <Badge variant={SEVERITY_VARIANT[severity]} data-severity={severity}>
                {cellText(value)}
            </Badge>
        );
    }

    if (column.type === 'date' || column.type === 'datetime' || column.type === 'time') {
        return formatDateCell(value, column.type, {
            timeZone,
            format: column.meta.format,
        });
    }

    if (column.type === 'number') {
        return formatNumberCell(value, column.meta?.number_format);
    }

    return cellText(value);
}

export function schemaToColumnDefs(
    schema: GridSchema,
    options: ColumnDefOptions = {},
): ColumnDef<GridRow>[] {
    return schema.columns.map((column): ColumnDef<GridRow> => ({
        id: column.field,
        accessorKey: column.field,
        header: column.header,
        enableSorting: column.is_sortable,
        enableHiding: !column.is_row_key,
        cell: ({ getValue }) => renderCell(getValue(), column, options),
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
