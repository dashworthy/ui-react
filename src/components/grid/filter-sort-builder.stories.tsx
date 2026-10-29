import type { Meta, StoryObj } from '@storybook/react-vite';
import { FilterOperator, FilterSetOperator, SortOperator } from '@dashworthy/visualizations-react';
import { fn } from 'storybook/test';

import type { FloatingFilterSchema, GridColumnSchema } from '../../lib/grid/types';
import { FilterSortBuilder } from './filter-sort-builder';

const CREATED = 'floating_filter_Created At';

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

const columns = [
    column('column_name', 'Name', 'text'),
    column('column_email', 'Email', 'text'),
    column('column_role', 'Role', 'text'),
    column('column_logins', 'Logins', 'number'),
    column('column_active', 'Active', 'boolean'),
];

const floatingFilters: FloatingFilterSchema[] = [
    { field: CREATED, header: 'Created At', type: 'date_range', meta: {} },
];

const meta = {
    title: 'Grid/FilterSortBuilder',
    component: FilterSortBuilder,
    parameters: { layout: 'centered' },
    args: {
        columns,
        floatingFilters,
        value: { filterSets: [], sorts: [] },
        onApply: fn(),
        onCancel: fn(),
    },
    decorators: [
        (Story) => (
            <div className="flex h-[640px] w-[560px] flex-col rounded-md border">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof FilterSortBuilder>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

/** (Name contains "Ada" OR Role is Admin) AND Logins > 10, created in the last 30 days. */
export const MixedSets: Story = {
    args: {
        value: {
            filterSets: [
                {
                    filter_set_operator: FilterSetOperator.Or,
                    filters: [
                        { field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains },
                        { field: 'column_role', value: 'Admin', filter_operator: FilterOperator.Equals },
                    ],
                },
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [
                        { field: 'column_logins', value: 10, filter_operator: FilterOperator.GreaterThan },
                        { field: CREATED, value: '-30 days', filter_operator: FilterOperator.GreaterThanOrEqualTo },
                    ],
                },
            ],
            sorts: [],
        },
    },
};

/** A floating field compared on its own inside a Match any set. */
export const FloatingConditions: Story = {
    args: {
        value: {
            filterSets: [
                {
                    filter_set_operator: FilterSetOperator.Or,
                    filters: [
                        { field: CREATED, value: '-7 days', filter_operator: FilterOperator.GreaterThanOrEqualTo },
                        { field: 'column_active', value: false, filter_operator: FilterOperator.Equals },
                    ],
                },
            ],
            sorts: [],
        },
    },
};

export const MultiSort: Story = {
    args: {
        initialTab: 'sort',
        value: {
            filterSets: [],
            sorts: [
                { field: 'column_role', sort_operator: SortOperator.Asc },
                { field: 'column_logins', sort_operator: SortOperator.Desc },
                { field: 'column_name', sort_operator: SortOperator.Asc },
            ],
        },
    },
};

/** A condition with no value yet: Apply waits, and says why. */
export const Incomplete: Story = {
    args: {
        value: {
            filterSets: [
                {
                    filter_set_operator: FilterSetOperator.And,
                    filters: [{ field: 'column_name', value: '', filter_operator: FilterOperator.Contains }],
                },
            ],
            sorts: [],
        },
    },
};

/** As a chart or metric's settings: date fields only, no Sort tab. */
export const DatesOnly: Story = {
    args: { columns: [], showSort: false },
};
