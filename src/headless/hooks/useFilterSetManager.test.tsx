import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FilterOperator, FilterSetOperator } from '../core/operators';
import { useFilterSetManager } from './useFilterSetManager';

let seq = 0;
const deterministicId = () => `id-${(seq += 1)}`;

describe('useFilterSetManager', () => {
  it('adds sets and targeted per-set filters, emitting { filter_sets }', () => {
    seq = 0;
    const { result } = renderHook(() => useFilterSetManager({ generateId: deterministicId }));

    let setId = '';
    act(() => {
      setId = result.current.addFilterSet({ operator: FilterSetOperator.And });
    });
    let filterId = '';
    act(() => {
      filterId = result.current.addFilter(setId, { field: 'name', operator: FilterOperator.Contains, value: 'acme' });
    });

    expect(setId).toBe('id-1');
    expect(filterId).toBe('id-2');
    expect(result.current.toPayload()).toEqual({
      filter_sets: [
        { filter_set_operator: 'and', filters: [{ field: 'name', value: 'acme', filter_operator: 'contains' }] },
      ],
    });
  });

  it('updates, removes filters, and removes sets by id', () => {
    seq = 0;
    const { result } = renderHook(() => useFilterSetManager({ generateId: deterministicId }));

    let setId = '';
    let filterId = '';
    act(() => {
      setId = result.current.addFilterSet();
    });
    act(() => {
      filterId = result.current.addFilter(setId, { field: 'name', operator: FilterOperator.Contains });
      result.current.setSetOperator(setId, FilterSetOperator.Or);
    });
    act(() => {
      result.current.updateFilter(setId, filterId, { value: 'x', operator: FilterOperator.Equals });
    });
    expect(result.current.toPayload()).toEqual({
      filter_sets: [{ filter_set_operator: 'or', filters: [{ field: 'name', value: 'x', filter_operator: 'equals' }] }],
    });

    act(() => {
      result.current.removeFilter(setId, filterId);
    });
    expect(result.current.filterSets[0].filters).toEqual([]);

    act(() => {
      result.current.removeFilterSet(setId);
    });
    expect(result.current.filterSets).toEqual([]);
  });

  it('clear empties all sets and reset restores initial', () => {
    seq = 0;
    const { result } = renderHook(() =>
      useFilterSetManager({
        generateId: deterministicId,
        initialFilterSets: [{ operator: FilterSetOperator.And, filters: [{ field: 'name', operator: FilterOperator.Contains, value: 'seed' }] }],
      }),
    );
    expect(result.current.filterSets).toHaveLength(1);
    act(() => {
      result.current.clear();
    });
    expect(result.current.filterSets).toHaveLength(0);
    act(() => {
      result.current.reset();
    });
    expect(result.current.toPayload()).toEqual({
      filter_sets: [{ filter_set_operator: 'and', filters: [{ field: 'name', value: 'seed', filter_operator: 'contains' }] }],
    });
  });
});
