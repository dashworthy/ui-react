import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SortOperator } from '../core/operators';
import { useSortManager } from './useSortManager';

describe('useSortManager', () => {
  it('upserts by field and emits { sorts } in precedence order', () => {
    const { result } = renderHook(() => useSortManager());
    act(() => {
      result.current.addSort({ field: 'name', operator: SortOperator.Asc });
      result.current.addSort({ field: 'created_at', operator: SortOperator.Desc });
    });
    act(() => {
      result.current.addSort({ field: 'name', operator: SortOperator.Desc }); // replace, no dup
    });
    expect(result.current.sorts).toHaveLength(2);
    expect(result.current.toPayload()).toEqual({
      sorts: [
        { field: 'name', sort_operator: 'desc' },
        { field: 'created_at', sort_operator: 'desc' },
      ],
    });
  });

  it('toggleSort cycles and moveSort reprioritizes', () => {
    const { result } = renderHook(() => useSortManager());
    act(() => {
      result.current.toggleSort('name'); // asc
      result.current.addSort({ field: 'id', operator: SortOperator.Asc });
    });
    act(() => {
      result.current.moveSort('id', 0);
    });
    expect(result.current.sorts.map((s) => s.field)).toEqual(['id', 'name']);
    act(() => {
      result.current.toggleSort('name'); // desc
      result.current.toggleSort('name'); // removed
    });
    expect(result.current.sorts.map((s) => s.field)).toEqual(['id']);
  });

  it('excludes none entries from the payload but keeps them in state', () => {
    const { result } = renderHook(() => useSortManager());
    act(() => {
      result.current.addSort({ field: 'a', operator: SortOperator.None });
      result.current.addSort({ field: 'b', operator: SortOperator.Asc });
    });
    expect(result.current.sorts).toHaveLength(2);
    expect(result.current.toPayload()).toEqual({ sorts: [{ field: 'b', sort_operator: 'asc' }] });
  });

  it('clear empties and reset restores initial', () => {
    const { result } = renderHook(() => useSortManager({ initialSorts: [{ field: 'name', operator: SortOperator.Asc }] }));
    act(() => {
      result.current.clear();
    });
    expect(result.current.sorts).toEqual([]);
    act(() => {
      result.current.reset();
    });
    expect(result.current.sorts).toEqual([{ field: 'name', operator: 'asc' }]);
  });
});
