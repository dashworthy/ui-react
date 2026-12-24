import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { rowKeyField, schemaToColumnDefs } from './schema-to-column-defs';
import type { GridColumnSchema, GridSchema } from './types';

const schema: GridSchema = {
    visualization_key: 'grids.users',
    columns: [
        {
            field: 'column_id',
            header: 'Id',
            type: 'number',
            pin: 'left',
            is_row_key: true,
            is_sortable: true,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        },
        {
            field: 'column_name',
            header: 'Name',
            type: 'text',
            pin: 'none',
            is_row_key: false,
            is_sortable: true,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        },
        {
            field: 'column_updated_at',
            header: 'Updated',
            type: 'datetime',
            pin: 'none',
            is_row_key: false,
            is_sortable: false,
            is_filterable: false,
            is_hidden: true,
            meta: {},
        },
        {
            field: 'column_is_active',
            header: 'Active',
            type: 'boolean',
            pin: 'none',
            is_row_key: false,
            is_sortable: false,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        },
    ],
    floating_filters: [],
    default_sorts: [],
};

describe('schemaToColumnDefs', () => {
    it('maps each schema column to a TanStack ColumnDef keyed by field', () => {
        const defs = schemaToColumnDefs(schema);
        expect(defs.map((d) => d.id)).toEqual([
            'column_id',
            'column_name',
            'column_updated_at',
            'column_is_active',
        ]);
    });

    it('carries sortability and header from the schema', () => {
        const defs = schemaToColumnDefs(schema);
        const name = defs.find((d) => d.id === 'column_name')!;
        const updated = defs.find((d) => d.id === 'column_updated_at')!;
        expect(name.enableSorting).toBe(true);
        expect(updated.enableSorting).toBe(false);
        expect(name.header).toBe('Name');
    });

    it('exposes the row-key field', () => {
        expect(rowKeyField(schema)).toBe('column_id');
    });

    it('disables hiding for the row-key column and allows it for others', () => {
        const defs = schemaToColumnDefs(schema);
        const id = defs.find((d) => d.id === 'column_id')!;
        const name = defs.find((d) => d.id === 'column_name')!;
        expect(id.enableHiding).toBe(false);
        expect(name.enableHiding).toBe(true);
    });

    it('renders boolean cells as Yes/No, and null as an em dash', () => {
        const defs = schemaToColumnDefs(schema);
        const boolCol = defs.find((d) => d.id === 'column_is_active')!;
        const cell = boolCol.cell as (ctx: {
            getValue: () => unknown;
        }) => unknown;
        expect(cell({ getValue: () => true })).toBe('Yes');
        expect(cell({ getValue: () => false })).toBe('No');
        expect(cell({ getValue: () => null })).toBe('—');
    });

    it('sets a plain filterFn on every column so TanStack does not auto-remove server-side filter values', () => {
        // A ColumnFilterValue object has no [0]/[1], so a number column's inferred
        // inNumberRange.autoRemove would strip it from state. A plain fn has no
        // autoRemove, keeping the value. See schema-to-column-defs.tsx.
        const defs = schemaToColumnDefs(schema);

        for (const def of defs) {
            expect(typeof def.filterFn).toBe('function');
        }
    });

    it('carries the source schema column in meta', () => {
        const defs = schemaToColumnDefs(schema);
        const name = defs.find((d) => d.id === 'column_name')!;
        expect(name.meta).toEqual({
            schema: schema.columns.find((c) => c.field === 'column_name'),
        });
    });

    it('falls back to the first column when no column is marked as the row key', () => {
        const noRowKeySchema: GridSchema = {
            ...schema,
            columns: schema.columns.map((c) => ({ ...c, is_row_key: false })),
        };
        expect(rowKeyField(noRowKeySchema)).toBe('column_id');
    });

    it('renders a chip cell as a badge in its severity', () => {
        const badge = renderChip('owner', { severity: { owner: 'danger' } });

        expect(badge).toHaveAttribute('data-slot', 'badge');
        expect(badge).toHaveAttribute('data-severity', 'danger');
        expect(badge).toHaveTextContent('owner');
    });

    it('gives each severity its own style', () => {
        const severities = ['success', 'info', 'warning', 'danger', 'primary', 'secondary', 'contrast'];
        const styles = severities.map(
            (severity) =>
                renderChip(severity, { severity: { [severity]: severity } })?.className,
        );

        expect(new Set(styles).size).toBe(severities.length);
    });

    it('formats a datetime cell in the given timezone', () => {
        const cell = renderCellOf('datetime', '2026-07-01 13:30:00', {}, {
            timeZone: 'Europe/London',
        });

        expect(cell).toHaveTextContent('Jul 1, 2026, 2:30 PM');
    });

    it('shows a value that cannot be read as text as its JSON', () => {
        // JSON can hold an object whose own toString is not a function.
        const value = { toString: 'x' };

        expect(renderCellOf('text', value)).toHaveTextContent('{"toString":"x"}');
        expect(renderChip(value, {})).toHaveTextContent('{"toString":"x"}');
    });

    it("formats a date cell with its column's PHP format", () => {
        const cell = renderCellOf('date', '2026-03-01', { format: 'd/m/Y' });

        expect(cell).toHaveTextContent('01/03/2026');
    });
});

