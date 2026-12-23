import { FilterOperator } from './operators';
import type { FilterInput, FilterValue } from './types';

interface UsersGridFields {
  'column_ID': number;
  'column_Name': string;
}

// `satisfies` checks assignability WITHOUT declaring a local (so `noUnusedLocals` stays happy).

// A number field's value is number | number[].
5 satisfies FilterValue<UsersGridFields, 'column_ID'>;
[1, 2, 3] satisfies FilterValue<UsersGridFields, 'column_ID'>;

// @ts-expect-error — a string is not assignable to a number field's value.
'nope' satisfies FilterValue<UsersGridFields, 'column_ID'>;

// FilterInput correlates field with value.
({ field: 'column_Name', operator: FilterOperator.Contains, value: 'acme' }) satisfies FilterInput<UsersGridFields>;

// @ts-expect-error — number value on a string field.
({ field: 'column_Name', operator: FilterOperator.Contains, value: 123 }) satisfies FilterInput<UsersGridFields>;

// Headless default: value is unknown, field is any string.
({ field: 'anything', operator: FilterOperator.Equals, value: { whatever: true } }) satisfies FilterInput<Record<string, unknown>>;
