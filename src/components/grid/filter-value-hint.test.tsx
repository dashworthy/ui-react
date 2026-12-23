import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FilterOperator, FilterSetOperator } from '../../headless';
import type { FilterSetPayload } from '../../headless';
import type { ColumnFilterSet, GridColumnSchema } from '../../lib/grid/types';
import { renderWithAdapter } from '../../test-support';
import { FilterSetEditor } from './filter-set-editor';
import { FilterSortBuilder } from './filter-sort-builder';

/*
 | A committed value a column's box cannot hold, such as a quick filter's
 | `equals null` ("Not set"), is kept and shown in words: "(none)". A text or
 | number box shows it as its placeholder. A Yes/No select shows it as its own
 | placeholder, not "Any". A date input draws no placeholder, so the words are
 | drawn beside it, and describe it.
 */

const column = (field: string, header: string, type: GridColumnSchema['type']): GridColumnSchema => ({
    field,
    header,
    type,
    pin: 'none',
    is_row_key: false,
    is_sortable: true,
    is_filterable: true,
    is_hidden: false,
    meta: {},
});

const verified = column('column_verified', 'Verified', 'boolean');
const due = column('column_due', 'Due', 'date');
const columns = [column('column_name', 'Name', 'text'), verified, due];

const notSet: ColumnFilterSet = { setOperator: FilterSetOperator.And, filters: [{ operator: FilterOperator.Equals, value: null }] };

const one = (field: string): FilterSetPayload[] => [
    { filter_set_operator: FilterSetOperator.And, filters: [{ field, value: null, filter_operator: FilterOperator.Equals }] },
];

function renderEditor(col: GridColumnSchema, value: ColumnFilterSet | undefined) {
    render(<FilterSetEditor column={col} value={value} onApply={vi.fn()} onClear={() => {}} />);
}

function renderBuilder(filterSets: FilterSetPayload[]) {
    renderWithAdapter(
        <FilterSortBuilder columns={columns} floatingFilters={[]} value={{ filterSets, sorts: [] }} onApply={vi.fn()} onCancel={() => {}} />,
    );
}

describe('a kept value the box cannot hold, on a boolean or date column', () => {
    it('shows "(none)" in the popover\'s Yes/No select, not "Any"', () => {
        renderEditor(verified, notSet);

        expect(screen.getByRole('combobox', { name: 'Filter value' })).toHaveTextContent('(none)');
    });

    it('shows "(none)" in Advanced\'s Yes/No select, and Apply stays open', () => {
        renderBuilder(one('column_verified'));

        expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
        expect(screen.getByRole('combobox', { name: 'Filter value' })).toHaveTextContent('(none)');
    });

    it('draws "(none)" beside the popover\'s date input, which draws no placeholder, and describes the input with it', () => {
        renderEditor(due, notSet);

        const input = screen.getByLabelText('Filter value');

        expect(input).toHaveAttribute('type', 'date');
        expect(screen.getByText('(none)')).toBeInTheDocument();
        expect(input).toHaveAccessibleDescription('(none)');
    });

    it('draws "(none)" beside Advanced\'s date input too', () => {
        renderBuilder(one('column_due'));

        expect(screen.getByLabelText('Filter value')).toHaveAttribute('type', 'date');
        expect(screen.getByLabelText('Filter value')).toHaveAccessibleDescription('(none)');
    });

    it('draws nothing beside a date input, and keeps "Any" in a Yes/No select, when no value is kept', () => {
        renderEditor(due, undefined);
        expect(screen.queryByText('(none)')).not.toBeInTheDocument();
        expect(screen.getByLabelText('Filter value')).not.toHaveAccessibleDescription();
    });

    it('keeps "Any" as the Yes/No placeholder when no value is kept', () => {
        renderEditor(verified, undefined);

        expect(screen.getByRole('combobox', { name: 'Filter value' })).toHaveTextContent('Any');
    });
});