/** A one-column schema of `type` with `meta`. */
function schemaOf(
    type: GridColumnSchema['type'],
    meta: Record<string, unknown> = {},
): GridSchema {
    return {
        ...schema,
        columns: [{ ...schema.columns[1], field: 'column_value', type, meta }],
    };
}

/** Renders the cell a column of `type` and `meta` shows for `value`. */
function renderCellOf(
    type: GridColumnSchema['type'],
    value: unknown,
    meta: Record<string, unknown> = {},
    options?: Parameters<typeof schemaToColumnDefs>[1],
) {
    const [def] = schemaToColumnDefs(schemaOf(type, meta), options);
    const cell = def.cell as (ctx: { getValue: () => unknown }) => ReactNode;

    return render(<>{cell({ getValue: () => value })}</>).container;
}

/** The element a chip cell renders for `value`. */
function renderChip(value: unknown, meta: Record<string, unknown>) {
    return renderCellOf('chip', value, meta).firstElementChild;
}

describe("a column's empty text", () => {
    /** A one-column schema of `type` whose column carries `meta`. */
    const schemaOf = (meta: Record<string, unknown>, type: GridColumnSchema['type'] = 'number'): GridSchema => ({
        visualization_key: 'grids.prices',
        columns: [
            {
                field: 'column_price',
                header: 'Price',
                type,
                pin: 'none',
                is_row_key: false,
                is_sortable: true,
                is_filterable: true,
                is_hidden: false,
                meta,
            },
        ],
        floating_filters: [],
        default_sorts: [],
    });

    /** The default cell of that column for `value`, rendered. */
    const cellOf = (meta: Record<string, unknown>, value: unknown, type?: GridColumnSchema['type']) => {
        const [column] = schemaToColumnDefs(schemaOf(meta, type));
        const cell = column.cell as (context: { getValue: () => unknown }) => ReactNode;

        return render(<>{cell({ getValue: () => value })}</>).container;
    };

    it.each([
        ['null', null],
        ['undefined', undefined],
        ['an empty string', ''],
    ])('shows meta.empty_text, muted, in a cell whose value is %s', (_name, value) => {
        const shown = cellOf({ empty_text: 'No price' }, value);

        expect(shown).toHaveTextContent('No price');
        expect(shown.querySelector('span')).toHaveClass('text-foreground/70');
    });

    it.each([
        ['no empty_text', {}],
        ['an empty_text that is not text', { empty_text: 42 }],
        ['a blank empty_text', { empty_text: '   ' }],
    ])('keeps the em dash for an empty cell with %s', (_name, meta) => {
        expect(cellOf(meta, null).textContent).toBe('—');
    });

    it('shows a value, even 0 or false, rather than the empty text', () => {
        expect(cellOf({ empty_text: 'No price' }, 0).textContent).toBe('0');
        expect(cellOf({ empty_text: 'Not set' }, false, 'boolean').textContent).toBe('No');
    });

    it.each([
        ['null', null],
        ['missing', undefined],
    ])('renders the cells of a text column whose meta is %s', (_name, meta) => {
        const broken = meta as unknown as Record<string, unknown>;

        expect(cellOf(broken, 'Ada', 'text').textContent).toBe('Ada');
        expect(cellOf(broken, null, 'text').textContent).toBe('—');
    });

    it('shows the empty text as text, never as markup', () => {
        const shown = cellOf({ empty_text: '<b>none</b>' }, null);

        expect(shown.textContent).toBe('<b>none</b>');
        expect(shown.querySelector('b')).toBeNull();
    });
});

