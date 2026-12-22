import { useCallback, useReducer, useRef } from 'react';
import { createSort } from '../core/factory';
import type { SortOperator } from '../core/operators';
import { clearSorts, moveSort, removeSort, toggleSort, upsertSort } from '../core/reducer';
import { serializeSorts } from '../core/serialize';
import type { AnyFields, FieldKey, Sort, SortInput, VisualizationSortPayload } from '../core/types';

export interface UseSortManagerOptions<TFields extends object = AnyFields> {
  initialSorts?: SortInput<TFields>[];
}

export interface UseSortManagerResult<TFields extends object = AnyFields> {
  sorts: Sort<TFields>[];
  addSort(input: SortInput<TFields>): void;
  toggleSort(field: FieldKey<TFields>): void;
  removeSort(field: FieldKey<TFields>): void;
  moveSort(field: FieldKey<TFields>, toIndex: number): void;
  setSortOperator(field: FieldKey<TFields>, operator: SortOperator): void;
  clear(): void;
  reset(): void;
  toPayload(): VisualizationSortPayload<TFields>;
}

type Action<TFields extends object> =
  | { type: 'upsert'; sort: Sort<TFields> }
  | { type: 'toggle'; field: FieldKey<TFields> }
  | { type: 'remove'; field: FieldKey<TFields> }
  | { type: 'move'; field: FieldKey<TFields>; toIndex: number }
  | { type: 'clear' }
  | { type: 'reset'; state: Sort<TFields>[] };

function reducer<TFields extends object>(state: Sort<TFields>[], action: Action<TFields>): Sort<TFields>[] {
  switch (action.type) {
    case 'upsert':
      return upsertSort(state, action.sort);
    case 'toggle':
      return toggleSort(state, action.field);
    case 'remove':
      return removeSort(state, action.field);
    case 'move':
      return moveSort(state, action.field, action.toIndex);
    case 'clear':
      return clearSorts<TFields>();
    case 'reset':
      return action.state;
  }
}

export function useSortManager<TFields extends object = AnyFields>(
  options: UseSortManagerOptions<TFields> = {},
): UseSortManagerResult<TFields> {
  const { initialSorts } = options;

  const initialRef = useRef<Sort<TFields>[] | null>(null);
  if (initialRef.current === null) {
    initialRef.current = (initialSorts ?? []).map((s) => createSort<TFields>(s));
  }

  const [state, dispatch] = useReducer(
    (s: Sort<TFields>[], a: Action<TFields>) => reducer(s, a),
    initialRef.current,
  );

  const addSort = useCallback((input: SortInput<TFields>) => dispatch({ type: 'upsert', sort: createSort<TFields>(input) }), []);
  const setSortOperator = useCallback(
    (field: FieldKey<TFields>, operator: SortOperator) => dispatch({ type: 'upsert', sort: createSort<TFields>({ field, operator }) }),
    [],
  );
  const toggle = useCallback((field: FieldKey<TFields>) => dispatch({ type: 'toggle', field }), []);
  const remove = useCallback((field: FieldKey<TFields>) => dispatch({ type: 'remove', field }), []);
  const move = useCallback((field: FieldKey<TFields>, toIndex: number) => dispatch({ type: 'move', field, toIndex }), []);
  const clear = useCallback(() => dispatch({ type: 'clear' }), []);
  const reset = useCallback(() => dispatch({ type: 'reset', state: initialRef.current as Sort<TFields>[] }), []);
  const toPayload = useCallback(() => serializeSorts(state), [state]);

  return {
    sorts: state,
    addSort,
    toggleSort: toggle,
    removeSort: remove,
    moveSort: move,
    setSortOperator,
    clear,
    reset,
    toPayload,
  };
}
