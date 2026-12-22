import { useCallback, useReducer, useRef } from 'react';
import { createFilter, createFilterSet } from '../core/factory';
import { createId } from '../core/ids';
import { FilterSetOperator } from '../core/operators';
import type { FilterOperator } from '../core/operators';
import {
  addFilterToSet,
  clearFiltersInSet,
  removeFilterFromSet,
  setSetOperatorOnSet,
  updateFilterInSet,
} from '../core/reducer';
import type { FilterPatch } from '../core/reducer';
import { serializeFilterSet } from '../core/serialize';
import type {
  AnyFields,
  FieldKey,
  Filter,
  FilterInput,
  FilterSet,
  FilterSetPayload,
  FilterValue,
} from '../core/types';

export interface UseFilterSetBuilderOptions<TFields extends object = AnyFields> {
  initialFilters?: FilterInput<TFields>[];
  initialOperator?: FilterSetOperator;
  generateId?: () => string;
}

export interface UseFilterSetBuilderResult<TFields extends object = AnyFields> {
  filterSet: FilterSet<TFields>;
  filters: Filter<TFields>[];
  operator: FilterSetOperator;
  addFilter<K extends FieldKey<TFields>>(input: { field: K; operator: FilterOperator; value?: FilterValue<TFields, K> }): string;
  updateFilter<K extends FieldKey<TFields>>(id: string, patch: { field?: K; operator?: FilterOperator; value?: FilterValue<TFields, K> }): void;
  removeFilter(id: string): void;
  clearFilters(): void;
  setOperator(operator: FilterSetOperator): void;
  reset(): void;
  toPayload(): FilterSetPayload<TFields>;
}

type Action<TFields extends object> =
  | { type: 'add'; filter: Filter<TFields> }
  | { type: 'update'; id: string; patch: FilterPatch<TFields> }
  | { type: 'remove'; id: string }
  | { type: 'clear' }
  | { type: 'setOperator'; operator: FilterSetOperator }
  | { type: 'reset'; state: FilterSet<TFields> };

function reducer<TFields extends object>(state: FilterSet<TFields>, action: Action<TFields>): FilterSet<TFields> {
  switch (action.type) {
    case 'add':
      return addFilterToSet(state, action.filter);
    case 'update':
      return updateFilterInSet(state, action.id, action.patch);
    case 'remove':
      return removeFilterFromSet(state, action.id);
    case 'clear':
      return clearFiltersInSet(state);
    case 'setOperator':
      return setSetOperatorOnSet(state, action.operator);
    case 'reset':
      return action.state;
  }
}

export function useFilterSetBuilder<TFields extends object = AnyFields>(
  options: UseFilterSetBuilderOptions<TFields> = {},
): UseFilterSetBuilderResult<TFields> {
  const { initialFilters, initialOperator = FilterSetOperator.And, generateId = createId } = options;

  const initialRef = useRef<FilterSet<TFields> | null>(null);
  if (initialRef.current === null) {
    initialRef.current = createFilterSet<TFields>(
      {
        operator: initialOperator,
        filters: (initialFilters ?? []).map((f) => createFilter<TFields>(f, generateId)),
      },
      generateId,
    );
  }

  const [state, dispatch] = useReducer(
    (s: FilterSet<TFields>, a: Action<TFields>) => reducer(s, a),
    initialRef.current,
  );

  const addFilter = useCallback(
    <K extends FieldKey<TFields>>(input: { field: K; operator: FilterOperator; value?: FilterValue<TFields, K> }): string => {
      const filter = createFilter<TFields>(input, generateId);
      dispatch({ type: 'add', filter });
      return filter.id;
    },
    [generateId],
  );

  const updateFilter = useCallback(
    <K extends FieldKey<TFields>>(id: string, patch: { field?: K; operator?: FilterOperator; value?: FilterValue<TFields, K> }): void => {
      dispatch({ type: 'update', id, patch });
    },
    [],
  );

  const removeFilter = useCallback((id: string) => dispatch({ type: 'remove', id }), []);
  const clearFilters = useCallback(() => dispatch({ type: 'clear' }), []);
  const setOperator = useCallback((operator: FilterSetOperator) => dispatch({ type: 'setOperator', operator }), []);
  const reset = useCallback(() => dispatch({ type: 'reset', state: initialRef.current as FilterSet<TFields> }), []);
  const toPayload = useCallback(() => serializeFilterSet(state), [state]);

  return {
    filterSet: state,
    filters: state.filters,
    operator: state.operator,
    addFilter,
    updateFilter,
    removeFilter,
    clearFilters,
    setOperator,
    reset,
    toPayload,
  };
}