describe("a number column's format", () => {
    const DOLLARS = { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6 };

    /** The text of a `type` cell for `value`, in a column whose meta is `meta`. */
    const textOf = (meta: Record<string, unknown>, value: unknown, type: GridColumnSchema['type'] = 'number') => {
        const [column] = schemaToColumnDefs({
            visualization_key: 'grids.prices',
            columns: [
                {
                    field: 'column_price',
                    header: 'Input per 1M tokens',
                    type,
                    pin: 'none',
                    is_row_key: false,
                    is_sortable: true,
                    is_filterable: true,
                    is_hidden: false,
                    meta,
                },
            ],
            floating_filters: [],
            default_sorts: [],
        });
        const cell = column.cell as (context: { getValue: () => unknown }) => ReactNode;

        return render(<>{cell({ getValue: () => value })}</>).container.textContent;
    };

    it.each([
        [0.075, '$0.075'],
        [0, '$0.00'],
        [1234.5, '$1,234.50'],
        [15, '$15.00'],
        [0.00015, '$0.00015'],
        [0.123456, '$0.123456'],
        [-2.5, '-$2.50'],
    ])('draws %s as %s under meta.number_format', (value, shown) => {
        expect(textOf({ number_format: DOLLARS }, value)).toBe(shown);
    });

    it('draws a number the database sent as text, as a decimal column does, by the format too', () => {
        expect(textOf({ number_format: DOLLARS }, '0.075000')).toBe('$0.075');
        expect(textOf({ number_format: DOLLARS }, ' 1234.5 ')).toBe('$1,234.50');
        expect(textOf({ number_format: DOLLARS }, '1e3')).toBe('$1,000.00');
    });

    it('draws a number column with no format as it did', () => {
        expect(textOf({}, 15)).toBe('15');
        expect(textOf({}, 0.075)).toBe('0.075');
    });

    it.each([
        ['a value that is no number', 'n/a', 'n/a'],
        ['a value that is blank text', ' ', ' '],
        ['a value that is not finite', Number.POSITIVE_INFINITY, 'Infinity'],
        ['a value that is not a number', Number.NaN, 'NaN'],
        ['text that is not finite', '1e999', '1e999'],
        ['a hexadecimal text', '0x10', '0x10'],
        ['a boolean', true, 'true'],
    ])('draws %s as its plain text', (_name, value, shown) => {
        expect(textOf({ number_format: DOLLARS }, value)).toBe(shown);
    });

    it.each([
        ['options Intl refuses', { style: 'currency' }],
        ['a currency Intl refuses', { style: 'currency', currency: 'dollars' }],
        ['fraction digits Intl refuses', { maximumFractionDigits: 200 }],
        ['a format that is text', '0.00'],
        ['a format that is a list', ['currency']],
        ['a format that is null', null],
    ])('draws the plain number under %s', (_name, format) => {
        expect(textOf({ number_format: format }, 0.075)).toBe('0.075');
    });

    it('keeps the empty text and the em dash for an empty cell', () => {
        expect(textOf({ number_format: DOLLARS, empty_text: 'No price' }, null)).toBe('No price');
        expect(textOf({ number_format: DOLLARS }, null)).toBe('—');
    });

    it('formats only a number column', () => {
        expect(textOf({ number_format: DOLLARS }, 15, 'text')).toBe('15');
    });
});
