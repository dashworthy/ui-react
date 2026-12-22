import { useCallback, useReducer, useRef } from 'react';
import { createFilter, createFilterSet } from '../core/factory';
import { createId } from '../core/ids';
import { FilterSetOperator } from '../core/operators';
import type { FilterOperator } from '../core/operators';
import {
  addFilterSet,
  addFilterToSet,
  removeFilterFromSet,
  removeFilterSet,
  setSetOperatorOnSet,
  updateFilterInSet,
  updateFilterSet,
} from '../core/reducer';
import type { FilterPatch } from '../core/reducer';
import { serializeFilterSets } from '../core/serialize';
import type {
  AnyFields,
  FieldKey,
  Filter,
  FilterInput,
  FilterSet,
  FilterValue,
  VisualizationFilterPayload,
} from '../core/types';

export interface UseFilterSetManagerOptions<TFields extends object = AnyFields> {
  initialFilterSets?: Array<{ operator?: FilterSetOperator; filters?: FilterInput<TFields>[] }>;
  generateId?: () => string;
}

export interface UseFilterSetManagerResult<TFields extends object = AnyFields> {
  filterSets: FilterSet<TFields>[];
  addFilterSet(input?: { operator?: FilterSetOperator; filters?: FilterInput<TFields>[] }): string;
  removeFilterSet(setId: string): void;
  clear(): void;
  reset(): void;
  addFilter<K extends FieldKey<TFields>>(setId: string, input: { field: K; operator: FilterOperator; value?: FilterValue<TFields, K> }): string;
  updateFilter<K extends FieldKey<TFields>>(setId: string, filterId: string, patch: { field?: K; operator?: FilterOperator; value?: FilterValue<TFields, K> }): void;
  removeFilter(setId: string, filterId: string): void;
  setSetOperator(setId: string, operator: FilterSetOperator): void;
  toPayload(): VisualizationFilterPayload<TFields>;
}

type Action<TFields extends object> =
  | { type: 'addFilterSet'; set: FilterSet<TFields> }
  | { type: 'removeFilterSet'; setId: string }
  | { type: 'clear' }
  | { type: 'reset'; state: FilterSet<TFields>[] }
  | { type: 'addFilter'; setId: string; filter: Filter<TFields> }
  | { type: 'updateFilter'; setId: string; filterId: string; patch: FilterPatch<TFields> }
  | { type: 'removeFilter'; setId: string; filterId: string }
  | { type: 'setSetOperator'; setId: string; operator: FilterSetOperator };

function reducer<TFields extends object>(state: FilterSet<TFields>[], action: Action<TFields>): FilterSet<TFields>[] {
  switch (action.type) {
    case 'addFilterSet':
      return addFilterSet(state, action.set);
    case 'removeFilterSet':
      return removeFilterSet(state, action.setId);
    case 'clear':
      return [];
    case 'reset':
      return action.state;
    case 'addFilter':
      return updateFilterSet(state, action.setId, (s) => addFilterToSet(s, action.filter));
    case 'updateFilter':
      return updateFilterSet(state, action.setId, (s) => updateFilterInSet(s, action.filterId, action.patch));
    case 'removeFilter':
      return updateFilterSet(state, action.setId, (s) => removeFilterFromSet(s, action.filterId));
    case 'setSetOperator':
      return updateFilterSet(state, action.setId, (s) => setSetOperatorOnSet(s, action.operator));
  }
}

function buildSet<TFields extends object>(
  input: { operator?: FilterSetOperator; filters?: FilterInput<TFields>[] } | undefined,
  generateId: () => string,
): FilterSet<TFields> {
  return createFilterSet<TFields>(
    {
      operator: input?.operator,
      filters: (input?.filters ?? []).map((f) => createFilter<TFields>(f, generateId)),
    },
    generateId,
  );
}

export function useFilterSetManager<TFields extends object = AnyFields>(
  options: UseFilterSetManagerOptions<TFields> = {},
): UseFilterSetManagerResult<TFields> {
  const { initialFilterSets, generateId = createId } = options;

  const initialRef = useRef<FilterSet<TFields>[] | null>(null);
  if (initialRef.current === null) {
    initialRef.current = (initialFilterSets ?? []).map((s) => buildSet<TFields>(s, generateId));
  }

  const [state, dispatch] = useReducer(
    (s: FilterSet<TFields>[], a: Action<TFields>) => reducer(s, a),
    initialRef.current,
  );

  const addFilterSet = useCallback(
    (input?: { operator?: FilterSetOperator; filters?: FilterInput<TFields>[] }): string => {
      const set = buildSet<TFields>(input, generateId);
      dispatch({ type: 'addFilterSet', set });
      return set.id;
    },
    [generateId],
  );

  const removeFilterSet = useCallback((setId: string) => dispatch({ type: 'removeFilterSet', setId }), []);
  const clear = useCallback(() => dispatch({ type: 'clear' }), []);
  const reset = useCallback(() => dispatch({ type: 'reset', state: initialRef.current as FilterSet<TFields>[] }), []);

  const addFilter = useCallback(
    <K extends FieldKey<TFields>>(setId: string, input: { field: K; operator: FilterOperator; value?: FilterValue<TFields, K> }): string => {
      const filter = createFilter<TFields>(input, generateId);
      dispatch({ type: 'addFilter', setId, filter });
      return filter.id;
    },
    [generateId],
  );

  const updateFilter = useCallback(
    <K extends FieldKey<TFields>>(setId: string, filterId: string, patch: { field?: K; operator?: FilterOperator; value?: FilterValue<TFields, K> }): void => {
      dispatch({ type: 'updateFilter', setId, filterId, patch });
    },
    [],
  );

  const removeFilter = useCallback((setId: string, filterId: string) => dispatch({ type: 'removeFilter', setId, filterId }), []);
  const setSetOperator = useCallback((setId: string, operator: FilterSetOperator) => dispatch({ type: 'setSetOperator', setId, operator }), []);
  const toPayload = useCallback(() => serializeFilterSets(state), [state]);

  return {
    filterSets: state,
    addFilterSet,
    removeFilterSet,
    clear,
    reset,
    addFilter,
    updateFilter,
    removeFilter,
    setSetOperator,
    toPayload,
  };
}
