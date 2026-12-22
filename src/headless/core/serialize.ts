import { SortOperator } from './operators';
import type {
  Filter,
  FilterPayload,
  FilterSet,
  FilterSetPayload,
  Sort,
  VisualizationFilterPayload,
  VisualizationSortPayload,
} from './types';

export function serializeFilter<TFields extends object>(filter: Filter<TFields>): FilterPayload<TFields> {
  return { field: filter.field, value: filter.value ?? null, filter_operator: filter.operator };
}

export function serializeFilterSet<TFields extends object>(set: FilterSet<TFields>): FilterSetPayload<TFields> {
  return { filters: set.filters.map((f) => serializeFilter(f)), filter_set_operator: set.operator };
}

export function serializeFilterSets<TFields extends object>(sets: FilterSet<TFields>[]): VisualizationFilterPayload<TFields> {
  return { filter_sets: sets.map((s) => serializeFilterSet(s)) };
}

export function serializeSorts<TFields extends object>(sorts: Sort<TFields>[]): VisualizationSortPayload<TFields> {
  return {
    sorts: sorts
      .filter((s) => s.operator !== SortOperator.None)
      .map((s) => ({ field: s.field, sort_operator: s.operator })),
  };
}
