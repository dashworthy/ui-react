import { FilterOperator } from '../core/operators';
import { useFilterSetBuilder } from './useFilterSetBuilder';

interface UsersGridFields {
  'column_users.id': number;
  'column_users.name': string;
}

declare const builder: ReturnType<typeof useFilterSetBuilder<UsersGridFields>>;

// Correct value type for the field.
builder.addFilter({ field: 'column_users.id', operator: FilterOperator.In, value: [1, 2, 3] });

// @ts-expect-error — string value on a number field.
builder.addFilter({ field: 'column_users.id', operator: FilterOperator.Equals, value: 'nope' });

// @ts-expect-error — unknown field.
builder.addFilter({ field: 'column_users.unknown', operator: FilterOperator.Equals, value: 1 });
