import { createId } from './ids';
import { FilterSetOperator } from './operators';
import type { FilterOperator, SortOperator } from './operators';
import type { FieldKey, Filter, FilterSet, FilterValue, Sort } from './types';

export function createFilter<TFields extends object>(
  input: { field: FieldKey<TFields>; operator: FilterOperator; value?: FilterValue<TFields> },
  generateId: () => string = createId,
): Filter<TFields> {
  return {
    id: generateId(),
    field: input.field,
    operator: input.operator,
    value: input.value ?? null,
  };
}

export function createFilterSet<TFields extends object>(
  input: { operator?: FilterSetOperator; filters?: Filter<TFields>[] } = {},
  generateId: () => string = createId,
): FilterSet<TFields> {
  return {
    id: generateId(),
    operator: input.operator ?? FilterSetOperator.And,
    filters: input.filters ?? [],
  };
}

export function createSort<TFields extends object>(
  input: { field: FieldKey<TFields>; operator: SortOperator },
): Sort<TFields> {
  return { field: input.field, operator: input.operator };
}
