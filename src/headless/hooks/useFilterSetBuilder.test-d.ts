import { FilterOperator } from '../core/operators';
import { useFilterSetBuilder } from './useFilterSetBuilder';

interface UsersGridFields {
  'column_ID': number;
  'column_Name': string;
}

declare const builder: ReturnType<typeof useFilterSetBuilder<UsersGridFields>>;

// Correct value type for the field.
builder.addFilter({ field: 'column_ID', operator: FilterOperator.In, value: [1, 2, 3] });

// @ts-expect-error — string value on a number field.
builder.addFilter({ field: 'column_ID', operator: FilterOperator.Equals, value: 'nope' });

// @ts-expect-error — unknown field.
builder.addFilter({ field: 'column_Unknown', operator: FilterOperator.Equals, value: 1 });
