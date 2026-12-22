// Hooks
export { useFilterSetBuilder } from './headless/hooks/useFilterSetBuilder';
export type { UseFilterSetBuilderOptions, UseFilterSetBuilderResult } from './headless/hooks/useFilterSetBuilder';
export { useFilterSetManager } from './headless/hooks/useFilterSetManager';
export type { UseFilterSetManagerOptions, UseFilterSetManagerResult } from './headless/hooks/useFilterSetManager';
export { useSortManager } from './headless/hooks/useSortManager';
export type { UseSortManagerOptions, UseSortManagerResult } from './headless/hooks/useSortManager';

// Operators (enums as values + value arrays)
export {
  FilterOperator,
  FilterSetOperator,
  SortOperator,
  FILTER_OPERATORS,
  FILTER_SET_OPERATORS,
  SORT_OPERATORS,
} from './headless/core/operators';

// Types
export type {
  AnyFields,
  FieldKey,
  FilterValue,
  FilterInput,
  SortInput,
  Filter,
  FilterSet,
  Sort,
  FilterPayload,
  FilterSetPayload,
  VisualizationFilterPayload,
  SortPayload,
  VisualizationSortPayload,
} from './headless/core/types';

// Pure helpers (advanced / headless use)
export { createFilter, createFilterSet, createSort } from './headless/core/factory';
export { serializeFilter, serializeFilterSet, serializeFilterSets, serializeSorts } from './headless/core/serialize';
